import type { Transaction } from '@/db/schema';
import { filterTransactions, type RuleRecord } from './agent-plan';
import type { CategoryType } from './categories';
import { normalizeMatchKey } from './parse-statement';
import { prettyVendor } from './vendor';

export interface DateRange {
  from: string;
  to: string;
}

export type FlagSource = 'rule-conflict' | 'low-confidence';
export type ReviewSourceFilter = 'all' | FlagSource;
export type SortKey = 'date' | 'amount';
export type SortDir = 'asc' | 'desc';

const DAY_MS = 24 * 60 * 60 * 1000;

const money = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * The four-bucket model. Raw debit/credit totals mislead (most money out is
 * investment deposits and transfers), so every row lands in exactly one of:
 *
 * - income:       real inflows (category Income)
 * - spent:        consumption debits, Unknown/uncategorised debits included
 *                 (unknown counts as spend until proven otherwise)
 * - refund:       consumption-category credits (refunds, cashback,
 *                 reversals) — they reduce spent, they are not income
 * - invested:     Trading & Investments, deposits out and withdrawals in
 * - neutral:      Peer Transfers either way: kept out of the main numbers.
 *                 Peer payments that were really spending (a trip split) are
 *                 meant to be recategorised, e.g. with the date-range bulk edit
 * - unclassified: credits we can't call income: Unknown, Other, uncategorised
 */
export type Bucket =
  | 'income'
  | 'spent'
  | 'refund'
  | 'invested'
  | 'neutral'
  | 'unclassified';

export function bucketOf(row: Pick<Transaction, 'type' | 'category'>): Bucket {
  const cat = row.category;
  if (cat === 'Trading & Investments') return 'invested';
  if (cat === 'Peer Transfers') return 'neutral';
  if (row.type === 'debit') return 'spent';
  if (cat === 'Income') return 'income';
  if (cat === null || cat === 'Unknown' || cat === 'Other') return 'unclassified';
  return 'refund';
}

export interface Kpis {
  income: number;
  incomeCount: number;
  /** Consumption before refunds; what the category breakdown sums to. */
  spentGross: number;
  refunds: number;
  refundCount: number;
  /** spentGross − refunds: the Spent card. */
  spent: number;
  spentCount: number;
  investedOut: number;
  investedIn: number;
  /** Deposits − withdrawals; negative when more came back than went in. */
  invested: number;
  investedCount: number;
  /** income − spent − invested. */
  leftOver: number;
  neutralOut: number;
  neutralIn: number;
  neutralCount: number;
  unclassifiedIn: number;
  unclassifiedCount: number;
}

export function computeKpis(rows: readonly Transaction[]): Kpis {
  const sum = { income: 0, spent: 0, refund: 0, investedOut: 0, investedIn: 0, neutralOut: 0, neutralIn: 0, unclassified: 0 };
  const count = { income: 0, spent: 0, refund: 0, invested: 0, neutral: 0, unclassified: 0 };
  for (const row of rows) {
    const bucket = bucketOf(row);
    count[bucket] += 1;
    if (bucket === 'invested') {
      if (row.type === 'debit') sum.investedOut += row.amount;
      else sum.investedIn += row.amount;
    } else if (bucket === 'neutral') {
      if (row.type === 'debit') sum.neutralOut += row.amount;
      else sum.neutralIn += row.amount;
    } else {
      sum[bucket] += row.amount;
    }
  }
  const spent = sum.spent - sum.refund;
  const invested = sum.investedOut - sum.investedIn;
  return {
    income: money(sum.income),
    incomeCount: count.income,
    spentGross: money(sum.spent),
    refunds: money(sum.refund),
    refundCount: count.refund,
    spent: money(spent),
    spentCount: count.spent,
    investedOut: money(sum.investedOut),
    investedIn: money(sum.investedIn),
    invested: money(invested),
    investedCount: count.invested,
    leftOver: money(sum.income - spent - invested),
    neutralOut: money(sum.neutralOut),
    neutralIn: money(sum.neutralIn),
    neutralCount: count.neutral,
    unclassifiedIn: money(sum.unclassified),
    unclassifiedCount: count.unclassified,
  };
}

/** The window of equal length right before `range`, for "vs previous". */
export function previousRange(range: DateRange): DateRange {
  const from = Date.parse(`${range.from}T00:00:00Z`);
  const to = Date.parse(`${range.to}T00:00:00Z`);
  const span = to - from + DAY_MS;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { from: iso(from - span), to: iso(from - DAY_MS) };
}

/**
 * The previous window to compare `range` against, or null when the data
 * doesn't cover all of it (a half-covered window would fake a big change).
 */
export function comparableRange(
  range: DateRange | null,
  rows: readonly Pick<Transaction, 'date'>[],
): DateRange | null {
  if (!range || rows.length === 0) return null;
  const prev = previousRange(range);
  let earliest = rows[0]!.date;
  for (const row of rows) if (row.date < earliest) earliest = row.date;
  return earliest <= prev.from ? prev : null;
}

/** Percent change from `prev` to `current`; null when there's no base. */
export function percentChange(current: number, prev: number): number | null {
  if (prev <= 0) return null;
  return ((current - prev) / prev) * 100;
}

export interface CategorySlice {
  category: CategoryType;
  total: number;
  count: number;
  /** total / all consumption (before refunds), 0–1. */
  share: number;
}

export function computeCategoryBreakdown(
  rows: readonly Transaction[],
): CategorySlice[] {
  const byCategory = new Map<CategoryType, CategorySlice>();
  for (const row of rows) {
    if (bucketOf(row) !== 'spent') continue;
    const cat = row.category ?? 'Unknown';
    const slice = byCategory.get(cat);
    if (slice) {
      slice.total = money(slice.total + row.amount);
      slice.count += 1;
    } else {
      byCategory.set(cat, {
        category: cat,
        total: money(row.amount),
        count: 1,
        share: 0,
      });
    }
  }
  const slices = [...byCategory.values()].sort((a, b) => b.total - a.total);
  const all = slices.reduce((sum, slice) => sum + slice.total, 0);
  for (const slice of slices) slice.share = all > 0 ? slice.total / all : 0;
  return slices;
}

export interface VendorStat {
  vendor: string;
  total: number;
  count: number;
  /** The category most of this vendor's payments carry. */
  category: CategoryType;
  ids: string[];
}

/**
 * Who the money went to: consumption payments grouped by display vendor.
 * Ranked by total (big leaks) or by count (small repeated ones). Ties fall
 * back to the other measure, then the name, so the order is stable.
 */
export function computeVendorLeaderboard(
  rows: readonly Transaction[],
  by: 'total' | 'count',
  limit = 8,
): VendorStat[] {
  const byVendor = new Map<string, VendorStat & { cats: Map<CategoryType, number> }>();
  for (const row of rows) {
    if (bucketOf(row) !== 'spent') continue;
    const vendor = prettyVendor(row.particulars);
    const key = vendor.toLowerCase();
    const cat = row.category ?? 'Unknown';
    let stat = byVendor.get(key);
    if (!stat) {
      stat = { vendor, total: 0, count: 0, category: cat, ids: [], cats: new Map() };
      byVendor.set(key, stat);
    }
    stat.total = money(stat.total + row.amount);
    stat.count += 1;
    stat.ids.push(row.id);
    stat.cats.set(cat, (stat.cats.get(cat) ?? 0) + 1);
  }
  const stats = [...byVendor.values()].map(({ cats, ...stat }) => ({
    ...stat,
    category: [...cats.entries()].sort((a, b) => b[1] - a[1])[0]![0],
  }));
  const primary = (s: VendorStat) => (by === 'total' ? s.total : s.count);
  const secondary = (s: VendorStat) => (by === 'total' ? s.count : s.total);
  return stats
    .sort(
      (a, b) =>
        primary(b) - primary(a) ||
        secondary(b) - secondary(a) ||
        a.vendor.localeCompare(b.vendor),
    )
    .slice(0, limit);
}

export interface SmallPayments {
  threshold: number;
  count: number;
  total: number;
  /** count / all consumption payments, 0–1. */
  shareOfPayments: number;
  ids: string[];
}

/** Consumption payments under `threshold`: where money leaks quietly. */
export function computeSmallPayments(
  rows: readonly Transaction[],
  threshold = 100,
): SmallPayments {
  let all = 0;
  let total = 0;
  const ids: string[] = [];
  for (const row of rows) {
    if (bucketOf(row) !== 'spent') continue;
    all += 1;
    if (row.amount < threshold) {
      total += row.amount;
      ids.push(row.id);
    }
  }
  return {
    threshold,
    count: ids.length,
    total: money(total),
    shareOfPayments: all > 0 ? ids.length / all : 0,
    ids,
  };
}

/**
 * How cuttable each category is, set once per category:
 * - essential:     you pay it regardless (bills, health, getting around, fees)
 * - flexible:      needed, but the amount is yours to shape (food, clothes)
 * - discretionary: optional (shopping, trips, misc)
 * Unknown / uncategorised spend stays "unsorted" rather than guessed.
 */
export type SpendNature = 'essential' | 'flexible' | 'discretionary' | 'unsorted';

export const CATEGORY_NATURE: Partial<Record<CategoryType, Exclude<SpendNature, 'unsorted'>>> = {
  Medical: 'essential',
  'Subscriptions & Utilities': 'essential',
  Transport: 'essential',
  'Bank Charges': 'essential',
  'Food & Grocery': 'flexible',
  'Daily Expenses': 'flexible',
  'Clothing & Apparel': 'flexible',
  'General Shopping & Electronics': 'discretionary',
  'Travel & Trips': 'discretionary',
  Other: 'discretionary',
};

export type NatureSplit = Record<SpendNature, number> & { total: number };

/** Consumption (before refunds) split by how cuttable it is. */
export function computeNatureSplit(rows: readonly Transaction[]): NatureSplit {
  const split = { essential: 0, flexible: 0, discretionary: 0, unsorted: 0 };
  for (const row of rows) {
    if (bucketOf(row) !== 'spent') continue;
    const nature = (row.category && CATEGORY_NATURE[row.category]) ?? 'unsorted';
    split[nature] += row.amount;
  }
  return {
    essential: money(split.essential),
    flexible: money(split.flexible),
    discretionary: money(split.discretionary),
    unsorted: money(split.unsorted),
    total: money(split.essential + split.flexible + split.discretionary + split.unsorted),
  };
}

export interface RunRate {
  days: number;
  /** Spent (after refunds) per calendar day. */
  perDay: number;
  /** perDay × 30, for a "a month at this pace" line. */
  perMonth: number;
}

/**
 * Average daily spend over the picked range, or over the statement's own
 * first..last date when no range is picked. Calendar days, not active days:
 * quiet days are part of the pace. (Days-until-the-balance-runs-out needs a
 * stored balance, which the schema doesn't have.)
 */
export function computeRunRate(
  rows: readonly Transaction[],
  range: DateRange | null,
): RunRate | null {
  if (rows.length === 0 && !range) return null;
  let from = range?.from;
  let to = range?.to;
  if (!from || !to) {
    from = rows[0]!.date;
    to = rows[0]!.date;
    for (const row of rows) {
      if (row.date < from) from = row.date;
      if (row.date > to) to = row.date;
    }
  }
  const days =
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
  const perDay = computeKpis(rows).spent / days;
  return { days, perDay: money(perDay), perMonth: money(perDay * 30) };
}

export interface DailySpend {
  date: string;
  spend: number;
  count: number;
}

/** Consumption per calendar day, quiet days included as zero so gaps read
 * as gaps. */
export function computeDailySpend(rows: readonly Transaction[]): DailySpend[] {
  if (rows.length === 0) return [];
  const byDay = new Map<string, { spend: number; count: number }>();
  let min = rows[0]!.date;
  let max = rows[0]!.date;
  for (const row of rows) {
    if (row.date < min) min = row.date;
    if (row.date > max) max = row.date;
    if (bucketOf(row) !== 'spent') continue;
    const day = byDay.get(row.date) ?? { spend: 0, count: 0 };
    day.spend = money(day.spend + row.amount);
    day.count += 1;
    byDay.set(row.date, day);
  }
  const days: DailySpend[] = [];
  for (
    let t = Date.parse(`${min}T00:00:00Z`);
    t <= Date.parse(`${max}T00:00:00Z`);
    t += DAY_MS
  ) {
    const date = new Date(t).toISOString().slice(0, 10);
    const day = byDay.get(date);
    days.push({ date, spend: day?.spend ?? 0, count: day?.count ?? 0 });
  }
  return days;
}

export function matchedRulesFor(
  txn: Pick<Transaction, 'particulars'> & { type?: Transaction['type'] },
  rules: readonly RuleRecord[],
): RuleRecord[] {
  const key = normalizeMatchKey(txn.particulars);
  const seenIds = new Set<string>();
  const matched: RuleRecord[] = [];
  for (const rule of rules) {
    if (rule.vendorPattern.length === 0 || seenIds.has(rule.id)) continue;
    seenIds.add(rule.id);
    const direction = rule.direction ?? 'any';
    if (txn.type && direction !== 'any' && direction !== txn.type) continue;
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

/** How many rows each rule currently matches (same substring logic as
 * `matchedRulesFor`), keyed by rule id. For the Rules screen. */
export function ruleMatchCounts(
  rows: readonly Pick<Transaction, 'particulars'>[],
  rules: readonly RuleRecord[],
): Map<string, number> {
  const counts = new Map<string, number>(rules.map((rule) => [rule.id, 0]));
  for (const row of rows) {
    for (const rule of matchedRulesFor(row, rules)) {
      counts.set(rule.id, (counts.get(rule.id) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * The review tier a row is in (derived; confidence itself isn't stored):
 * - applied:   not flagged (rule match or high confidence) → quiet
 * - suggested: flagged, a real guess kept (medium confidence) → one-tap confirm
 * - unknown:   flagged and Unknown (low confidence / no evidence) → needs a human
 * - conflict:  flagged because a matching rule has conflicting history
 */
export type ReviewState = 'applied' | 'suggested' | 'unknown' | 'conflict';

export function reviewState(
  txn: Pick<Transaction, 'particulars' | 'isClarificationNeeded' | 'category'>,
  rules: readonly RuleRecord[],
): ReviewState {
  if (!txn.isClarificationNeeded) return 'applied';
  if (flagSource(txn, rules) === 'rule-conflict') return 'conflict';
  if (txn.category === null || txn.category === 'Unknown') return 'unknown';
  return 'suggested';
}

export interface ReviewCounts {
  unknown: number;
  conflict: number;
  suggested: number;
  /** What the "to review" badge shows: unknown + conflict (not suggested). */
  needsReview: number;
}

export function reviewCounts(
  rows: readonly Transaction[],
  rules: readonly RuleRecord[],
): ReviewCounts {
  const counts = { unknown: 0, conflict: 0, suggested: 0 };
  for (const row of rows) {
    const state = reviewState(row, rules);
    if (state !== 'applied') counts[state] += 1;
  }
  return { ...counts, needsReview: counts.unknown + counts.conflict };
}
