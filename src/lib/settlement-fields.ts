import { sql } from 'drizzle-orm';
import { transactions } from '@/db/schema';
import { SETTLEMENT_TAG } from './settlements';

/**
 * Column values for a row joining or leaving a settlement, shared by the
 * settlement routes and the copilot's settle tool. A settled row carries the
 * one tag `settlement` (its other tags only described the vendor) and needs
 * no review: it counts as neither spending nor income.
 */
export const joinSettlement = (settlementId: string) => ({
  settlementId,
  tags: [SETTLEMENT_TAG],
  isClarificationNeeded: false,
});

/** Leaving drops the tag again; Undo restores any earlier tags itself. */
export const leaveSettlement = () => ({
  settlementId: null,
  tags: sql`array_remove(${transactions.tags}, ${SETTLEMENT_TAG})`,
});
