import { and, eq, inArray, ne } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, statements, transactions } from '@/db/schema';
import { auth } from '@/lib/auth';
import { dedupeKeys, existingKeys } from '@/lib/dedupe';
import { releaseTransfers, transferIdsOf } from '@/lib/transfers-server';

export const runtime = 'nodejs';

/**
 * Move an upload to another of the user's accounts: `{ accountId }`. Its rows
 * move with it. A transfer whose two sides end up in the same account is
 * released (money can't move from an account to itself). Rows that look like
 * ones already in the new account are kept, and counted as `duplicates` so
 * the client can say so.
 */
export async function PATCH(req: Request, ctx: RouteContext<'/api/statements/[id]'>) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return Response.json({ error: 'Not signed in.' }, { status: 401 });
  }
  const userId = session.user.id;
  const body: unknown = await req.json().catch(() => null);
  const accountId = body && typeof body === 'object' ? (body as { accountId?: unknown }).accountId : undefined;
  if (typeof accountId !== 'string' || accountId.length === 0 || accountId.length > 64) {
    return Response.json({ error: 'Say which account to move it to.' }, { status: 400 });
  }
  const { id } = await ctx.params;

  const result = await db.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)));
    if (!target) return { error: 'Account not found.' as const };
    const [statement] = await tx
      .update(statements)
      .set({ accountId })
      .where(and(eq(statements.id, id), eq(statements.userId, userId)))
      .returning({ id: statements.id });
    if (!statement) return { error: 'Upload not found.' as const };

    const moved = await tx
      .update(transactions)
      .set({ accountId })
      .where(and(eq(transactions.statementId, id), eq(transactions.userId, userId)))
      .returning();

    // Transfers between this upload and the account it moved into.
    const linked = transferIdsOf(moved);
    const partners = linked.length
      ? await tx
          .select({ transferId: transactions.transferId })
          .from(transactions)
          .where(
            and(
              eq(transactions.userId, userId),
              inArray(transactions.transferId, linked),
              eq(transactions.accountId, accountId),
              ne(transactions.statementId, id),
            ),
          )
      : [];
    const released = await releaseTransfers(tx, userId, transferIdsOf(partners));

    const others = await tx
      .select({
        date: transactions.date,
        amount: transactions.amount,
        type: transactions.type,
        particulars: transactions.particulars,
        statementId: transactions.statementId,
        dedupeKey: transactions.dedupeKey,
      })
      .from(transactions)
      .where(and(eq(transactions.accountId, accountId), ne(transactions.statementId, id)));
    const there = existingKeys(others);
    const computed = dedupeKeys(moved);
    const keys = moved.map((row, i) => row.dedupeKey ?? computed[i]);
    const duplicates = keys.filter((key) => there.has(key)).length;

    const releasedById = new Map(released.map((row) => [row.id, row]));
    return {
      transactions: [
        ...moved.map((row) => releasedById.get(row.id) ?? row),
        ...released.filter((row) => !moved.some((m) => m.id === row.id)),
      ],
      duplicates,
    };
  });

  if ('error' in result) {
    return Response.json({ error: result.error }, { status: 404 });
  }
  return Response.json(result);
}
