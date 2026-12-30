import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { accounts } from '@/db/schema';
import { cleanAccountName } from '@/lib/accounts';
import { auth } from '@/lib/auth';

export const runtime = 'nodejs';

/** Rename an account: `{ name }`. (Deleting one goes through DELETE /api/transactions.) */
export async function PATCH(req: Request, ctx: RouteContext<'/api/accounts/[id]'>) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return Response.json({ error: 'Not signed in.' }, { status: 401 });
  }
  const body: unknown = await req.json().catch(() => null);
  const raw = body && typeof body === 'object' ? (body as { name?: unknown }).name : undefined;
  const name = typeof raw === 'string' ? cleanAccountName(raw) : null;
  if (!name) {
    return Response.json({ error: 'Give the account a name.' }, { status: 400 });
  }
  const { id } = await ctx.params;
  const [account] = await db
    .update(accounts)
    .set({ name })
    .where(and(eq(accounts.id, id), eq(accounts.userId, session.user.id)))
    .returning({ id: accounts.id, name: accounts.name, bankCode: accounts.bankCode, last4: accounts.last4 });
  if (!account) {
    return Response.json({ error: 'Account not found.' }, { status: 404 });
  }
  return Response.json({ account });
}
