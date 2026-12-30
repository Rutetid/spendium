import { db } from '@/db';
import { auth } from '@/lib/auth';
import { allowedCategoryNames } from '@/lib/custom-categories-server';
import { parseRuleRequest } from '@/lib/rule-request';
import { runVendorAnswer } from '@/lib/vendor-answer-server';

export const runtime = 'nodejs';

/**
 * Answer "what is this vendor?" from Review, or from changing one row in
 * Transactions, and apply it to the rows already here. The plan lives in
 * lib/vendor-answer: one direction at a time; hand-set, settled and
 * transfer rows untouched; a vendor that varies switches to "always ask"
 * instead of being overwritten. Rule writes and row updates commit together.
 *
 * Returns { varies, mode, rule, rules, ruleUndo, transactions }: the rows
 * that changed and how to take the rule changes back, for Undo.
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
  const userId = session.user.id;
  const parsed = parseRuleRequest(body, await allowedCategoryNames(db, userId));
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const result = await db.transaction((tx) =>
    runVendorAnswer(tx, userId, {
      pattern: parsed.vendorPattern,
      direction: parsed.direction,
      category: parsed.category,
      rowIds: parsed.rowIds,
      pin: parsed.pin,
      scope: parsed.scope,
      mode: parsed.mode,
    }),
  );

  return Response.json(result);
}
