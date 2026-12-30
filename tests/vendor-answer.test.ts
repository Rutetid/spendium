import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planVendorAnswer, type AnswerRow, type AnswerRule } from '../src/lib/vendor-answer';

let n = 0;
const row = (over: Partial<AnswerRow> = {}): AnswerRow => ({
  id: `r${++n}`,
  particulars: 'UPIAB/1/CR/SINGH J/SBIN/x',
  type: 'credit',
  category: 'Unknown',
  categorySource: 'auto',
  isClarificationNeeded: true,
  settlementId: null,
  transferId: null,
  ...over,
});
const rule = (over: Partial<AnswerRule> = {}): AnswerRule => ({
  id: 'rule1',
  vendorPattern: 'singhj',
  category: 'Peer Transfers',
  direction: 'credit',
  mode: 'categorize',
  alternates: [],
  ...over,
});

test('one table edit sets the whole vendor in that direction and saves a rule', () => {
  const edited = row();
  const sibling = row();
  const outgoing = row({ type: 'debit', particulars: 'UPIAR/2/DR/SINGH J/SBIN/x' });
  const plan = planVendorAnswer([edited, sibling, outgoing], [], {
    pattern: 'singhj',
    direction: 'credit',
    category: 'Peer Transfers',
    rowIds: [edited.id],
    pin: true,
  });
  assert.equal(plan.varies, false);
  assert.deepEqual(plan.youIds, [edited.id]);
  assert.deepEqual(plan.ruleIds, [sibling.id]);
  assert.deepEqual(plan.ruleOps, [
    { kind: 'insert', vendorPattern: 'singhj', direction: 'credit', category: 'Peer Transfers', mode: 'categorize' },
  ]);
});

test('hand-set, settled and transfer rows are left alone', () => {
  const edited = row();
  const mine = row({ category: 'Peer Transfers', categorySource: 'you', isClarificationNeeded: false });
  const settled = row({ settlementId: 's1' });
  const moved = row({ transferId: 't1' });
  const plan = planVendorAnswer([edited, mine, settled, moved], [], {
    pattern: 'singhj',
    direction: 'credit',
    category: 'Peer Transfers',
    rowIds: [edited.id],
    pin: true,
  });
  assert.deepEqual(plan.ruleIds, []);
});

test('a second, different answer in the same direction marks the vendor as varying', () => {
  const earlier = row({ category: 'Income', categorySource: 'you', isClarificationNeeded: false });
  const edited = row();
  const untouched = row();
  const plan = planVendorAnswer([earlier, edited, untouched], [], {
    pattern: 'singhj',
    direction: 'credit',
    category: 'Peer Transfers',
    rowIds: [edited.id],
    pin: true,
  });
  assert.equal(plan.varies, true);
  assert.equal(plan.mode, 'ask');
  assert.deepEqual(plan.youIds, [edited.id]);
  assert.deepEqual(plan.ruleIds, []);
  assert.equal(plan.ruleOps[0]?.kind, 'insert');
  assert.equal((plan.ruleOps[0] as { mode: string }).mode, 'ask');
});

test('an existing rule for that direction that disagrees switches to ask, not overwrite', () => {
  const edited = row();
  const plan = planVendorAnswer([edited], [rule({ category: 'Income' })], {
    pattern: 'singhj',
    direction: 'credit',
    category: 'Peer Transfers',
    rowIds: [edited.id],
    pin: true,
  });
  assert.equal(plan.varies, true);
  assert.deepEqual(plan.ruleOps, [
    { kind: 'update', id: 'rule1', set: { category: 'Peer Transfers', mode: 'ask', alternates: [] } },
  ]);
});

test('"change all" overrides: every row in the direction, hand-set ones too, one category', () => {
  const earlier = row({ category: 'Income', categorySource: 'you', isClarificationNeeded: false });
  const edited = row();
  const plan = planVendorAnswer([earlier, edited], [rule({ category: 'Income', mode: 'ask' })], {
    pattern: 'singhj',
    direction: 'credit',
    category: 'Peer Transfers',
    rowIds: [edited.id],
    pin: true,
    scope: 'all',
  });
  assert.equal(plan.varies, false);
  assert.deepEqual(plan.ruleIds, [earlier.id]);
  assert.deepEqual(plan.ruleOps, [
    { kind: 'update', id: 'rule1', set: { category: 'Peer Transfers', mode: 'categorize', alternates: [] } },
  ]);
});

test('a both-ways rule is split, not treated as a conflict', () => {
  const credit = row({ category: 'Peer Transfers', categorySource: 'rule', isClarificationNeeded: false });
  const plan = planVendorAnswer([credit], [rule({ direction: 'any' })], {
    pattern: 'singhj',
    direction: 'credit',
    category: 'Income',
    rowIds: [credit.id],
  });
  assert.equal(plan.varies, false);
  assert.deepEqual(plan.ruleOps, [
    { kind: 'update', id: 'rule1', set: { direction: 'debit' } },
    { kind: 'insert', vendorPattern: 'singhj', direction: 'credit', category: 'Income', mode: 'categorize' },
  ]);
  assert.deepEqual(plan.ruleIds, [credit.id]);
});

test('a both-ways rule that already agrees keeps covering; no new rule', () => {
  const credit = row();
  const plan = planVendorAnswer([credit], [rule({ direction: 'any' })], {
    pattern: 'singhj',
    direction: 'credit',
    category: 'Peer Transfers',
    rowIds: [credit.id],
  });
  assert.deepEqual(plan.ruleOps, []);
  assert.deepEqual(plan.ruleIds, [credit.id]);
});

test('Review answers (not pinned) leave their rows to the rule', () => {
  const a = row();
  const b = row();
  const plan = planVendorAnswer([a, b], [], {
    pattern: 'singhj',
    direction: 'credit',
    category: 'Peer Transfers',
    rowIds: [a.id, b.id],
  });
  assert.deepEqual(plan.youIds, []);
  assert.deepEqual(plan.ruleIds, [a.id, b.id]);
});

test('"it varies" from Review: rule asks, only the asked-about rows change', () => {
  const a = row();
  const later = row({ particulars: 'UPIAB/9/CR/SINGH J/SBIN/x' });
  const plan = planVendorAnswer([a, later], [], {
    pattern: 'singhj',
    direction: 'credit',
    category: 'Peer Transfers',
    rowIds: [a.id],
    mode: 'ask',
  });
  assert.equal(plan.mode, 'ask');
  assert.deepEqual(plan.youIds, [a.id]);
  assert.deepEqual(plan.ruleIds, []);
});
