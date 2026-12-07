import type { Transaction } from '@/db/schema';
import { filterTransactions, type RuleRecord } from './agent-plan';
import type { CategoryType } from './categories';
import { normalizeMatchKey } from './parse-statement';

export interface DateRange {
  from: string;
  to: string;
}

export type FlagSource = 'rule-conflict' | 'low-confidence';
export type ReviewSourceFilter = 'all' | FlagSource;
export type SortKey = 'date' | 'amount';
export type SortDir = 'asc' | 'desc';

const money = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

export interface Kpis {
  totalIncome: number;
  totalSpend: number;
  tradingNetDeployed: number;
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
      if (row.category === 'Unknown') {
        incomeCount += 1;
        continue;
      }
      if (row.category === 'Income' || row.category === 'Refund') {
        totalIncome += row.amount;
        incomeCount += 1;
        continue;
      }
      totalIncome += row.amount;
      incomeCount += 1;
      if (row.category === 'Trading & Investments') {
        tradingIn += row.amount;
        tradingInCount += 1;
      }
    } else {
      if (row.category === 'Trading & Investments') {
        tradingOut += row.amount;
        tradingOutCount += 1;
        totalSpend += row.amount;
        spendCount += 1;
      } else if (row.category === 'Peer Transfers') {
        totalSpend += row.amount;
        spendCount += 1;
      } else if (row.category === 'Unknown') {
        totalSpend += row.amount;
        spendCount += 1;
      } else {
        totalSpend += row.amount;
        spendCount += 1;
      }
    }
  }
  return {
    totalIncome: money(totalIncome),
    totalSpend: money(totalSpend),
    tradingNetDeployed: money(tradingOut - tradingIn),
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
  total: number;
  count: number;
}

export function computeCategoryBreakdown(
  rows: readonly Transaction[],
): CategorySlice[] {
  const byCategory = new Map<CategoryType, CategorySlice>();
  for (const row of rows) {
    if (row.type !== 'debit') continue;
    if (row.category === null) continue;
    const cat = row.category;
    if (cat === 'Trading & Investments' || cat === 'Peer Transfers') continue;
    const slice = byCategory.get(cat);
    if (slice) {
      slice.total = money(slice.total + row.amount);
      slice.count += 1;
    } else {
      byCategory.set(cat, {
        category: cat,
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

export function computeDailySpend(rows: readonly Transaction[]): DailySpend[] {
  if (rows.length === 0) return [];
  const spendByDay = new Map<string, number>();
  let min = rows[0]!.date;
  let max = rows[0]!.date;
  for (const row of rows) {
    if (row.date < min) min = row.date;
    if (row.date > max) max = row.date;
    if (row.type === 'credit') continue;
    const cat = row.category;
    if (cat === 'Unknown') {
      spendByDay.set(row.date, money((spendByDay.get(row.date) ?? 0) + row.amount));
      continue;
    }
    if (cat === 'Trading & Investments' || cat === 'Peer Transfers') continue;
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
  categoryFilter?: CategoryType | null;
  reviewSource?: ReviewSourceFilter;
  sort?: { key: SortKey; dir: SortDir };
}

export interface DerivedRow extends Transaction {
  flagSource: FlagSource | null;
}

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
