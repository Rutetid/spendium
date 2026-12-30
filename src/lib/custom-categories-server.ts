/**
 * Server-side reads and writes of the user's own categories. Rows and rules
 * store a category by name, so renaming or deleting one also rewrites the
 * rows and rules that use it, in the same transaction.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Database } from '@/db';
import { customCategories, rules, transactions } from '@/db/schema';
import { allCategoryNames, type CategoryName, type CustomCategory } from './categories';

type Executor = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;

const columns = {
  id: customCategories.id,
  name: customCategories.name,
  base: customCategories.base,
  color: customCategories.color,
  description: customCategories.description,
  icon: customCategories.icon,
};

/** A stored row as the client sees it. Typed, so a new column can't be left out. */
export function toCustomCategory(row: typeof customCategories.$inferSelect): CustomCategory {
  const { id, name, base, color, description, icon } = row;
  return { id, name, base, color, description, icon };
}

export async function listCustomCategories(db: Executor, userId: string): Promise<CustomCategory[]> {
  return db
    .select(columns)
    .from(customCategories)
    .where(eq(customCategories.userId, userId))
    .orderBy(asc(customCategories.createdAt));
}

/** Every category name this user may set: built-ins and their own. */
export async function allowedCategoryNames(db: Executor, userId: string): Promise<CategoryName[]> {
  return allCategoryNames(await listCustomCategories(db, userId));
}

/** Point every row and rule (and rule alternate) that uses `from` at `to`. */
export async function renameCategoryEverywhere(
  db: Executor,
  userId: string,
  from: string,
  to: string,
): Promise<void> {
  await db
    .update(transactions)
    .set({ category: to })
    .where(and(eq(transactions.userId, userId), eq(transactions.category, from)));
  await db
    .update(rules)
    .set({ category: to })
    .where(and(eq(rules.userId, userId), eq(rules.category, from)));
  await db
    .update(rules)
    .set({ alternates: sql`array_replace(${rules.alternates}, ${from}, ${to})` })
    .where(and(eq(rules.userId, userId), sql`${from} = any(${rules.alternates})`));
}
