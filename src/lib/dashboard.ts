import type { Transaction } from '@/db/schema';
import { filterTransactions, type RuleRecord } from './agent-plan';
import type { CategoryType } from './categories';
import { normalizeMatchKey } from './parse-statement';

export interface DateRange {
  from: string;
  to: string;
}

/**
 * Pure dashboard analytics for Phase 4. No I/O — unit-tested directly, and
 * safe to import from client components (all dependencies are pure modules).
 *
 * ALL arithmetic lives in this file as `.reduce()`/loops over the Zustand
 * store's transaction array. Nothing here queries the DB or an LLM; the
 * charts/KPIs/table re-run these functions whenever the store changes, which
 * is what makes chat corrections show up live without a page reload.
 */

export type FlagSource = 'rule-conflict' | 'low-confidence';
export type ReviewSourceFilter = 'all' | FlagSource;
export type SortKey = 'date' | 'amount';
export type SortDir = 'asc' | 'desc';

/** Bank rows are stored as positive magnitudes + a debit/credit type — all
 * KPI arithmetic below treats sign as a presentation concern, never parsing. */
const money = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

export interface Kpis {
  /** Σ credits */
  totalIncome: number;
  /** Σ debits */
  totalSpend: number;
  /** Trading & Investments debits (capital deployed) minus its credits
   * (withdrawals) — net capital still deployed, not raw totals. */
  tradingNetDeployed: number;
  /** totalIncome − totalSpend */
  netBalance: number;
  incomeCount: number;
  spendCount: number;
  tradingIn: number;
  tradingOut: number;
  tradingInCount: number;
  tradingOutCount: number;
}

export function computeKpis(rows: readonly Transaction[]): Kpis {
  let totalIncome = 0;
  let totalSpend = 0;
  let tradingIn = 0;
  let tradingOut = 0;
  let incomeCount = 0;
  let spendCount = 0;
  let tradingInCount = 0;
  let tradingOutCount = 0;
  for (const row of rows) {
    if (row.type === 'credit') {
      totalIncome += row.amount;
      incomeCount += 1;
      if (row.category === 'Trading & Investments') {
        tradingOut += row.amount;
        tradingOutCount += 1;
      }
    } else {
      totalSpend += row.amount;
      spendCount += 1;
      if (row.category === 'Trading & Investments') {
        tradingIn += row.amount;
        tradingInCount += 1;
      }
    }
  }
  return {
    totalIncome: money(totalIncome),
    totalSpend: money(totalSpend),
    tradingNetDeployed: money(tradingIn - tradingOut),
    netBalance: money(totalIncome - totalSpend),
    incomeCount,
    spendCount,
    tradingIn: money(tradingIn),
    tradingOut: money(tradingOut),
    tradingInCount,
    tradingOutCount,
  };
}

export interface CategorySlice {
  category: CategoryType;
  /** Σ debit amounts — the donut shows where money WENT, matching the
   * timeline; credits (income/withdrawals) are KPI material, not spend. */
  total: number;
  count: number;
}

/** Debits grouped by category, largest first. Null categories can't exist
 * post-upload (the route rejects them) — defensively skipped here. */
export function computeCategoryBreakdown(
  rows: readonly Transaction[],
): CategorySlice[] {
  const byCategory = new Map<CategoryType, CategorySlice>();
  for (const row of rows) {
    if (row.type !== 'debit' || row.category === null) continue;
    const slice = byCategory.get(row.category);
    if (slice) {
      slice.total = money(slice.total + row.amount);
      slice.count += 1;
    } else {
      byCategory.set(row.category, {
        category: row.category,
        total: money(row.amount),
        count: 1,
      });
    }
  }
  return [...byCategory.values()].sort((a, b) => b.total - a.total);
}

export interface DailySpend {
  date: string;
  spend: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Daily debit totals across the row set's date span, with zero-spend days
 * included so gaps and date-clustered spikes stay visually honest. */
export function computeDailySpend(rows: readonly Transaction[]): DailySpend[] {
  if (rows.length === 0) return [];
  const spendByDay = new Map<string, number>();
  let min = rows[0]!.date;
  let max = rows[0]!.date;
  for (const row of rows) {
    if (row.date < min) min = row.date;
    if (row.date > max) max = row.date;
    if (row.type !== 'debit') continue;
    spendByDay.set(row.date, money((spendByDay.get(row.date) ?? 0) + row.amount));
  }
  const days: DailySpend[] = [];
  for (
    let t = Date.parse(`${min}T00:00:00Z`);
    t <= Date.parse(`${max}T00:00:00Z`);
    t += DAY_MS
  ) {
    const date = new Date(t).toISOString().slice(0, 10);
    days.push({ date, spend: spendByDay.get(date) ?? 0 });
  }
  return days;
}

/** Current rules whose pattern appears in this row's normalized
 * particulars — same containment test as `match-rules.ts`. Empty result =
 * no rule explains the row. */
export function matchedRulesFor(
  txn: Pick<Transaction, 'particulars'>,
  rules: readonly RuleRecord[],
): RuleRecord[] {
  const key = normalizeMatchKey(txn.particulars);
  const seenIds = new Set<string>();
  const matched: RuleRecord[] = [];
  for (const rule of rules) {
    if (rule.vendorPattern.length === 0 || seenIds.has(rule.id)) continue;
    seenIds.add(rule.id);
    if (key.includes(rule.vendorPattern)) matched.push(rule);
  }
  return matched;
}

/**
 * Why is this row flagged? Mirrors the conflict conditions in
 * `match-rules.ts` (same normalizeMatchKey containment, same alternates
 * consistency check) run against the user's CURRENT rules:
 *
 * - matches no rule → the flag came from Step 3 (LLM confidence < high)
 *   or a manual flag_for_review — both are "just assign a category"
 * - matches one consistent rule → rule can't explain the flag → same as above
 * - matches one rule with conflicting alternates → rule-conflict: the user
 *   must confirm which alternate is right (and fix the rule via chat)
 * - matches multiple rules → rule-conflict (substring collision)
 *
 * Returns null for unflagged rows.
 */
export function flagSource(
  txn: Pick<Transaction, 'particulars' | 'isClarificationNeeded'>,
  rules: readonly RuleRecord[],
): FlagSource | null {
  if (!txn.isClarificationNeeded) return null;
  const matched = matchedRulesFor(txn, rules);
  if (matched.length === 0) return 'low-confidence';
  if (matched.length > 1) return 'rule-conflict';
  const [rule] = matched;
  const consistent = rule!.alternates.every(
    (alternate) => alternate === rule!.category,
  );
  return consistent ? 'low-confidence' : 'rule-conflict';
}

export interface FlagCounts {
  total: number;
  ruleConflict: number;
  lowConfidence: number;
}

export function flagCounts(
  rows: readonly Transaction[],
  rules: readonly RuleRecord[],
): FlagCounts {
  let total = 0;
  let ruleConflict = 0;
  for (const row of rows) {
    if (!row.isClarificationNeeded) continue;
    total += 1;
    if (flagSource(row, rules) === 'rule-conflict') ruleConflict += 1;
  }
  return {
    total,
    ruleConflict,
    lowConfidence: total - ruleConflict,
  };
}

/** Date-range-only slice of the store rows — shared by KPIs, donut and
 * timeline so all three answer the same "over which period?" question.
 * Reuses the chat tool's `filterTransactions` (single implementation). */
export function dateFilteredRows(
  rows: readonly Transaction[],
  dateRange?: DateRange | null,
): Transaction[] {
  return filterTransactions(rows, dateRange ? { dateRange } : {});
}

export interface DashboardQuery {
  transactions: readonly Transaction[];
  rules: readonly RuleRecord[];
  view: 'all' | 'review';
  dateRange?: DateRange | null;
  /** Donut-slice drill-down — narrows the TABLE only, never the KPIs. */
  categoryFilter?: CategoryType | null;
  reviewSource?: ReviewSourceFilter;
  sort?: { key: SortKey; dir: SortDir };
}

export interface DerivedRow extends Transaction {
  flagSource: FlagSource | null;
}

/** The exact row set the table renders, derived through the chat tool's
 * `filterTransactions` (date + category + needsReview are its native
 * filters) plus review-source narrowing and a stable sort. */
export function deriveDashboardRows(query: DashboardQuery): DerivedRow[] {
  const filtered = filterTransactions(query.transactions, {
    dateRange: query.dateRange ?? undefined,
    category: query.categoryFilter ?? undefined,
    needsReview: query.view === 'review' ? true : undefined,
  });
  let rows: DerivedRow[] = filtered.map((row) => ({
    ...row,
    flagSource: flagSource(row, query.rules),
  }));
  const source = query.reviewSource ?? 'all';
  if (query.view === 'review' && source !== 'all') {
    rows = rows.filter((row) => row.flagSource === source);
  }
  // Newest date first. Within the same date we cannot reliably recover
  // statement order for pre-existing rows; we do not reorder by bad data.
  rows = [...rows].sort((a, b) => b.date.localeCompare(a.date));
  const sort = query.sort;
  if (sort) {
    const dir = sort.dir === 'asc' ? 1 : -1;
    rows = [...rows].sort((a, b) => {
      const cmp =
        sort.key === 'date'
          ? a.date.localeCompare(b.date)
          : a.amount - b.amount;
      if (cmp !== 0) return cmp * dir;
      return 0;
    });
  }
  return rows;
}
