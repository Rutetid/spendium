/**
 * Server-side account reads and writes. Kept apart from the pure lib code
 * (lib/accounts) because it talks to the database.
 */
import { and, asc, eq, ne } from 'drizzle-orm';
import type { Database } from '@/db';
import { accounts } from '@/db/schema';
import type { AccountSummary } from './accounts';

export const DEFAULT_ACCOUNT_NAME = 'My account';

/** A transaction handle or the db itself. */
type Executor = Pick<Database, 'select' | 'insert' | 'update'>;

const summaryColumns = {
  id: accounts.id,
  name: accounts.name,
  bankCode: accounts.bankCode,
  last4: accounts.last4,
};

export async function listAccounts(db: Executor, userId: string): Promise<AccountSummary[]> {
  return db
    .select(summaryColumns)
    .from(accounts)
    .where(eq(accounts.userId, userId))
    .orderBy(asc(accounts.createdAt));
}

/**
 * Create an account. If one with the same bank and last 4 appeared in the
 * meantime (two uploads at once), that one is returned instead.
 */
export async function createAccount(
  db: Executor,
  userId: string,
  values: { name: string; bankCode: string | null; last4: string | null },
): Promise<AccountSummary> {
  const [created] = await db
    .insert(accounts)
    .values({ id: crypto.randomUUID(), userId, ...values })
    .onConflictDoNothing()
    .returning(summaryColumns);
  if (created) return created;
  const [existing] = await db
    .select(summaryColumns)
    .from(accounts)
    .where(
      and(
        eq(accounts.userId, userId),
        values.bankCode === null ? undefined : eq(accounts.bankCode, values.bankCode),
        values.last4 === null ? undefined : eq(accounts.last4, values.last4),
      ),
    )
    .limit(1);
  if (!existing) throw new Error('Failed to create an account.');
  return existing;
}

/**
 * Fill in an account's missing bank / last 4 from a statement. Skipped when
 * another of the user's accounts already has that pair, so the unique index
 * is never hit.
 */
export async function learnAccount(
  db: Executor,
  userId: string,
  account: AccountSummary,
  learn: Partial<Pick<AccountSummary, 'bankCode' | 'last4'>>,
): Promise<AccountSummary> {
  const next = { ...account, ...learn };
  if (next.bankCode !== null && next.last4 !== null) {
    const [clash] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        and(
          eq(accounts.userId, userId),
          eq(accounts.bankCode, next.bankCode),
          eq(accounts.last4, next.last4),
          ne(accounts.id, account.id),
        ),
      )
      .limit(1);
    if (clash) return account;
  }
  await db
    .update(accounts)
    .set(learn)
    .where(and(eq(accounts.id, account.id), eq(accounts.userId, userId)));
  return next;
}

/** The user's oldest account, created as "My account" if they have none. For the seed script. */
export async function defaultAccountId(db: Executor, userId: string): Promise<string> {
  const [first] = await listAccounts(db, userId);
  if (first) return first.id;
  const created = await createAccount(db, userId, { name: DEFAULT_ACCOUNT_NAME, bankCode: null, last4: null });
  return created.id;
}
