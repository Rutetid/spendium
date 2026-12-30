import { and, eq, inArray } from 'drizzle-orm';
import type { Database } from '@/db';
import { rules, transactions, type Rule, type Transaction } from '@/db/schema';
import type { CategoryType } from './categories';
import { planVendorAnswer, type VendorAnswer } from './vendor-answer';

type Executor = Pick<Database, 'select' | 'update' | 'insert'>;

/** How Undo takes a vendor answer's rule changes back. */
export type RuleUndo =
  | { kind: 'delete'; id: string }
  | {
      kind: 'restore';
      id: string;
      set: { category: CategoryType; direction: Rule['direction']; mode: Rule['mode']; alternates: CategoryType[] };
    };

export interface VendorAnswerResult {
  varies: boolean;
  mode: Rule['mode'];
  /** The vendor's rule for this direction after the answer (null if a broad
   * rule already covers it). */
  rule: Rule | null;
  /** Every rule the answer wrote, after the write. */
  rules: Rule[];
  ruleUndo: RuleUndo[];
  /** Rows that changed. */
  transactions: Transaction[];
}

/** Plan a vendor answer against the user's rows and rules and write it. Run
 * inside a transaction: rules and rows change together or not at all. */
export async function runVendorAnswer(
  tx: Executor,
  userId: string,
  answer: VendorAnswer,
): Promise<VendorAnswerResult> {
  const existing = await tx.select().from(rules).where(eq(rules.userId, userId));
  const owned = await tx
    .select({
      id: transactions.id,
      particulars: transactions.particulars,
      type: transactions.type,
      category: transactions.category,
      categorySource: transactions.categorySource,
      isClarificationNeeded: transactions.isClarificationNeeded,
      settlementId: transactions.settlementId,
      transferId: transactions.transferId,
    })
    .from(transactions)
    .where(eq(transactions.userId, userId));
  const plan = planVendorAnswer(owned, existing, answer);

  const written: Rule[] = [];
  const ruleUndo: RuleUndo[] = [];
  for (const op of plan.ruleOps) {
    if (op.kind === 'insert') {
      const [rule] = await tx
        .insert(rules)
        .values({
          id: crypto.randomUUID(),
          userId,
          vendorPattern: op.vendorPattern,
          category: op.category,
          direction: op.direction,
          mode: op.mode,
        })
        .returning();
      if (rule) {
        written.push(rule);
        ruleUndo.push({ kind: 'delete', id: rule.id });
      }
      continue;
    }
    const before = existing.find((r) => r.id === op.id);
    if (!before) continue;
    const [rule] = await tx
      .update(rules)
      .set(op.set)
      .where(and(eq(rules.id, op.id), eq(rules.userId, userId)))
      .returning();
    if (rule) {
      written.push(rule);
      ruleUndo.push({
        kind: 'restore',
        id: rule.id,
        set: {
          category: before.category,
          direction: before.direction,
          mode: before.mode,
          alternates: before.alternates as CategoryType[],
        },
      });
    }
  }

  const changed: Transaction[] = [];
  const write = async (ids: string[], categorySource: 'you' | 'rule') => {
    if (ids.length === 0) return;
    changed.push(
      ...(await tx
        .update(transactions)
        .set({ category: answer.category, categorySource, isClarificationNeeded: false })
        .where(and(inArray(transactions.id, ids), eq(transactions.userId, userId)))
        .returning()),
    );
  };
  await write(plan.youIds, 'you');
  await write(plan.ruleIds, 'rule');

  const rule =
    written.find((r) => r.vendorPattern === answer.pattern && r.direction === answer.direction) ??
    existing.find((r) => r.vendorPattern === answer.pattern && r.direction === answer.direction) ??
    null;
  return { varies: plan.varies, mode: plan.mode, rule, rules: written, ruleUndo, transactions: changed };
}
