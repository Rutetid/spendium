import { desc, eq } from 'drizzle-orm';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/shell/app-shell';
import { StoreHydrator } from '@/components/store-hydrator';
import { db } from '@/db';
import { rules, transactions } from '@/db/schema';
import { listAccounts } from '@/lib/accounts-server';
import { listCustomCategories } from '@/lib/custom-categories-server';
import { auth } from '@/lib/auth';

/**
 * Session guard + the single place the browser store is hydrated from
 * Postgres. Every /dashboard/* route reads the same Zustand store, so moving
 * between Overview, Transactions, Review and Rules never refetches.
 */
export default async function DashboardLayout({
  children,
}: LayoutProps<'/dashboard'>) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect('/sign-in');
  }

  const [rows, userRules, userAccounts, customCategories] = await Promise.all([
    db
      .select()
      .from(transactions)
      .where(eq(transactions.userId, session.user.id))
      .orderBy(desc(transactions.date)),
    db.select().from(rules).where(eq(rules.userId, session.user.id)),
    listAccounts(db, session.user.id),
    listCustomCategories(db, session.user.id),
  ]);

  return (
    <>
      <StoreHydrator
        transactions={rows}
        rules={userRules}
        accounts={userAccounts}
        customCategories={customCategories}
      />
      <AppShell email={session.user.email}>{children}</AppShell>
    </>
  );
}
