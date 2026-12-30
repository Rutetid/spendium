/**
 * Money moved between the user's own accounts: ₹10,000 out of SBI and
 * ₹10,000 into HDFC the same day. Neither side is spending or income, so a
 * linked pair shares a `transferId` and the category Own Transfers (neutral).
 *
 * Pairing is by shape: opposite directions, exactly the same amount, two
 * different accounts, a few days apart at most. A pair is linked without
 * asking only when it is the one obvious match AND something backs it up
 * (same or next day, or the narration names the other account / "self"),
 * and the categoriser hadn't already placed either row somewhere specific.
 * Everything else is a suggestion for Review.
 *
 * Pure; the upload route links confident pairs, the Review screen offers
 * the rest.
 */
import type { CategoryType } from './categories';

export interface TransferRow {
  id: string;
  accountId: string;
  date: string;
  amount: number;
  type: 'debit' | 'credit';
  category: CategoryType | null;
  particulars: string;
  transferId: string | null;
  settlementId: string | null;
}

export interface AccountRef {
  id: string;
  last4: string | null;
}

export interface TransferPair {
  debitId: string;
  creditId: string;
  /** Link without asking. */
  confident: boolean;
}

/** Most days between the two sides (bank holidays, NEFT batches). */
export const TRANSFER_WINDOW_DAYS = 3;
/** Smaller equal amounts in two accounts are usually coincidence (₹10 out, ₹10 in). */
export const MIN_TRANSFER_AMOUNT = 100;

/** Categories a confident pair may overwrite: the categoriser had no real opinion. */
const OVERWRITABLE = new Set<CategoryType | null>([null, 'Unknown', 'Other', 'Peer Transfers', 'Own Transfers']);
/**
 * Never a move between your own bank accounts. Trading & Investments goes to
 * a broker (Groww, Zerodha), which isn't an account Spendium has statements for.
 */
const NEVER = new Set<CategoryType | null>(['Bank Charges', 'Refund', 'Trading & Investments']);

const SELF_RE = /\b(?:self|own\s*a\/?c|own\s*account|to\s*self|from\s*self)\b/i;
const DAY = 86_400_000;
const dayOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const daysApart = (a: TransferRow, b: TransferRow) => Math.abs(dayOf(a.date) - dayOf(b.date)) / DAY;

/** The narration names an account by its last 4 digits (not inside a longer number). */
export function mentionsLast4(particulars: string, last4: string): boolean {
  return new RegExp(`(?<!\\d)${last4}(?!\\d)`).test(particulars);
}

/** Open for pairing: not already linked or settled, not obviously something else. */
function open(row: TransferRow): boolean {
  return !row.transferId && !row.settlementId && !NEVER.has(row.category);
}

function couldPair(a: TransferRow, b: TransferRow): boolean {
  return (
    a.type !== b.type &&
    a.accountId !== b.accountId &&
    Math.abs(a.amount - b.amount) < 0.005 &&
    daysApart(a, b) <= TRANSFER_WINDOW_DAYS
  );
}

/** Something beyond the shape says these two are one transfer. */
function backedUp(debit: TransferRow, credit: TransferRow, accounts: ReadonlyMap<string, AccountRef>): boolean {
  if (daysApart(debit, credit) <= 1) return true;
  const to = accounts.get(credit.accountId)?.last4;
  const from = accounts.get(debit.accountId)?.last4;
  return (
    (to !== null && to !== undefined && mentionsLast4(debit.particulars, to)) ||
    (from !== null && from !== undefined && mentionsLast4(credit.particulars, from)) ||
    SELF_RE.test(debit.particulars) ||
    SELF_RE.test(credit.particulars)
  );
}

export interface TransferCandidates {
  /** For each open row: the rows it could be the other side of. */
  of: Map<string, TransferRow[]>;
}

/** Every open row's possible other sides. */
export function transferCandidates(rows: readonly TransferRow[]): TransferCandidates {
  const pool = rows.filter((r) => open(r) && r.amount >= MIN_TRANSFER_AMOUNT);
  const byAmount = new Map<string, TransferRow[]>();
  for (const row of pool) {
    const key = row.amount.toFixed(2);
    byAmount.set(key, [...(byAmount.get(key) ?? []), row]);
  }
  const of = new Map<string, TransferRow[]>();
  for (const row of pool) {
    const same = byAmount.get(row.amount.toFixed(2)) ?? [];
    of.set(
      row.id,
      same.filter((other) => couldPair(row, other)).sort((a, b) => daysApart(row, a) - daysApart(row, b)),
    );
  }
  return { of };
}

/**
 * Pairs where each side is the other's only candidate. `involving`, when
 * given, keeps only pairs touching those rows (the rows just uploaded).
 */
export function findTransferPairs(
  rows: readonly TransferRow[],
  accounts: readonly AccountRef[],
  involving?: ReadonlySet<string>,
): TransferPair[] {
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const { of } = transferCandidates(rows);
  const pairs: TransferPair[] = [];
  for (const debit of rows) {
    if (debit.type !== 'debit') continue;
    const credits = of.get(debit.id);
    if (!credits || credits.length !== 1) continue;
    const credit = credits[0];
    if (of.get(credit.id)?.length !== 1) continue;
    if (involving && !involving.has(debit.id) && !involving.has(credit.id)) continue;
    pairs.push({
      debitId: debit.id,
      creditId: credit.id,
      confident:
        OVERWRITABLE.has(debit.category) &&
        OVERWRITABLE.has(credit.category) &&
        backedUp(debit, credit, accountById),
    });
  }
  return pairs;
}

export type TransferSuggestion =
  /** One row and the rows that could be its other side (one when unique). */
  | { kind: 'pair'; rowId: string; candidateIds: string[] }
  /** The narration names another of the user's accounts, whose side isn't uploaded. */
  | { kind: 'one-sided'; rowId: string; accountId: string };

/**
 * What Review asks about: open rows with possible other sides (debits first,
 * so each pair is asked once), and rows naming another of the user's
 * accounts with no other side in sight. `dismissed` holds row ids the user
 * said "not a transfer" to.
 */
export function suggestTransfers(
  rows: readonly TransferRow[],
  accounts: readonly AccountRef[],
  dismissed: ReadonlySet<string> = new Set(),
): TransferSuggestion[] {
  const { of } = transferCandidates(rows);
  const out: TransferSuggestion[] = [];
  const asked = new Set<string>();
  const byDate = [...rows].sort((a, b) => a.date.localeCompare(b.date) || (a.type === 'debit' ? -1 : 1));

  for (const row of byDate) {
    if (dismissed.has(row.id) || asked.has(row.id) || !open(row)) continue;
    const candidates = (of.get(row.id) ?? []).filter((c) => !dismissed.has(c.id) && !asked.has(c.id));
    if (candidates.length > 0) {
      out.push({ kind: 'pair', rowId: row.id, candidateIds: candidates.map((c) => c.id) });
      asked.add(row.id);
      if (candidates.length === 1) asked.add(candidates[0].id);
      continue;
    }
    if (row.category === 'Own Transfers') continue;
    const named = accounts.find(
      (a) => a.id !== row.accountId && a.last4 !== null && mentionsLast4(row.particulars, a.last4),
    );
    if (named && row.amount >= MIN_TRANSFER_AMOUNT) {
      out.push({ kind: 'one-sided', rowId: row.id, accountId: named.id });
      asked.add(row.id);
    }
  }
  return out;
}

/** Why two rows can't be linked as a transfer, or null when they can. */
export function transferProblem(rows: readonly TransferRow[]): string | null {
  if (rows.length !== 2) return 'Those payments were not found.';
  const [a, b] = rows;
  if (a.type === b.type) return 'A transfer needs money out of one account and into another.';
  if (a.accountId === b.accountId) return 'Both payments are in the same account.';
  if (Math.abs(a.amount - b.amount) >= 0.005) return 'The two amounts differ.';
  if (a.transferId || b.transferId) return 'A payment is already part of a transfer.';
  if (a.settlementId || b.settlementId) return 'A payment is part of a settlement.';
  return null;
}
