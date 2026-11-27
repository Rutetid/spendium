import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { transactions } from '@/db/schema';
import { CATEGORIES, type CategoryType } from '@/lib/categories';
import { auth } from '@/lib/auth';

export const runtime = 'nodejs';

/** Inline category correction from the Review Required view. Assigning a
 * category IS the review — so the flag always clears with it. */
const patchSchema = z.object({
  id: z.string().min(1).max(64),
  category: z.enum(CATEGORIES as [CategoryType, ...CategoryType[]]),
});

const deleteSchema = z.object({
  id: z.string().min(1).max(64),
});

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
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid update payload.' },
      { status: 400 },
    );
  }

  const [row] = await db
    .update(transactions)
    .set({
      category: parsed.data.category,
      isClarificationNeeded: false,
    })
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
  return Response.json({ transaction: row });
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
