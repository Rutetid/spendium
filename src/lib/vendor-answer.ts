import type { CategorySource, RuleDirection, RuleMode } from '@/db/schema';
import type { CategoryName } from './categories';
import { normalizeMatchKey } from './parse-statement';

/**
 * One answer about a vendor ("Singh J is Peer Transfers"), from Review or
 * from changing one row in Transactions, planned before anything is written.
 * Pure, so the rules are unit-tested; POST /api/rules runs the plan.
 *
 * - The answer covers one direction: money out and money in from the same
 *   person are different questions (you pay Jayshree back; she pays you).
 * - It sets every matching row in that direction and saves a rule, except
 *   rows the user set by hand, settled rows and own-account transfers.
 * - A vendor that has already been given a different category in that
 *   direction (by the user, or by a rule) "varies": only the rows asked
 *   about change, and the rule switches to "always ask", so future payments
 *   come to Review with the latest answer as the suggestion instead of being
 *   sorted silently. `scope: 'all'` overrides that ("change all instead").
 */

export interface AnswerRow {
  id: string;
  particulars: string;
  type: 'debit' | 'credit';
  category: CategoryName | null;
  categorySource: CategorySource;
  isClarificationNeeded: boolean;
  settlementId: string | null;
  transferId: string | null;
}

export interface AnswerRule {
  id: string;
  vendorPattern: string;
  category: CategoryName;
  direction: RuleDirection;
  mode: RuleMode;
  alternates: readonly string[];
}

export interface VendorAnswer {
  /** Normalised vendor text (see normalizeMatchKey). */
  pattern: string;
  direction: RuleDirection;
  category: CategoryName;
  /** The rows the answer was given about (a Review card's rows, or the one
   * row changed in Transactions). They always change. */
  rowIds: readonly string[];
  /** The rows were picked one by one (a table edit): they become the user's
   * own ('you'), so later vendor-wide answers leave them alone. */
  pin?: boolean;
  /** 'all': change every row in that direction, hand-set ones too, and keep
   * one category for the vendor even if it varied before. */
  scope?: 'auto' | 'all';
  /** 'ask': the user said this vendor varies; only `rowIds` change. */
  mode?: RuleMode;
}

export type RuleOp =
  | { kind: 'insert'; vendorPattern: string; direction: RuleDirection; category: CategoryName; mode: RuleMode }
  | {
      kind: 'update';
      id: string;
      set: { category?: CategoryName; direction?: RuleDirection; mode?: RuleMode; alternates?: string[] };
    };

export interface AnswerPlan {
  /** The vendor's rows in this direction don't share one category. */
  varies: boolean;
  /** Mode of the vendor's rule after the answer. */
  mode: RuleMode;
  ruleOps: RuleOp[];
  /** Rows to set to the category as the user's own choice. */
  youIds: string[];
  /** Rows to set to the category as the rule's doing. */
  ruleIds: string[];
}

/** Rows a vendor answer never touches: they're already accounted for. */
export function isFixedRow(row: Pick<AnswerRow, 'settlementId' | 'transferId'>): boolean {
  return row.settlementId !== null || row.transferId !== null;
}

const opposite = (d: 'debit' | 'credit'): 'debit' | 'credit' => (d === 'debit' ? 'credit' : 'debit');

export function planVendorAnswer(
  rows: readonly AnswerRow[],
  rules: readonly AnswerRule[],
  answer: VendorAnswer,
): AnswerPlan {
  const { pattern, direction, category } = answer;
  const scope = answer.scope ?? 'auto';
  const given = new Set(answer.rowIds);
  const inDirection = (type: AnswerRow['type']) => direction === 'any' || type === direction;
  const matching = rows.filter(
    (row) => inDirection(row.type) && normalizeMatchKey(row.particulars).includes(pattern),
  );

  const exact = rules.find((r) => r.vendorPattern === pattern && r.direction === direction);
  const broad =
    direction === 'any' ? undefined : rules.find((r) => r.vendorPattern === pattern && r.direction === 'any');
  const governing = exact ?? broad;

  let varies: boolean;
  if (answer.mode === 'ask') varies = true;
  else if (scope === 'all') varies = false;
  else {
    // A rule made for both directions at once ("Jayshree is Peer Transfers")
    // never decided this direction on its own: answering it differently
    // splits the rule rather than marking the vendor as varying.
    const decidedOtherwise = matching.some(
      (row) =>
        !given.has(row.id) &&
        !isFixedRow(row) &&
        (row.categorySource === 'you' || (row.categorySource === 'rule' && exact !== undefined)) &&
        row.category !== null &&
        row.category !== 'Unknown' &&
        row.category !== category,
    );
    const ruleDisagrees = exact !== undefined && exact.mode === 'categorize' && exact.category !== category;
    varies = decidedOtherwise || ruleDisagrees || governing?.mode === 'ask';
  }
  const mode: RuleMode = varies ? 'ask' : 'categorize';

  const ruleOps: RuleOp[] = [];
  if (exact) {
    const differs =
      exact.category !== category || exact.mode !== mode || exact.alternates.length > 0;
    if (differs) ruleOps.push({ kind: 'update', id: exact.id, set: { category, mode, alternates: [] } });
  } else if (broad && direction !== 'any') {
    const keepsCovering = !varies && broad.mode === 'categorize' && broad.category === category;
    if (!keepsCovering) {
      // The broad rule keeps the other direction; this one gets its own.
      ruleOps.push({ kind: 'update', id: broad.id, set: { direction: opposite(direction) } });
      ruleOps.push({ kind: 'insert', vendorPattern: pattern, direction, category, mode });
    }
  } else {
    ruleOps.push({ kind: 'insert', vendorPattern: pattern, direction, category, mode });
  }

  const askedAbout = rows.filter((row) => given.has(row.id)).map((row) => row.id);
  if (varies) return { varies, mode, ruleOps, youIds: askedAbout, ruleIds: [] };

  const pin = answer.pin ?? false;
  const others = matching
    .filter(
      (row) =>
        !given.has(row.id) &&
        !isFixedRow(row) &&
        (scope === 'all' || row.categorySource !== 'you') &&
        (row.category !== category || row.isClarificationNeeded || row.categorySource !== 'rule'),
    )
    .map((row) => row.id);
  return {
    varies,
    mode,
    ruleOps,
    youIds: pin ? askedAbout : [],
    ruleIds: pin ? others : [...askedAbout, ...others],
  };
}
