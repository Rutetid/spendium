import { count, eq } from 'drizzle-orm';
import { db } from '@/db';
import { customCategories } from '@/db/schema';
import { auth } from '@/lib/auth';
import { CUSTOM_CATEGORY_LIMIT, customNameProblem } from '@/lib/categories';
import { listCustomCategories } from '@/lib/custom-categories-server';
import { createCustomCategorySchema } from '@/lib/custom-category-request';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return Response.json({ error: 'Not signed in.' }, { status: 401 });
  return Response.json({ categories: await listCustomCategories(db, session.user.id) });
}

/** Make a category. At most CUSTOM_CATEGORY_LIMIT per user: each one adds a
 * line to every AI prompt. */
export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return Response.json({ error: 'Not signed in.' }, { status: 401 });
  const userId = session.user.id;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const parsed = createCustomCategorySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? 'Invalid category.' }, { status: 400 });
  }

  const result = await db.transaction(async (tx) => {
    const [{ n } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(customCategories)
      .where(eq(customCategories.userId, userId));
    if (n >= CUSTOM_CATEGORY_LIMIT) {
      return { error: `You can have up to ${CUSTOM_CATEGORY_LIMIT} of your own categories.`, status: 403 } as const;
    }
    const problem = customNameProblem(parsed.data.name, await listCustomCategories(tx, userId));
    if (problem) return { error: problem, status: 400 } as const;
    const [row] = await tx
      .insert(customCategories)
      .values({ id: crypto.randomUUID(), userId, ...parsed.data })
      .returning();
    return { row: row! } as const;
  });

  if ('error' in result) return Response.json({ error: result.error }, { status: result.status });
  const { id, name, base, color, description } = result.row;
  return Response.json({ category: { id, name, base, color, description } }, { status: 201 });
}
