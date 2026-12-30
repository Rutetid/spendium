/**
 * Settlements: money that passed through the user. Dad sends ₹1,000, the
 * user pays the pharmacy ₹600 and a cab ₹300 on his behalf: those rows are
 * neither the user's spending nor their income.
 *
 * Counting is per group: the smaller side is fully covered and drops out;
 * the larger side keeps only the uncovered part, spread across its rows in
 * proportion to their amounts (₹100 of the ₹1,000 above stays a credit).
 * Groups missing a side (one row removed) count as if unsettled.
 *
 * Pure; the client runs it over the store, so no endpoint is needed to read.
 */
import type { CategoryName } from './categories';

export interface SettleableRow {
  id: string;
  date: string;
  amount: number;
  type: 'debit' | 'credit';
  category: CategoryName | null;
  settlementId: string | null;
  /** Of a payment out, the part someone owes the user back. */
  owedAmount?: number | null;
}

/** The only tag a settled row carries. */
export const SETTLEMENT_TAG = 'settlement';

/** The two words a payment's settlement status shows as. */
export type SettleStatus = 'settled' | 'unsettled' | null;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A gap smaller than this between the two sides is a fee or rounding
 * (₹3,650.85 ticket, ₹3,650 back), not money still owed: the group settles
 * fully, so a "settled" payment never lingers in spending as ₹0.85. */
export const SETTLE_TOLERANCE = 1;
const owedOf = (r: SettleableRow) => (r.type === 'debit' ? Math.min(r.owedAmount ?? 0, r.amount) : 0);

/**
 * For every row in a settlement, or owed back: the part of its amount that
 * still counts.
 *
 * A payment someone owes you back for counts only your share (₹1,000 cafe,
 * ₹500 owed: ₹500 is your spending). Once their money arrives it joins a
 * settlement with the payment, and the group covers whichever is larger:
 * the money that came in, or what was owed. So your share keeps counting
 * the same before and after they pay, and anything they send beyond the
 * whole payment counts as income.
 */
export function countedAmounts(rows: readonly SettleableRow[]): Map<string, number> {
  const groups = new Map<string, SettleableRow[]>();
  const counted = new Map<string, number>();
  for (const row of rows) {
    if (!row.settlementId) {
      const owed = owedOf(row);
      if (owed > 0) counted.set(row.id, round2(row.amount - owed));
      continue;
    }
    const group = groups.get(row.settlementId);
    if (group) group.push(row);
    else groups.set(row.settlementId, [row]);
  }
  for (const group of groups.values()) {
    const credits = group.filter((r) => r.type === 'credit');
    const debits = group.filter((r) => r.type === 'debit');
    const c = credits.reduce((s, r) => s + r.amount, 0);
    const d = debits.reduce((s, r) => s + r.amount, 0);
    const owed = debits.reduce((s, r) => s + owedOf(r), 0);
    const raw = Math.max(c, owed);
    // Within a rupee of the payments: fully covered, nothing left either side.
    const cover = raw > 0 && Math.abs(raw - d) < SETTLE_TOLERANCE ? d : raw;
    if (cover === 0 || d === 0) {
      for (const r of group) counted.set(r.id, r.amount);
      continue;
    }
    if (cover >= d) {
      // Every payment out is covered; money in beyond them still counts.
      for (const r of debits) counted.set(r.id, 0);
      const leftover = Math.abs(c - d) < SETTLE_TOLERANCE ? 0 : Math.max(0, c - d);
      for (const r of credits) counted.set(r.id, c > 0 ? round2((r.amount * leftover) / c) : 0);
    } else {
      // The money in is used up; the uncovered part of the payments counts.
      for (const r of credits) counted.set(r.id, 0);
      for (const r of debits) counted.set(r.id, round2((r.amount * (d - cover)) / d));
    }
  }
  return counted;
}

/**
 * Money still owed back to the user, per payment out: what was owed minus
 * what has come in for it so far (a settlement's credits pay off its owed
 * payments in proportion).
 */
export function outstandingOwed(rows: readonly SettleableRow[]): Map<string, number> {
  const creditsIn = new Map<string, number>();
  const owedIn = new Map<string, number>();
  for (const row of rows) {
    if (!row.settlementId) continue;
    if (row.type === 'credit') creditsIn.set(row.settlementId, (creditsIn.get(row.settlementId) ?? 0) + row.amount);
    else owedIn.set(row.settlementId, (owedIn.get(row.settlementId) ?? 0) + owedOf(row));
  }
  const out = new Map<string, number>();
  for (const row of rows) {
    const owed = owedOf(row);
    if (owed <= 0) continue;
    if (!row.settlementId) {
      out.set(row.id, round2(owed));
      continue;
    }
    const total = owedIn.get(row.settlementId) ?? 0;
    const paid = Math.min(creditsIn.get(row.settlementId) ?? 0, total);
    const left = total > 0 ? owed - (paid * owed) / total : 0;
    if (left > 0.005) out.set(row.id, round2(left));
  }
  return out;
}

/** "Unsettled" while someone still owes for the payment, "Settled" once it's
 * in a settlement with nothing left owed. */
export function settleStatus(row: SettleableRow, outstanding: ReadonlyMap<string, number>): SettleStatus {
  if (outstanding.has(row.id)) return 'unsettled';
  return row.settlementId ? 'settled' : null;
}

/**
 * Rows as the totals should see them: fully covered rows removed, partly
 * covered ones carrying only what still counts. Run over ALL rows before
 * date filtering, so a settlement spanning two months still nets out.
 */
export function countedRows<T extends SettleableRow>(rows: readonly T[]): T[] {
  const counted = countedAmounts(rows);
  const out: T[] = [];
  for (const row of rows) {
    const amount = counted.get(row.id);
    if (amount === undefined) out.push(row);
    else if (amount > 0) out.push({ ...row, amount });
  }
  return out;
}

/** How much spending, among these rows, someone else covered. */
export function settledSpend(rows: readonly SettleableRow[], all: readonly SettleableRow[]): number {
  const counted = countedAmounts(all);
  let total = 0;
  for (const row of rows) {
    if (row.type !== 'debit' || !row.settlementId) continue;
    total += row.amount - (counted.get(row.id) ?? row.amount);
  }
  return round2(total);
}

// --- suggestions ----------------------------------------------------------------

export interface SettlementSuggestion {
  /** 'cover': this money in paid for those payments out. 'repay': someone
   * paying back a payment marked as owed. */
  kind: 'cover' | 'repay';
  creditId: string;
  debitIds: string[];
  /** Credit minus the debits' sum, or minus what's owed (0 for exact). */
  difference: number;
  /** A repayment of a payment already partly paid back joins its settlement. */
  settlementId?: string;
}

const DAY = 86_400_000;
const DAYS_BEFORE = 14;
const DAYS_AFTER = 3;
const MAX_DEBITS = 6;
const MAX_CANDIDATES = 14;
const TOLERANCE = 1;
/** How long after a payment its repayment is still looked for. */
const REPAY_DAYS = 90;

/** Credits that are never money passed through you. */
const NOT_A_COVER = new Set<CategoryName>(['Refund', 'Investments', 'Own Transfers', 'Salary']);
/** Debits nobody pays you back for. */
const NOT_COVERED = new Set<CategoryName>(['Investments', 'Fees & Charges', 'EMI & Loans', 'Peer Transfers', 'Own Transfers']);

const dayOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** The smallest set of candidates summing to the target within ₹1, nearest dates first. */
function findCover(target: number, candidates: SettleableRow[]): SettleableRow[] | null {
  let best: SettleableRow[] | null = null;
  let bestDiff = Infinity;
  const pick: SettleableRow[] = [];
  const walk = (start: number, sum: number) => {
    const diff = Math.abs(target - sum);
    if (pick.length > 0 && diff <= TOLERANCE) {
      const better =
        !best || pick.length < best.length || (pick.length === best.length && diff < bestDiff);
      if (better) {
        best = [...pick];
        bestDiff = diff;
      }
      return;
    }
    if (pick.length >= MAX_DEBITS || (best && pick.length + 1 >= best.length)) return;
    for (let i = start; i < candidates.length; i++) {
      const next = sum + candidates[i].amount;
      if (next > target + TOLERANCE) continue;
      pick.push(candidates[i]);
      walk(i + 1, next);
      pick.pop();
    }
  };
  walk(0, 0);
  return best;
}

/**
 * Credits that look like they paid back a set of the user's debits: same total
 * (within ₹1), debits from the two weeks before the credit (or a few days
 * after). Each debit is offered for at most one credit. `dismissed` holds
 * credit ids the user said no to.
 */
export function suggestSettlements(
  rows: readonly SettleableRow[],
  dismissed: ReadonlySet<string> = new Set(),
  preferCredits: ReadonlySet<string> = new Set(),
): SettlementSuggestion[] {
  const open = rows.filter((r) => !r.settlementId && r.amount > 0);
  const credits = open
    .filter((r) => r.type === 'credit' && !dismissed.has(r.id) && !(r.category && NOT_A_COVER.has(r.category)))
    .sort((a, b) => Number(preferCredits.has(b.id)) - Number(preferCredits.has(a.id)) || a.date.localeCompare(b.date));
  const used = new Set<string>();
  const out: SettlementSuggestion[] = [];

  // Repayments first: money in matching what someone still owes.
  const outstanding = outstandingOwed(rows);
  const owing = rows
    .filter((r) => outstanding.has(r.id))
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const debit of owing) {
    const owed = outstanding.get(debit.id)!;
    const at = dayOf(debit.date);
    const match = credits
      .filter((c) => {
        if (used.has(c.id) || Math.abs(c.amount - owed) > TOLERANCE) return false;
        const t = dayOf(c.date);
        return t >= at - DAY && t <= at + REPAY_DAYS * DAY;
      })
      .sort((a, b) => dayOf(a.date) - dayOf(b.date))[0];
    if (!match) continue;
    used.add(match.id);
    out.push({
      kind: 'repay',
      creditId: match.id,
      debitIds: [debit.id],
      difference: round2(match.amount - owed),
      ...(debit.settlementId && { settlementId: debit.settlementId }),
    });
  }

  // Payments marked as owed wait for their own repayment, not someone else's.
  const debits = open.filter(
    (r) => r.type === 'debit' && !(r.category && NOT_COVERED.has(r.category)) && !(r.owedAmount && r.owedAmount > 0),
  );
  for (const credit of credits) {
    if (used.has(credit.id)) continue;
    const at = dayOf(credit.date);
    const candidates = debits
      .filter((d) => {
        if (used.has(d.id) || d.amount > credit.amount + TOLERANCE) return false;
        const t = dayOf(d.date);
        return t >= at - DAYS_BEFORE * DAY && t <= at + DAYS_AFTER * DAY;
      })
      .sort((a, b) => Math.abs(dayOf(a.date) - at) - Math.abs(dayOf(b.date) - at) || b.amount - a.amount)
      .slice(0, MAX_CANDIDATES);
    const cover = findCover(credit.amount, candidates);
    if (!cover) continue;
    used.add(credit.id);
    for (const d of cover) used.add(d.id);
    const sum = cover.reduce((s, d) => s + d.amount, 0);
    out.push({
      kind: 'cover',
      creditId: credit.id,
      debitIds: cover.map((d) => d.id),
      difference: round2(credit.amount - sum),
    });
  }
  return out;
}

/** Open payments out near a credit's date that could join its settlement:
 * the "add a payment" choices on a suggestion card. */
export function nearbyDebits(
  rows: readonly SettleableRow[],
  credit: SettleableRow,
  exclude: ReadonlySet<string>,
  limit = 20,
): SettleableRow[] {
  const at = dayOf(credit.date);
  return rows
    .filter((r) => {
      if (r.type !== 'debit' || r.settlementId || exclude.has(r.id)) return false;
      if (r.category && NOT_COVERED.has(r.category)) return false;
      const t = dayOf(r.date);
      return t >= at - DAYS_BEFORE * DAY && t <= at + DAYS_AFTER * DAY;
    })
    .sort((a, b) => Math.abs(dayOf(a.date) - at) - Math.abs(dayOf(b.date) - at) || b.amount - a.amount)
    .slice(0, limit);
}
