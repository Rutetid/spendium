import { z } from 'zod';
import { CATEGORIES, type CategoryName } from './categories';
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

/** Any name; checked against the user's own list (built-ins plus theirs) below. */
const categoryName = z.string().trim().min(1).max(40);
const answerable = (allowed: readonly CategoryName[], name: string) =>
  name !== 'Unknown' && allowed.includes(name);

const directionSchema = z.enum(['any', 'debit', 'credit']);
const modeSchema = z.enum(['categorize', 'ask']);
export type RuleDirection = z.infer<typeof directionSchema>;
export type RuleMode = z.infer<typeof modeSchema>;

const ruleSchema = z
  .object({
    vendorPattern: z.string().trim().min(1).max(80),
    category: categoryName,
    direction: directionSchema.optional(),
    mode: modeSchema.optional(),
    /** The rows the answer is about (see lib/vendor-answer). */
    rowIds: z.array(z.string().min(1).max(64)).max(500).optional(),
    pin: z.boolean().optional(),
    scope: z.enum(['auto', 'all']).optional(),
  })
  .strict();

export type ParsedRuleRequest =
  | {
      ok: true;
      vendorPattern: string;
      category: CategoryName;
      direction: RuleDirection;
      /** Only when the user chose it ("it varies"); else the plan decides. */
      mode: RuleMode | undefined;
      rowIds: string[];
      pin: boolean;
      scope: 'auto' | 'all';
    }
  | { ok: false; error: string };

export function parseRuleRequest(
  body: unknown,
  allowed: readonly CategoryName[] = CATEGORIES,
): ParsedRuleRequest {
  const parsed = ruleSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid rule.' };
  }
  if (!answerable(allowed, parsed.data.category)) {
    return { ok: false, error: 'Unknown category.' };
  }
  const vendorPattern = normalizeMatchKey(parsed.data.vendorPattern);
  if (vendorPattern.length < MIN_PATTERN_LENGTH) {
    return {
      ok: false,
      error: `A vendor needs at least ${MIN_PATTERN_LENGTH} letters or digits to make a rule.`,
    };
  }
  return {
    ok: true,
    vendorPattern,
    category: parsed.data.category,
    direction: parsed.data.direction ?? 'any',
    mode: parsed.data.mode,
    rowIds: [...new Set(parsed.data.rowIds ?? [])],
    pin: parsed.data.pin ?? false,
    scope: parsed.data.scope ?? 'auto',
  };
}

/** Rows a rule pattern applies to: the matcher's own test (normalised bank
 * text contains the normalised pattern, and the money moves the rule's way). */
export function rowsMatchingPattern<T extends { particulars: string; type?: string }>(
  rows: readonly T[],
  vendorPattern: string,
  direction: RuleDirection = 'any',
): T[] {
  return rows.filter(
    (row) =>
      normalizeMatchKey(row.particulars).includes(vendorPattern) &&
      (direction === 'any' || row.type === direction),
  );
}

const updateSchema = z
  .object({
    category: categoryName.optional(),
    direction: directionSchema.optional(),
    mode: modeSchema.optional(),
    /** Undo puts back recorded alternates exactly. */
    alternates: z.array(categoryName).max(20).optional(),
    /** false: change the rule only, not the payments (Undo restores those itself). */
    reapply: z.boolean().optional(),
  })
  .strict()
  .refine((u) => u.category || u.direction || u.mode || u.alternates, 'Nothing to update.');

export type RuleUpdate = {
  category?: CategoryName;
  direction?: RuleDirection;
  mode?: RuleMode;
  alternates?: CategoryName[];
  reapply?: boolean;
};

/** PATCH /api/rules/[id] payload: any of the rule's category, direction, mode. */
export function parseRuleUpdate(
  body: unknown,
  allowed: readonly CategoryName[] = CATEGORIES,
): ({ ok: true } & RuleUpdate) | { ok: false; error: string } {
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid update.' };
  }
  const { category, direction, mode, alternates, reapply } = parsed.data;
  if ((category && !answerable(allowed, category)) || alternates?.some((a) => !answerable(allowed, a))) {
    return { ok: false, error: 'Unknown category.' };
  }
  return {
    ok: true,
    ...(category && { category }),
    ...(direction && { direction }),
    ...(mode && { mode }),
    ...(alternates && { alternates }),
    ...(reapply !== undefined && { reapply }),
  };
}
