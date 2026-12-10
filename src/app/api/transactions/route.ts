import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { transactions } from '@/db/schema';
import { auth } from '@/lib/auth';
import { parseTransactionPatch } from '@/lib/transaction-patch';

export const runtime = 'nodejs';

const deleteSchema = z.object({
  id: z.string().min(1).max(64),
});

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
  const parsed = parseTransactionPatch(body);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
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

export async function DELETE(req: Request) {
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
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid delete payload.' },
      { status: 400 },
    );
  }

  const [row] = await db
    .delete(transactions)
    .where(
      and(
        eq(transactions.id, parsed.data.id),
        eq(transactions.userId, session.user.id),
      ),
    )
    .returning();

  if (!row) {
    return Response.json({ error: 'Transaction not found.' }, { status: 404 });
  }
  return Response.json({ ok: true, id: row.id });
}
