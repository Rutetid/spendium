/**
 * Settlements (money passed through you), the Daily Expenses pass, rules per
 * direction / "always ask", and bulk selection by shape.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Transaction } from '../src/db/schema';
import { selectForBulk } from '../src/lib/agent-plan';
import { diffTransactions, summarizeChanges, undoRequests } from '../src/lib/change-diff';
import { computeKpis } from '../src/lib/dashboard';
import { fillDailyExpenses } from '../src/lib/llm-categorize';
import { matchRules, type MatchedTransaction, type MatchRule } from '../src/lib/match-rules';
import { normalizeMatchKey, type ParsedTransaction } from '../src/lib/parse-statement';
import { parseSettlementCreate, settlementProblem } from '../src/lib/settlement-request';
import { countedAmounts, countedRows, outstandingOwed, settleStatus, settledSpend, suggestSettlements } from '../src/lib/settlements';

let seq = 0;
function row(overrides: Partial<Transaction> & { amount: number; type: 'debit' | 'credit' }): Transaction {
  seq += 1;
  return {
    id: `t${seq}`,
    statementId: 's1',
    userId: 'u1',
    date: '2026-11-10',
    particulars: 'UPI/SOMEONE/BANK/1',
    category: 'Other',
    categorySource: 'auto',
    owedAmount: null,
    tags: [],
    isClarificationNeeded: false,
    userNotes: null,
    sortOrder: null,
    settlementId: null,
    accountId: 'a1',
    sourcePage: null,
    transferId: null,
    dedupeKey: null,
    ...overrides,
  };
}

// --- counting -------------------------------------------------------------------

test('an exact settlement drops out of every total', () => {
  const dad = row({ amount: 900, type: 'credit', category: 'Salary', settlementId: 'S' });
  const pharmacy = row({ amount: 900, type: 'debit', category: 'Health & Fitness', settlementId: 'S' });
  const lunch = row({ amount: 200, type: 'debit', category: 'Food & Dining' });
  const k = computeKpis(countedRows([dad, pharmacy, lunch]));
  assert.equal(k.income, 0);
  assert.equal(k.spent, 200);
  assert.equal(settledSpend([dad, pharmacy, lunch], [dad, pharmacy, lunch]), 900);
});

test('one credit covering several payments, with money left over', () => {
  const dad = row({ amount: 1000, type: 'credit', category: 'Salary', settlementId: 'S' });
  const a = row({ amount: 600, type: 'debit', category: 'Health & Fitness', settlementId: 'S' });
  const b = row({ amount: 300, type: 'debit', category: 'Transport & Fuel', settlementId: 'S' });
  const counted = countedAmounts([dad, a, b]);
  assert.equal(counted.get(dad.id), 100);
  assert.equal(counted.get(a.id), 0);
  assert.equal(counted.get(b.id), 0);
  const k = computeKpis(countedRows([dad, a, b]));
  assert.equal(k.income, 100);
  assert.equal(k.spent, 0);
});

test('an under-covered settlement leaves the remainder as spending, spread by amount', () => {
  const dad = row({ amount: 600, type: 'credit', settlementId: 'S' });
  const a = row({ amount: 600, type: 'debit', category: 'Health & Fitness', settlementId: 'S' });
  const b = row({ amount: 300, type: 'debit', category: 'Transport & Fuel', settlementId: 'S' });
  const counted = countedAmounts([dad, a, b]);
  assert.equal(counted.get(dad.id), 0);
  assert.equal(counted.get(a.id), 200);
  assert.equal(counted.get(b.id), 100);
  assert.equal(computeKpis(countedRows([dad, a, b])).spent, 300);
});

test('a settlement across a month boundary nets out in both months', () => {
  const a = row({ amount: 500, type: 'debit', category: 'Health & Fitness', date: '2026-10-29', settlementId: 'S' });
  const dad = row({ amount: 500, type: 'credit', date: '2026-11-02', settlementId: 'S' });
  const counted = countedRows([a, dad]);
  assert.equal(counted.filter((r) => r.date.startsWith('2026-10')).length, 0);
  assert.equal(counted.filter((r) => r.date.startsWith('2026-11')).length, 0);
});

test('a one-sided group (a row was taken out) counts as if unsettled', () => {
  const a = row({ amount: 500, type: 'debit', category: 'Health & Fitness', settlementId: 'S' });
  assert.equal(computeKpis(countedRows([a])).spent, 500);
});

test('no settlements: totals are unchanged', () => {
  const rows = [
    row({ amount: 50000, type: 'credit', category: 'Salary' }),
    row({ amount: 1200, type: 'debit', category: 'Food & Dining' }),
  ];
  assert.deepEqual(computeKpis(countedRows(rows)), computeKpis(rows));
});

// --- suggestions ---------------------------------------------------------------

test('suggests the payments that add up to a credit, within two weeks before it', () => {
  const a = row({ amount: 600, type: 'debit', date: '2026-11-03' });
  const b = row({ amount: 300, type: 'debit', date: '2026-11-05' });
  const noise = row({ amount: 450, type: 'debit', date: '2026-11-06' });
  const old = row({ amount: 900, type: 'debit', date: '2026-10-01' });
  const dad = row({ amount: 900, type: 'credit', date: '2026-11-08' });
  const [s] = suggestSettlements([a, b, noise, old, dad]);
  assert.equal(s?.creditId, dad.id);
  assert.deepEqual(new Set(s?.debitIds), new Set([a.id, b.id]));
  assert.equal(s?.difference, 0);
});

test('prefers fewer payments, tolerates ₹1, skips settled rows and dismissed credits', () => {
  const one = row({ amount: 899.5, type: 'debit', date: '2026-11-07' });
  const a = row({ amount: 400, type: 'debit', date: '2026-11-06' });
  const b = row({ amount: 500, type: 'debit', date: '2026-11-06' });
  const dad = row({ amount: 900, type: 'credit', date: '2026-11-08' });
  const [s] = suggestSettlements([one, a, b, dad]);
  assert.deepEqual(s?.debitIds, [one.id]);
  assert.equal(s?.difference, 0.5);
  assert.equal(suggestSettlements([one, a, b, dad], new Set([dad.id])).length, 0);
  const settled = { ...dad, settlementId: 'S' };
  assert.equal(suggestSettlements([one, a, b, settled]).length, 0);
});

test('refunds and investment credits are never offered as covers', () => {
  const a = row({ amount: 500, type: 'debit', date: '2026-11-03' });
  const refund = row({ amount: 500, type: 'credit', category: 'Refund', date: '2026-11-04' });
  assert.equal(suggestSettlements([a, refund]).length, 0);
});

// --- requests and undo ----------------------------------------------------------

test('a settlement needs money in and out, each row free', () => {
  assert.equal(parseSettlementCreate({ ids: ['a'] }).ok, false);
  assert.equal(parseSettlementCreate({ ids: ['a', 'b'], note: 'Dad' }).ok, true);
  assert.equal(settlementProblem([{ type: 'debit', settlementId: null }, { type: 'debit', settlementId: null }], 2), 'A settlement needs money in and money out.');
  assert.match(settlementProblem([{ type: 'debit', settlementId: 'X' }, { type: 'credit', settlementId: null }], 2) ?? '', /another settlement/);
  assert.equal(settlementProblem([{ type: 'debit', settlementId: null }, { type: 'credit', settlementId: null }], 2), null);
});

test('settling is summarised and undone by dissolving the new settlement', () => {
  const a = row({ amount: 900, type: 'debit' });
  const b = row({ amount: 900, type: 'credit' });
  const after = [{ ...a, settlementId: 'S' }, { ...b, settlementId: 'S' }];
  const changes = diffTransactions([a, b], after);
  assert.equal(summarizeChanges(changes).settled, 2);
  assert.deepEqual(undoRequests(changes), [{ kind: 'unsettle', settlementId: 'S', ids: [a.id, b.id], dissolve: true }]);
  const back = diffTransactions(after, [a, b]);
  assert.deepEqual(undoRequests(back), [{ kind: 'resettle', settlementId: 'S', ids: [a.id, b.id] }]);
});

// --- rules per direction, "always ask" --------------------------------------------

function parsed(particulars: string, type: 'debit' | 'credit', amount = 500): ParsedTransaction {
  return {
    page: 1,
    date: '2026-11-10',
    particulars,
    matchKey: normalizeMatchKey(particulars),
    counterparty: null,
    amount,
    type,
    category: 'Other',
    tags: [],
    isClarificationNeeded: false,
    userNotes: null,
  };
}

const rule = (o: Partial<MatchRule>): MatchRule => ({
  id: Math.random().toString(36),
  vendorPattern: 'ravikumar',
  category: 'Salary',
  confidence: 1,
  alternates: [],
  ...o,
});

test('a money-in rule leaves money out alone; ask rules suggest but flag', () => {
  const rules = [rule({ direction: 'credit', mode: 'ask' })];
  const [incoming, outgoing] = matchRules(
    [parsed('UPI/RAVI KUMAR/SBIN/1', 'credit'), parsed('UPI/RAVI KUMAR/SBIN/2', 'debit')],
    rules,
  );
  assert.equal(incoming?.category, 'Salary');
  assert.equal(incoming?.isClarificationNeeded, true);
  assert.equal(outgoing?.category, null);
});

test('one pattern may hold a rule per direction', () => {
  const rules = [
    rule({ direction: 'credit', category: 'Salary' }),
    rule({ direction: 'debit', category: 'Peer Transfers' }),
  ];
  const [incoming, outgoing] = matchRules(
    [parsed('UPI/RAVI KUMAR/SBIN/1', 'credit'), parsed('UPI/RAVI KUMAR/SBIN/2', 'debit')],
    rules,
  );
  assert.equal(incoming?.category, 'Salary');
  assert.equal(incoming?.isClarificationNeeded, false);
  assert.equal(outgoing?.category, 'Peer Transfers');
});

// --- Daily Expenses -------------------------------------------------------------------

test('only unmarked small UPI payments become Daily Expenses; anything the AI placed stays', () => {
  const m = (t: ParsedTransaction, category: MatchedTransaction['category'], flagged = false): MatchedTransaction => ({
    ...t,
    category,
    isClarificationNeeded: flagged,
  });
  const auto = parsed('UPI/MANDLA NAGARA/FDRL/5485/Pay', 'debit', 25);
  const ruled = parsed('UPI/CANTEEN/SBIN/1', 'debit', 40);
  const swiggy = parsed('UPI/SWIGGY/YESB/1', 'debit', 90);
  const unsure = parsed('UPI/RAMESH/UNBA/1', 'debit', 60);
  const big = parsed('UPI/SOMEONE/UNBA/1', 'debit', 400);
  const neft = parsed('NEFT/SOMEONE/1', 'debit', 50);
  const before = [m(auto, null), m(ruled, 'Food & Dining'), m(swiggy, null), m(unsure, null), m(big, null), m(neft, null)];
  const after = [
    m(auto, 'Unknown', true),
    m(ruled, 'Food & Dining'),
    m(swiggy, 'Food & Dining'),
    m(unsure, 'Food & Dining', true),
    m(big, 'Unknown', true),
    m(neft, 'Other'),
  ];
  assert.deepEqual(
    fillDailyExpenses(before, after).map((t) => [t.category, t.isClarificationNeeded]),
    [
      ['Daily Expenses', false],
      ['Food & Dining', false],
      ['Food & Dining', false],
      ['Food & Dining', true],
      ['Unknown', true],
      ['Other', false],
    ],
  );
});

// --- bulk selection by shape ------------------------------------------------------------

test('selectForBulk: amount, direction, weekdays, and only undecided rows by default', () => {
  const mon = row({ amount: 25, type: 'debit', date: '2026-11-09', category: 'Daily Expenses' });
  const sat = row({ amount: 25, type: 'debit', date: '2026-11-14', category: null });
  const food = row({ amount: 30, type: 'debit', date: '2026-11-10', category: 'Food & Dining' });
  const big = row({ amount: 300, type: 'debit', date: '2026-11-10', category: 'Unknown' });
  const credit = row({ amount: 20, type: 'credit', date: '2026-11-10', category: 'Other' });
  const picked = selectForBulk([mon, sat, food, big, credit], {
    maxAmount: 40,
    type: 'debit',
    weekdays: [1, 2, 3, 4, 5],
  });
  assert.deepEqual(picked.map((r) => r.id), [mon.id]);
  const withFood = selectForBulk([food], { maxAmount: 40, currentCategories: ['Food & Dining'] });
  assert.equal(withFood.length, 1);
});

// --- owed back ("Unsettled") ------------------------------------------------

test('owed: only your share counts; once repaid, the same share still counts', () => {
  const cafe = row({ amount: 1000, type: 'debit', category: 'Food & Dining', owedAmount: 500 });
  assert.equal(countedAmounts([cafe]).get(cafe.id), 500);
  assert.deepEqual([...outstandingOwed([cafe])], [[cafe.id, 500]]);

  const back = row({ amount: 500, type: 'credit', date: '2026-11-12', settlementId: 'g' });
  const settledCafe = { ...cafe, settlementId: 'g' };
  const counted = countedAmounts([settledCafe, back]);
  assert.equal(counted.get(settledCafe.id), 500);
  assert.equal(counted.get(back.id), 0);
  assert.equal(outstandingOwed([settledCafe, back]).size, 0);
  assert.equal(settleStatus(settledCafe, outstandingOwed([settledCafe, back])), 'settled');
});

test('owed: a partial repayment leaves the rest unsettled; overpaying beyond the payment is income', () => {
  const cafe = row({ amount: 1000, type: 'debit', owedAmount: 1000, settlementId: 'g' });
  const part = row({ amount: 600, type: 'credit', settlementId: 'g' });
  assert.equal(countedAmounts([cafe, part]).get(cafe.id), 0);
  assert.equal(outstandingOwed([cafe, part]).get(cafe.id), 400);
  assert.equal(settleStatus(cafe, outstandingOwed([cafe, part])), 'unsettled');

  const lots = row({ amount: 1200, type: 'credit', settlementId: 'h' });
  const meal = row({ amount: 1000, type: 'debit', owedAmount: 1000, settlementId: 'h' });
  assert.equal(countedAmounts([meal, lots]).get(lots.id), 200);
});

test('owed: a matching credit is suggested as the repayment, not used as a cover', () => {
  const cafe = row({ amount: 1000, type: 'debit', owedAmount: 500, date: '2026-11-10' });
  const before = row({ amount: 500, type: 'credit', category: 'Peer Transfers', date: '2026-11-01' });
  const back = row({ amount: 500, type: 'credit', category: 'Peer Transfers', date: '2026-11-20' });
  const [first, ...rest] = suggestSettlements([cafe, before, back]);
  assert.equal(first?.kind, 'repay');
  assert.equal(first?.creditId, back.id);
  assert.deepEqual(first?.debitIds, [cafe.id]);
  assert.ok(rest.every((s) => !s.debitIds.includes(cafe.id)));
});

test('a gap under a rupee is a fee, not leftover: the group settles fully', () => {
  const ticket = row({ id: 'irctc', amount: 3650.85, type: 'debit', settlementId: 's' });
  const back = row({ id: 'back', amount: 3650, type: 'credit', settlementId: 's' });
  const counted = countedAmounts([ticket, back]);
  assert.equal(counted.get('irctc'), 0);
  assert.equal(counted.get('back'), 0);
  // The other way round too: 85 paise extra coming in isn't income.
  const over = countedAmounts([
    row({ id: 'p', amount: 3650, type: 'debit', settlementId: 't' }),
    row({ id: 'c', amount: 3650.85, type: 'credit', settlementId: 't' }),
  ]);
  assert.equal(over.get('c'), 0);
  // A real gap still counts.
  const real = countedAmounts([
    row({ id: 'p2', amount: 3650, type: 'debit', settlementId: 'u' }),
    row({ id: 'c2', amount: 3000, type: 'credit', settlementId: 'u' }),
  ]);
  assert.equal(real.get('p2'), 650);
});
