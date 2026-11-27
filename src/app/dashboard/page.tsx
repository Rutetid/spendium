import { asc, eq } from 'drizzle-orm';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { DashboardBody } from '@/components/dashboard-body';
import { StoreHydrator } from '@/components/store-hydrator';
import { db } from '@/db';
import { rules, transactions } from '@/db/schema';
import { auth } from '@/lib/auth';

export default async function DashboardPage() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect('/sign-in');
  }

  const [rows, userRules] = await Promise.all([
    db
      .select()
      .from(transactions)
      .where(eq(transactions.userId, session.user.id))
      .orderBy(asc(transactions.date), asc(transactions.id)),
    db.select().from(rules).where(eq(rules.userId, session.user.id)),
  ]);

  return (
    <>
      <StoreHydrator transactions={rows} rules={userRules} />
      <DashboardBody hasRows={rows.length > 0} />
    </>
  );
}
