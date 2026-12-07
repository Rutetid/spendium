import type { CategoryType } from './categories';
import type { ParsedTransaction } from './parse-statement';

export interface MatchRule {
  id: string;
  vendorPattern: string;
  category: CategoryType;
  confidence: number;
  alternates: readonly string[];
}

export type MatchedTransaction = Omit<ParsedTransaction, 'category'> & {
  category: CategoryType | null;
};

export function matchRules(
  transactions: readonly ParsedTransaction[],
  rules: readonly MatchRule[],
): MatchedTransaction[] {
  const seenIds = new Set<string>();
  const activeRules: MatchRule[] = [];
  for (const rule of rules) {
    if (rule.vendorPattern.length === 0 || seenIds.has(rule.id)) continue;
    seenIds.add(rule.id);
    activeRules.push(rule);
  }

  return transactions.map((txn) => {
    const matched = activeRules.filter((rule) =>
      txn.matchKey.includes(rule.vendorPattern),
    );

    if (matched.length === 0) {
      return { ...txn, category: null, isClarificationNeeded: false };
    }

    if (matched.length === 1) {
      const [rule] = matched;
      const consistent = rule.alternates.every(
        (alternate) => alternate === rule.category,
      );
      return {
        ...txn,
        category: rule.category,
        isClarificationNeeded: !consistent,
      };
    }

    let best = matched[0];
    for (const rule of matched) {
      if (rule.confidence > best.confidence) best = rule;
    }
    return { ...txn, category: best.category, isClarificationNeeded: true };
  });
}
