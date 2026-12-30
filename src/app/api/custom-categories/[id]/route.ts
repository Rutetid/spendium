import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { customCategories, rules, transactions } from '@/db/schema';
import { auth } from '@/lib/auth';
import { customNameProblem } from '@/lib/categories';
import { listCustomCategories, renameCategoryEverywhere } from '@/lib/custom-categories-server';
import { updateCustomCategorySchema } from '@/lib/custom-category-request';

export const runtime = 'nodejs';

/** Rename, re-base, recolour or describe a category. A rename moves its rows
 * and rules to the new name too. Returns the category and the full rows and
 * rules that changed, so the client store stays in step. */
export async function PATCH(req: Request, ctx: RouteContext<'/api/custom-categories/[id]'>) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return Response.json({ error: 'Not signed in.' }, { status: 401 });
  const userId = session.user.id;
  const { id } = await ctx.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const parsed = updateCustomCategorySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid change.' }, { status: 400 });
  }

  const result = await db.transaction(async (tx) => {
    const list = await listCustomCategories(tx, userId);
    const current = list.find((c) => c.id === id);
    if (!current) return { error: 'Category not found.', status: 404 } as const;
    const { name, ...rest } = parsed.data;
    const renamed = name !== undefined && name !== current.name;
    if (renamed) {
      const problem = customNameProblem(name, list, id);
      if (problem) return { error: problem, status: 400 } as const;
    }
    const [row] = await tx
      .update(customCategories)
      .set({ ...rest, ...(renamed ? { name } : {}) })
      .where(and(eq(customCategories.id, id), eq(customCategories.userId, userId)))
      .returning();
    if (renamed) await renameCategoryEverywhere(tx, userId, current.name, name);
    return { row: row!, renamed } as const;
  });

  if ('error' in result) return Response.json({ error: result.error }, { status: result.status });
  return Response.json(await withChanged(userId, result.row, result.renamed));
}

/** Delete a category. Its rows and rules move to the built-in it counted
 * like, so nothing becomes unsorted. */
export async function DELETE(req: Request, ctx: RouteContext<'/api/custom-categories/[id]'>) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return Response.json({ error: 'Not signed in.' }, { status: 401 });
  const userId = session.user.id;
  const { id } = await ctx.params;

  const result = await db.transaction(async (tx) => {
    const [row] = await tx
      .delete(customCategories)
      .where(and(eq(customCategories.id, id), eq(customCategories.userId, userId)))
      .returning();
    if (!row) return null;
    await renameCategoryEverywhere(tx, userId, row.name, row.base);
    return row;
  });
  if (!result) return Response.json({ error: 'Category not found.' }, { status: 404 });
  return Response.json({ id, ...(await changedUnder(userId, result.base)) });
}

type Row = typeof customCategories.$inferSelect;

async function withChanged(userId: string, row: Row, renamed: boolean) {
  const { id, name, base, color, description } = row;
  return {
    category: { id, name, base, color, description },
    ...(renamed ? await changedUnder(userId, name) : { transactions: [], rules: [] }),
  };
}

/** The rows and rules now filed under `name`: what a rename or delete touched
 * (plus any already there, which the client simply rewrites as-is). */
async function changedUnder(userId: string, name: string) {
  const [rows, ruleRows] = await Promise.all([
    db.select().from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.category, name))),
    db.select().from(rules).where(eq(rules.userId, userId)),
  ]);
  return { transactions: rows, rules: ruleRows };
}
