import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { accounts, statements, transactions } from '@/db/schema';
import { auth } from '@/lib/auth';
import { parseTransactionDelete } from '@/lib/transaction-delete';
import { allowedCategoryNames } from '@/lib/custom-categories-server';
import { parseTransactionPatch } from '@/lib/transaction-patch';
import { releaseTransfers, transferIdsOf } from '@/lib/transfers-server';

export const runtime = 'nodejs';

/** Inline and bulk edits from the transactions table (category, notes,
 * tags, review flag). Validation and the category-clears-flag rule live in
 * `lib/transaction-patch`. */
export async function PATCH(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return Response.json({ error: 'Not signed in.' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const parsed = parseTransactionPatch(body, await allowedCategoryNames(db, session.user.id));
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  // Only a payment out can be owed back, and never more than it was.
  const owed = parsed.update.owedAmount;
  if (owed !== undefined && owed !== null) {
    const targets = await db
      .select({ type: transactions.type, amount: transactions.amount })
      .from(transactions)
      .where(and(inArray(transactions.id, parsed.ids), eq(transactions.userId, session.user.id)));
    if (targets.some((t) => t.type !== 'debit')) {
      return Response.json({ error: 'Only a payment out can be owed back to you.' }, { status: 400 });
    }
    if (targets.some((t) => owed > t.amount + 0.001)) {
      return Response.json({ error: 'That’s more than the payment was.' }, { status: 400 });
    }
  }

  const rows = await db
    .update(transactions)
    .set(parsed.update)
    .where(
      and(
        inArray(transactions.id, parsed.ids),
        eq(transactions.userId, session.user.id),
      ),
    )
    .returning();

  if (rows.length === 0) {
    return Response.json({ error: 'Transaction not found.' }, { status: 404 });
  }
  return Response.json(
    parsed.legacy
      ? { transaction: rows[0], transactions: rows }
      : { transactions: rows },
  );
}

/**
 * Delete rows (`{ id }` / `{ ids }`) or one whole upload (`{ statementId }`:
 * the statement record goes too, and its rows with it by cascade), or one
 * whole account (`{ accountId }`: its uploads and rows go with it). Always
 * scoped to the signed-in user; returns the ids actually deleted, and
 * `released`: payments that were linked to a deleted one as a transfer.
 */
export async function DELETE(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return Response.json({ error: 'Not signed in.' }, { status: 401 });
  }
  const userId = session.user.id;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const parsed = parseTransactionDelete(body);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  // Each branch returns the deleted ids, or null when the upload/account isn't the user's.
  // Payments linked to a deleted one as a transfer are released, back to Review.
  const result = await db.transaction(async (tx) => {
    const scope =
      parsed.kind === 'statement'
        ? eq(transactions.statementId, parsed.statementId)
        : parsed.kind === 'account'
          ? eq(transactions.accountId, parsed.accountId)
          : null;
    const deleted: { id: string; transferId: string | null }[] = [];
    if (scope) {
      deleted.push(
        ...(await tx
          .select({ id: transactions.id, transferId: transactions.transferId })
          .from(transactions)
          .where(and(scope, eq(transactions.userId, userId)))),
      );
      const owner =
        parsed.kind === 'statement'
          ? await tx
              .delete(statements)
              .where(and(eq(statements.id, parsed.statementId), eq(statements.userId, userId)))
              .returning({ id: statements.id })
          : parsed.kind === 'account'
            ? await tx
                .delete(accounts)
                .where(and(eq(accounts.id, parsed.accountId), eq(accounts.userId, userId)))
                .returning({ id: accounts.id })
            : [];
      if (owner.length === 0) return null;
    } else if (parsed.kind === 'ids') {
      // Chunked to stay well inside Postgres' bind-parameter limit.
      for (let i = 0; i < parsed.ids.length; i += 1000) {
        deleted.push(
          ...(await tx
            .delete(transactions)
            .where(and(inArray(transactions.id, parsed.ids.slice(i, i + 1000)), eq(transactions.userId, userId)))
            .returning({ id: transactions.id, transferId: transactions.transferId })),
        );
      }
    }
    const released = await releaseTransfers(tx, userId, transferIdsOf(deleted));
    return { deleted: deleted.map((r) => r.id), released };
  });

  if (result === null) {
    return Response.json({ error: parsed.kind === 'account' ? 'Account not found.' : 'Upload not found.' }, { status: 404 });
  }
  const { deleted, released } = result;
  if (parsed.kind === 'ids' && deleted.length === 0) {
    return Response.json({ error: 'Transaction not found.' }, { status: 404 });
  }
  return Response.json({ ok: true, deleted, id: deleted[0], released });
}
