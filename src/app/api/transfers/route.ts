import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { transactions } from '@/db/schema';
import { auth } from '@/lib/auth';
import { transferProblem } from '@/lib/own-transfers';
import { linkPairs, transferColumns } from '@/lib/transfers-server';

export const runtime = 'nodejs';

const idSchema = z.string().min(1).max(64);
const bodySchema = z.object({ debitId: idSchema, creditId: idSchema }).strict();

/**
 * Link two payments as one move between the user's own accounts: money out
 * of one, the same amount into another. Both become Own Transfers, which
 * count as neither spending nor income. Returns the two rows.
 */
export async function POST(req: Request) {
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
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success || parsed.data.debitId === parsed.data.creditId) {
    return Response.json({ error: 'Send two different payments.' }, { status: 400 });
  }
  const { debitId, creditId } = parsed.data;
  const userId = session.user.id;

  const result = await db.transaction(async (tx) => {
    const rows = await tx
      .select(transferColumns)
      .from(transactions)
      .where(and(eq(transactions.userId, userId), inArray(transactions.id, [debitId, creditId])));
    const problem = transferProblem(rows);
    if (problem) return { error: problem };
    const debit = rows.find((r) => r.type === 'debit')!;
    const credit = rows.find((r) => r.type === 'credit')!;
    return { transactions: await linkPairs(tx, userId, [{ debitId: debit.id, creditId: credit.id }]) };
  });

  if ('error' in result) {
    return Response.json({ error: result.error }, { status: 400 });
  }
  return Response.json(result);
}
