import { z } from 'zod';
import { CATEGORIES, type CategoryType } from './categories';
import { normalizeMatchKey } from './parse-statement';

/**
 * POST /api/rules payload: "this vendor is always this category", sent from
 * the Review screen. Pure (no I/O), so it's unit-tested directly; the route
 * authenticates, parses with this, then runs the same `planRuleChange` the
 * chat agent's create_rule tool uses, so a rule saved here behaves exactly
 * like one saved through the copilot.
 */

/** Shorter patterns match too much: a 2-letter rule would catch half the
 * statement. The chat tool has no such floor; the UI sends display vendors,
 * so it can afford one. */
export const MIN_PATTERN_LENGTH = 3;

const ANSWERABLE = CATEGORIES.filter((c) => c !== 'Unknown') as [CategoryType, ...CategoryType[]];

const ruleSchema = z
  .object({
    vendorPattern: z.string().trim().min(1).max(80),
    category: z.enum(ANSWERABLE),
  })
  .strict();

export type ParsedRuleRequest =
  | { ok: true; vendorPattern: string; category: CategoryType }
  | { ok: false; error: string };

export function parseRuleRequest(body: unknown): ParsedRuleRequest {
  const parsed = ruleSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid rule.' };
  }
  const vendorPattern = normalizeMatchKey(parsed.data.vendorPattern);
  if (vendorPattern.length < MIN_PATTERN_LENGTH) {
    return {
      ok: false,
      error: `A vendor needs at least ${MIN_PATTERN_LENGTH} letters or digits to make a rule.`,
    };
  }
  return { ok: true, vendorPattern, category: parsed.data.category };
}

/** Rows a rule pattern applies to: the matcher's own test (normalised bank
 * text contains the normalised pattern). */
export function rowsMatchingPattern<T extends { particulars: string }>(
  rows: readonly T[],
  vendorPattern: string,
): T[] {
  return rows.filter((row) => normalizeMatchKey(row.particulars).includes(vendorPattern));
}

const updateSchema = z.object({ category: z.enum(ANSWERABLE) }).strict();

/** PATCH /api/rules/[id] payload: the rule's new category. */
export function parseRuleUpdate(
  body: unknown,
): { ok: true; category: CategoryType } | { ok: false; error: string } {
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid update.' };
  }
  return { ok: true, category: parsed.data.category };
}
