/**
 * Server-side links between the two sides of an own-account transfer.
 * The pure rules are in lib/own-transfers.
 */
import { and, eq, gte, inArray, isNull, lte, ne } from 'drizzle-orm';
import type { Database } from '@/db';
import { transactions, type Transaction } from '@/db/schema';
import type { TransferPair, TransferRow } from './own-transfers';
import { TRANSFER_WINDOW_DAYS } from './own-transfers';

type Executor = Pick<Database, 'select' | 'update'>;

export const transferColumns = {
  id: transactions.id,
  accountId: transactions.accountId,
  date: transactions.date,
  amount: transactions.amount,
  type: transactions.type,
  category: transactions.category,
  particulars: transactions.particulars,
  transferId: transactions.transferId,
  settlementId: transactions.settlementId,
};

const shiftDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * The user's unlinked rows in other accounts than `accountId` that could be
 * the other side of something dated between `from` and `to`.
 */
export async function transferPool(
  db: Executor,
  userId: string,
  accountId: string,
  from: string,
  to: string,
): Promise<TransferRow[]> {
  return db
    .select(transferColumns)
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        ne(transactions.accountId, accountId),
        isNull(transactions.transferId),
        isNull(transactions.settlementId),
        gte(transactions.date, shiftDays(from, -TRANSFER_WINDOW_DAYS)),
        lte(transactions.date, shiftDays(to, TRANSFER_WINDOW_DAYS)),
      ),
    );
}

/**
 * Link pairs: both rows of each get one shared transfer id (the value in
 * `.set` is evaluated once per UPDATE), category Own Transfers, and leave
 * Review. Run inside a transaction: a pair that can't link both rows throws,
 * which rolls the whole thing back. Returns the changed rows.
 */
export async function linkPairs(
  db: Executor,
  userId: string,
  pairs: readonly Pick<TransferPair, 'debitId' | 'creditId'>[],
): Promise<Transaction[]> {
  const changed: Transaction[] = [];
  for (const pair of pairs) {
    const rows = await db
      .update(transactions)
      .set({ transferId: crypto.randomUUID(), category: 'Own Transfers', isClarificationNeeded: false })
      .where(
        and(
          eq(transactions.userId, userId),
          inArray(transactions.id, [pair.debitId, pair.creditId]),
          isNull(transactions.transferId),
        ),
      )
      .returning();
    if (rows.length !== 2) throw new Error('A transfer could not link both of its payments.');
    changed.push(...rows);
  }
  return changed;
}

/**
 * Unlink transfers by id: their remaining payments count as ordinary ones
 * again, back in Review as Unknown. For when one side is deleted, or a move
 * puts both sides in the same account. Returns the changed rows.
 */
export async function releaseTransfers(
  db: Executor,
  userId: string,
  transferIds: readonly string[],
): Promise<Transaction[]> {
  const ids = [...new Set(transferIds)];
  if (ids.length === 0) return [];
  return db
    .update(transactions)
    .set({ transferId: null, category: 'Unknown', categorySource: 'auto', isClarificationNeeded: true })
    .where(and(eq(transactions.userId, userId), inArray(transactions.transferId, ids)))
    .returning();
}

/** The transfer ids among these rows (to release once the rows are gone). */
export function transferIdsOf(rows: readonly { transferId: string | null }[]): string[] {
  return [...new Set(rows.flatMap((r) => (r.transferId ? [r.transferId] : [])))];
}
