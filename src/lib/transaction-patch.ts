import { z } from 'zod';
import type { CategorySource } from '@/db/schema';
import { CATEGORIES, type CategoryName } from './categories';

/**
 * PATCH /api/transactions payload. Pure (no I/O) so it is unit-tested
 * directly; the route only authenticates, parses with this, and runs one
 * UPDATE scoped to the session user.
 *
 * - `ids` updates many rows at once (bulk categorise). The legacy single-row
 *   `{ id, category }` shape is still accepted and normalised to `ids`.
 * - Setting `category` IS the review, so it clears `isClarificationNeeded`,
 *   unless the flag is sent explicitly (Undo restores the previous flag).
 * - A category set here is the user's own choice (`categorySource: 'you'`),
 *   so vendor-wide answers leave it alone, unless the source is sent
 *   explicitly (Undo restores the previous one).
 */
// Checked against the user's own list in parseTransactionPatch.
const categoryEnum = z.string().min(1).max(40);
const idSchema = z.string().min(1).max(64);

const patchSchema = z
  .object({
    id: idSchema.optional(),
    ids: z.array(idSchema).min(1).max(500).optional(),
    category: categoryEnum.optional(),
    userNotes: z.string().trim().max(500).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
    isClarificationNeeded: z.boolean().optional(),
    categorySource: z.enum(['auto', 'rule', 'you']).optional(),
    /** Of a payment out, how much someone owes back; null clears it. */
    owedAmount: z.number().positive().max(1e10).nullable().optional(),
  })
  .strict()
  .refine((body) => (body.id === undefined) !== (body.ids === undefined), {
    message: 'Send either id or ids.',
  })
  .refine(
    (body) =>
      body.category !== undefined ||
      body.userNotes !== undefined ||
      body.tags !== undefined ||
      body.isClarificationNeeded !== undefined ||
      body.owedAmount !== undefined,
    { message: 'Nothing to update.' },
  );

export interface TransactionUpdate {
  category?: CategoryName;
  userNotes?: string | null;
  tags?: string[];
  isClarificationNeeded?: boolean;
  categorySource?: CategorySource;
  owedAmount?: number | null;
}

export type ParsedPatch =
  | { ok: true; ids: string[]; legacy: boolean; update: TransactionUpdate }
  | { ok: false; error: string };

/** `allowed`: every category this user may set (built-ins plus their own). */
export function parseTransactionPatch(
  body: unknown,
  allowed: readonly CategoryName[] = CATEGORIES,
): ParsedPatch {
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, error: 'Invalid update payload.' };
  }
  const data = parsed.data;
  if (data.category !== undefined && !allowed.includes(data.category)) {
    return { ok: false, error: 'Invalid update payload.' };
  }
  const ids = [...new Set(data.ids ?? [data.id!])];
  const update: TransactionUpdate = {};
  if (data.category !== undefined) {
    update.category = data.category;
    update.isClarificationNeeded = false;
    update.categorySource = 'you';
  }
  if (data.owedAmount !== undefined) {
    update.owedAmount = data.owedAmount === null ? null : Math.round(data.owedAmount * 100) / 100;
  }
  if (data.categorySource !== undefined) {
    update.categorySource = data.categorySource;
  }
  if (data.isClarificationNeeded !== undefined) {
    update.isClarificationNeeded = data.isClarificationNeeded;
  }
  if (data.userNotes !== undefined) {
    update.userNotes = data.userNotes === '' ? null : data.userNotes;
  }
  if (data.tags !== undefined) {
    // Keep the user's (or categoriser's) casing; drop case-insensitive dupes.
    const seen = new Set<string>();
    update.tags = data.tags.filter((tag) => {
      const key = tag.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  return { ok: true, ids, legacy: data.id !== undefined, update };
}
