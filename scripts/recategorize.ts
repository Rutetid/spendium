/**
 * One-off move to the 2026-12-31 category set. Two steps, so the AI runs once:
 *
 *   node --env-file=.env --import tsx scripts/recategorize.ts plan out.json
 *     Maps rules, re-sorts transactions (rules first, then the categoriser,
 *     then the Daily Expenses fill, as an upload does) and writes every
 *     change to out.json with old → new counts. Writes nothing to the DB.
 *
 *     Add `--only <regex>` to re-sort just the rows whose narration matches.
 *
 *   node --env-file=.env --import tsx scripts/recategorize.ts apply out.json
 *     Writes the planned changes, one DB transaction per user.
 *
 * Left alone: settled rows and transfers keep a mapped category (it doesn't
 * count either way). Rows you set by hand keep your choice, mapped across;
 * only ambiguous ones (Food & Grocery, Subscriptions & Utilities, Income)
 * are re-sorted. Existing tags and notes are kept.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { db, pool } from '../src/db';
import { rules, transactions } from '../src/db/schema';
import { isCategory, type CategoryType } from '../src/lib/categories';
import { categorizeTransactions, fillDailyExpenses } from '../src/lib/llm-categorize';
import { matchRules, type MatchRule } from '../src/lib/match-rules';
import { normalizeMatchKey } from '../src/lib/parse-statement';
import { vendorName } from '../src/lib/vendor';

/** Old names with one clear new home. */
const DIRECT: Record<string, CategoryType> = {
  'Daily Expenses': 'Daily Expenses',
  'Clothing & Apparel': 'Shopping',
  'General Shopping & Electronics': 'Shopping',
  'Travel & Trips': 'Travel',
  Transport: 'Transport & Fuel',
  Medical: 'Health & Fitness',
  'Trading & Investments': 'Investments',
  'Peer Transfers': 'Peer Transfers',
  'Own Transfers': 'Own Transfers',
  'Bank Charges': 'Fees & Charges',
  Refund: 'Refund',
  Other: 'Other',
  Unknown: 'Unknown',
};
/** Old names that split: the closest new one when a guess is forced. */
const AMBIGUOUS: Record<string, CategoryType> = {
  'Food & Grocery': 'Food & Dining',
  'Subscriptions & Utilities': 'Bills & Utilities',
  Income: 'Other Income',
};
/** Known merchants decide an ambiguous rule or hand-set row. */
const MERCHANTS: [RegExp, CategoryType][] = [
  [/swiggy|zomato|eatsure|dominos|mcdonald|kfc|starbucks|chaayos/, 'Food & Dining'],
  [/blinkit|zepto|instamart|bigbasket|dmart|jiomart|kirana|milk/, 'Groceries'],
  [/netflix|spotify|hotstar|primevideo|youtube|sonyliv|zee5|jiocinema/, 'Entertainment'],
  [/bescom|electricity|broadband|airtel|jiofiber|vodafone|hathway|actfibernet|indane|bharatgas/, 'Bills & Utilities'],
  [/licindia|licofindia|insurance|policybazaar|acko|hdfclife|icicipru/, 'Insurance'],
  [/salary|payroll/, 'Salary'],
  [/intpd|interest|creditinterest/, 'Other Income'],
];

function mapCategory(old: string | null, key: string): { category: CategoryType | null; ambiguous: boolean } {
  if (old === null) return { category: null, ambiguous: false };
  if (isCategory(old) && !(old in DIRECT) && !(old in AMBIGUOUS)) return { category: old, ambiguous: false };
  if (old in DIRECT) return { category: DIRECT[old]!, ambiguous: false };
  const merchant = MERCHANTS.find(([re]) => re.test(key))?.[1];
  if (merchant) return { category: merchant, ambiguous: false };
  return { category: AMBIGUOUS[old] ?? 'Unknown', ambiguous: true };
}

interface Plan {
  rules: { id: string; category: CategoryType; alternates: string[] }[];
  transactions: {
    id: string;
    category: CategoryType;
    categorySource: 'auto' | 'rule' | 'you';
    isClarificationNeeded: boolean;
  }[];
  summary: Record<string, Record<string, number>>;
}

async function plan(out: string, only?: RegExp) {
  const users = [...new Set((await db.select({ id: transactions.userId }).from(transactions)).map((r) => r.id))];
  const result: Plan = { rules: [], transactions: [], summary: {} };
  const count = (from: string | null, to: string) => {
    const k = from ?? '(none)';
    result.summary[k] ??= {};
    result.summary[k][to] = (result.summary[k][to] ?? 0) + 1;
  };

  for (const userId of users) {
    const userRules = await db.select().from(rules).where(eq(rules.userId, userId));
    const mappedRules: MatchRule[] = userRules.map((r) => {
      const category = mapCategory(r.category, r.vendorPattern).category ?? 'Unknown';
      const alternates = r.alternates.map((a) => mapCategory(a, r.vendorPattern).category ?? 'Unknown');
      result.rules.push({ id: r.id, category, alternates });
      return { ...r, category, alternates };
    });

    const rows = await db.select().from(transactions).where(eq(transactions.userId, userId));
    const resort: typeof rows = [];
    for (const row of rows) {
      if (only && !only.test(row.particulars)) continue;
      const key = normalizeMatchKey(row.particulars);
      const mapped = mapCategory(row.category, key);
      const fixed = row.settlementId || row.transferId || row.category === 'Own Transfers';
      if (fixed || (row.categorySource === 'you' && !mapped.ambiguous)) {
        const category = mapped.category ?? 'Unknown';
        result.transactions.push({
          id: row.id,
          category,
          categorySource: row.categorySource,
          isClarificationNeeded: row.isClarificationNeeded,
        });
        count(row.category, category);
      } else {
        resort.push(row);
      }
    }

    // As an upload does, per statement (the Peer Transfers check looks for
    // two-way flows within the batch): rules, then the categoriser, then the
    // Daily Expenses fill.
    const byStatement = new Map<string, typeof rows>();
    for (const row of resort) byStatement.set(row.statementId, [...(byStatement.get(row.statementId) ?? []), row]);
    for (const batch of byStatement.values()) {
      const parsed = batch.map((row) => ({
        page: row.sourcePage ?? 1,
        date: row.date,
        particulars: row.particulars,
        matchKey: normalizeMatchKey(row.particulars),
        counterparty: vendorName(row.particulars),
        amount: row.amount,
        type: row.type,
        category: 'Other' as const,
        tags: row.tags,
        isClarificationNeeded: false,
        userNotes: row.userNotes,
      }));
      const matched = matchRules(parsed, mappedRules);
      const sorted = fillDailyExpenses(matched, await categorizeTransactions(matched));
      sorted.forEach((t, i) => {
        const row = batch[i]!;
        const category = (t.category ?? 'Unknown') as CategoryType;
        result.transactions.push({
          id: row.id,
          category,
          categorySource: matched[i]!.category !== null ? 'rule' : 'auto',
          isClarificationNeeded: t.isClarificationNeeded,
        });
        count(row.category, category);
      });
      console.log(`  ${userId.slice(0, 8)}: sorted ${batch.length} rows`);
    }
  }

  writeFileSync(out, JSON.stringify(result, null, 2));
  for (const [from, tos] of Object.entries(result.summary).sort()) {
    const parts = Object.entries(tos)
      .sort((a, b) => b[1] - a[1])
      .map(([to, n]) => `${to} ${n}`);
    console.log(`${from.padEnd(32)} → ${parts.join(', ')}`);
  }
  console.log(`\n${result.rules.length} rules, ${result.transactions.length} transactions planned → ${out}`);
}

async function apply(file: string) {
  const p = JSON.parse(readFileSync(file, 'utf8')) as Plan;
  const bad = [...p.rules.map((r) => r.category), ...p.transactions.map((t) => t.category)].filter((c) => !isCategory(c));
  if (bad.length > 0) throw new Error(`Plan has unknown categories: ${[...new Set(bad)].join(', ')}`);
  await db.transaction(async (tx) => {
    for (const r of p.rules) {
      await tx.update(rules).set({ category: r.category, alternates: r.alternates }).where(eq(rules.id, r.id));
    }
    for (const t of p.transactions) {
      await tx
        .update(transactions)
        .set({ category: t.category, categorySource: t.categorySource, isClarificationNeeded: t.isClarificationNeeded })
        .where(eq(transactions.id, t.id));
    }
  });
  console.log(`Applied: ${p.rules.length} rules, ${p.transactions.length} transactions.`);
}

async function main() {
  const [mode, file, flag, pattern] = process.argv.slice(2);
  const only = flag === '--only' && pattern ? new RegExp(pattern, 'i') : undefined;
  try {
    if (mode === 'plan' && file) await plan(file, only);
    else if (mode === 'apply' && file) await apply(file);
    else console.log('Usage: recategorize.ts plan <out.json> | apply <out.json>');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
