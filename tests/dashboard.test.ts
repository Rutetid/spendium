import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Transaction } from '../src/db/schema';
import type { RuleRecord } from '../src/lib/agent-plan';
import { CATEGORIES, type CategoryType } from '../src/lib/categories';
import {
  computeCategoryBreakdown,
  computeDailySpend,
  computeKpis,
  dateFilteredRows,
  deriveDashboardRows,
  flagCounts,
  flagSource,
} from '../src/lib/dashboard';

let seq = 0;
function txn(overrides: Partial<Transaction> & { amount: number; type: 'debit' | 'credit' }): Transaction {
  seq += 1;
  return {
    id: `t${seq}`,
    statementId: 's1',
    userId: 'u1',
    date: '2026-09-10',
    particulars: 'UPIAR/1/DR/SAMPLE',
    category: 'Other',
    tags: [],
    isClarificationNeeded: false,
    userNotes: null,
    ...overrides,
  } as Transaction;
}

function rule(overrides: Partial<RuleRecord> & { vendorPattern: string }): RuleRecord {
  return {
    id: `r-${overrides.vendorPattern}`,
    category: 'Other',
    confidence: 1,
    alternates: [],
    ...overrides,
  };
}

test('computeKpis: income, spend, net balance and trading netting', () => {
  const rows = [
    txn({ amount: 100, type: 'credit' }),
    txn({ amount: 50, type: 'credit' }),
    txn({ amount: 30, type: 'debit' }),
    txn({ amount: 20, type: 'debit' }),
    // Trading: 1000 deployed, 400 withdrawn → net deployed 600
    txn({ amount: 1000, type: 'debit', category: 'Trading & Investments' }),
    txn({ amount: 400, type: 'credit', category: 'Trading & Investments' }),
  ];
  const k = computeKpis(rows);
  assert.equal(k.totalIncome, 550); // 100 + 50 + 400 (withdrawal is still a credit)
  assert.equal(k.totalSpend, 1050); // 30 + 20 + 1000
  assert.equal(k.netBalance, -500); // 550 − 1050
  assert.equal(k.tradingIn, 1000);
  assert.equal(k.tradingOut, 400);
  assert.equal(k.tradingNetDeployed, 600); // withdrawals net OUT
  assert.equal(k.incomeCount, 3);
  assert.equal(k.spendCount, 3);
});

test('computeKpis: spend-heavy statement nets negative (sign check)', () => {
  const k = computeKpis([
    txn({ amount: 33878.6, type: 'credit' }),
    txn({ amount: 52582.76, type: 'debit' }),
  ]);
  assert.equal(k.netBalance, -18704.16); // income − spend
});

test('computeKpis: penny rounding stays at 2 decimals', () => {
  const k = computeKpis([
    txn({ amount: 0.1, type: 'debit' }),
    txn({ amount: 0.2, type: 'debit' }),
  ]);
  assert.equal(k.totalSpend, 0.3);
});

test('computeCategoryBreakdown: debits only, sorted desc, nulls skipped', () => {
  const rows = [
    txn({ amount: 10, type: 'debit', category: 'Food & Grocery' }),
    txn({ amount: 5, type: 'debit', category: 'Food & Grocery' }),
    txn({ amount: 20, type: 'debit', category: 'Peer Transfers' }),
    txn({ amount: 999, type: 'credit', category: 'Peer Transfers' }), // ignored
    txn({ amount: 7, type: 'debit', category: null }), // skipped
  ];
  const slices = computeCategoryBreakdown(rows);
  assert.deepEqual(
    slices.map((s) => [s.category, s.total, s.count]),
    [
      ['Peer Transfers', 20, 1],
      ['Food & Grocery', 15, 2],
    ],
  );
});

test('computeDailySpend: debits summed per day, zero days filled, credits ignored', () => {
  const rows = [
    txn({ date: '2026-09-01', amount: 10, type: 'debit' }),
    txn({ date: '2026-09-01', amount: 5, type: 'debit' }),
    txn({ date: '2026-09-01', amount: 100, type: 'credit' }),
    txn({ date: '2026-09-03', amount: 20, type: 'debit' }),
  ];
  const days = computeDailySpend(rows);
  assert.deepEqual(days, [
    { date: '2026-09-01', spend: 15 },
    { date: '2026-09-02', spend: 0 }, // gap day stays visible
    { date: '2026-09-03', spend: 20 },
  ]);
  assert.deepEqual(computeDailySpend([]), []);
});

test('flagSource: unflagged rows return null', () => {
  assert.equal(flagSource(txn({ amount: 1, type: 'debit' }), []), null);
});

test('flagSource: flagged with no matching rule → low-confidence', () => {
  const row = txn({
    amount: 1,
    type: 'debit',
    isClarificationNeeded: true,
    particulars: 'UPIAR/1/DR/Unknown Vendor',
  });
  assert.equal(flagSource(row, [rule({ vendorPattern: 'bitcant' })]), 'low-confidence');
});

test('flagSource: matching a consistent rule → low-confidence (rule not the cause)', () => {
  const row = txn({
    amount: 1,
    type: 'debit',
    isClarificationNeeded: true,
    particulars: 'UPIAR/1/DR/BITCANT/HDFC',
  });
  assert.equal(
    flagSource(row, [rule({ vendorPattern: 'bitcant', category: 'Food & Grocery' })]),
    'low-confidence',
  );
});

test('flagSource: rule with conflicting alternates → rule-conflict (Kanishka case)', () => {
  const row = txn({
    amount: 1,
    type: 'debit',
    isClarificationNeeded: true,
    particulars: 'UPIAR/624820428810/DR/Kanishka/SBIN/9125923638',
  });
  assert.equal(
    flagSource(row, [
      rule({
        vendorPattern: 'kanishka',
        category: 'Trading & Investments',
        alternates: ['Subscriptions & Utilities'],
      }),
    ]),
    'rule-conflict',
  );
});

test('flagSource: alternates equal to own category are consistent → low-confidence', () => {
  const row = txn({
    amount: 1,
    type: 'debit',
    isClarificationNeeded: true,
    particulars: 'UPIAR/1/DR/Kanishka',
  });
  assert.equal(
    flagSource(row, [
      rule({
        vendorPattern: 'kanishka',
        category: 'Trading & Investments',
        alternates: ['Trading & Investments'],
      }),
    ]),
    'low-confidence',
  );
});

test('flagSource: multi-rule collision → rule-conflict; empty patterns never match', () => {
  const row = txn({
    amount: 1,
    type: 'debit',
    isClarificationNeeded: true,
    particulars: 'UPIAR/1/DR/SEAFOOD MARKET',
  });
  assert.equal(
    flagSource(row, [
      rule({ vendorPattern: 'seafood', category: 'Food & Grocery' }),
      rule({ vendorPattern: 'food', category: 'Peer Transfers' }),
      rule({ vendorPattern: '', category: 'Other' }), // skipped
    ]),
    'rule-conflict',
  );
});

test('flagCounts: splits flagged rows by source', () => {
  const rules = [
    rule({
      vendorPattern: 'kanishka',
      category: 'Trading & Investments',
      alternates: ['Subscriptions & Utilities'],
    }),
  ];
  const rows = [
    txn({ amount: 1, type: 'debit', isClarificationNeeded: true, particulars: 'DR/Kanishka' }),
    txn({ amount: 1, type: 'debit', isClarificationNeeded: true, particulars: 'DR/Random' }),
    txn({ amount: 1, type: 'debit', isClarificationNeeded: false, particulars: 'DR/Ok' }),
  ];
  assert.deepEqual(flagCounts(rows, rules), {
    total: 2,
    ruleConflict: 1,
    lowConfidence: 1,
  });
});

test('dateFilteredRows: date range narrows, null/undefined returns all', () => {
  const rows = [
    txn({ date: '2026-09-01', amount: 1, type: 'debit' }),
    txn({ date: '2026-09-15', amount: 2, type: 'debit' }),
    txn({ date: '2026-09-30', amount: 3, type: 'debit' }),
  ];
  assert.equal(dateFilteredRows(rows, { from: '2026-09-10', to: '2026-09-20' }).length, 1);
  assert.equal(dateFilteredRows(rows, null).length, 3);
  assert.equal(dateFilteredRows(rows, undefined).length, 3);
});

test('deriveDashboardRows: review view + source filter + category drill-down', () => {
  const rules = [
    rule({
      vendorPattern: 'kanishka',
      category: 'Trading & Investments',
      alternates: ['Subscriptions & Utilities'],
    }),
  ];
  const conflict = txn({
    amount: 10,
    type: 'debit',
    isClarificationNeeded: true,
    particulars: 'DR/Kanishka',
    category: 'Trading & Investments',
    date: '2026-09-01',
  });
  const lowConf = txn({
    amount: 20,
    type: 'debit',
    isClarificationNeeded: true,
    particulars: 'DR/Mystery',
    category: 'Other',
    date: '2026-09-02',
  });
  const clean = txn({
    amount: 30,
    type: 'debit',
    isClarificationNeeded: false,
    particulars: 'DR/Fine',
    category: 'Food & Grocery',
    date: '2026-09-03',
  });
  const all = [conflict, lowConf, clean];

  // all view: newest first by default
  const allRows = deriveDashboardRows({ transactions: all, rules, view: 'all' });
  assert.equal(allRows.length, 3);
  assert.deepEqual(
    allRows.map((r) => r.flagSource),
    [null, 'low-confidence', 'rule-conflict'],
  );

  // review view: only flagged, newest first
  const review = deriveDashboardRows({ transactions: all, rules, view: 'review' });
  assert.equal(review.length, 2);
  assert.deepEqual(review.map((r) => r.id), [lowConf.id, conflict.id]);

  // source filter
  const conflictsOnly = deriveDashboardRows({
    transactions: all,
    rules,
    view: 'review',
    reviewSource: 'rule-conflict',
  });
  assert.deepEqual(conflictsOnly.map((r) => r.id), [conflict.id]);

  // category drill-down narrows the table
  const food = deriveDashboardRows({
    transactions: all,
    rules,
    view: 'all',
    categoryFilter: 'Food & Grocery',
  });
  assert.deepEqual(food.map((r) => r.id), [clean.id]);

  // date range + review combined
  const dated = deriveDashboardRows({
    transactions: all,
    rules,
    view: 'review',
    dateRange: { from: '2026-09-02', to: '2026-09-30' },
  });
  assert.deepEqual(dated.map((r) => r.id), [lowConf.id]);
});

test('deriveDashboardRows: sort by amount honours dir, stable tie-break', () => {
  const base = {
    transactions: [
      txn({ amount: 5, type: 'debit', date: '2026-09-02' }),
      txn({ amount: 9, type: 'debit', date: '2026-09-01' }),
      txn({ amount: 5, type: 'debit', date: '2026-09-01' }),
    ],
    rules: [],
    view: 'all' as const,
  };
  const asc = deriveDashboardRows({ ...base, sort: { key: 'amount', dir: 'asc' } });
  assert.deepEqual(asc.map((r) => r.amount), [5, 5, 9]);
  // equal amounts: newer date first
  assert.deepEqual(asc.map((r) => r.date), ['2026-09-02', '2026-09-01', '2026-09-01']);

  const desc = deriveDashboardRows({ ...base, sort: { key: 'amount', dir: 'desc' } });
  assert.deepEqual(desc.map((r) => r.amount), [9, 5, 5]);

  const byDate = deriveDashboardRows({ ...base, sort: { key: 'date', dir: 'desc' } });
  assert.deepEqual(byDate.map((r) => r.date), ['2026-09-02', '2026-09-01', '2026-09-01']);
});

test('CATEGORIES stays the palette contract: every category has a color', async () => {
  const { CATEGORY_COLORS } = await import('../src/lib/chart-colors');
  for (const category of CATEGORIES as CategoryType[]) {
    assert.match(CATEGORY_COLORS[category], /^#[0-9a-f]{6}$/, category);
  }
});
