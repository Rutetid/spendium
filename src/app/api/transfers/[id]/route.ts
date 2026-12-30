import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { transactions } from '@/db/schema';
import { auth } from '@/lib/auth';

export const runtime = 'nodejs';

/**
 * Unlink a transfer: both payments count as ordinary ones again, back in
 * Review as Unknown. (The client's Undo restores their earlier categories.)
 */
export async function DELETE(req: Request, ctx: RouteContext<'/api/transfers/[id]'>) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return Response.json({ error: 'Not signed in.' }, { status: 401 });
  }
  const { id } = await ctx.params;
  const released = await db
    .update(transactions)
    .set({ transferId: null, category: 'Unknown', categorySource: 'auto', isClarificationNeeded: true })
    .where(and(eq(transactions.transferId, id), eq(transactions.userId, session.user.id)))
    .returning();
  if (released.length === 0) {
    return Response.json({ error: 'Transfer not found.' }, { status: 404 });
  }
  return Response.json({ transactions: released });
}
