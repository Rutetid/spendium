import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRuleRequest, parseRuleUpdate, rowsMatchingPattern } from '../src/lib/rule-request';

test('parseRuleRequest: normalises the pattern like the matcher does', () => {
  assert.deepEqual(parseRuleRequest({ vendorPattern: '  Kanishka S. ', category: 'Food & Dining' }), {
    ok: true,
    vendorPattern: 'kanishkas',
    category: 'Food & Dining',
    direction: 'any',
    mode: undefined,
    rowIds: [],
    pin: false,
    scope: 'auto',
  });
});

test('parseRuleRequest: the rows asked about, pinned, change-all scope', () => {
  const parsed = parseRuleRequest({
    vendorPattern: 'Singh J',
    category: 'Peer Transfers',
    direction: 'credit',
    rowIds: ['a', 'a', 'b'],
    pin: true,
    scope: 'all',
  });
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.rowIds, ['a', 'b']);
  assert.equal(parsed.pin, true);
  assert.equal(parsed.scope, 'all');
});

test('parseRuleRequest: direction and ask mode', () => {
  const parsed = parseRuleRequest({ vendorPattern: 'Dad Kumar', category: 'Salary', direction: 'credit', mode: 'ask' });
  assert.equal(parsed.ok && parsed.direction, 'credit');
  assert.equal(parsed.ok && parsed.mode, 'ask');
  assert.equal(parseRuleRequest({ vendorPattern: 'Zomato', category: 'Other', direction: 'up' }).ok, false);
});

test('parseRuleRequest: rejects short patterns, Unknown, unknown keys', () => {
  assert.equal(parseRuleRequest({ vendorPattern: 'A-1', category: 'Other' }).ok, false);
  assert.equal(parseRuleRequest({ vendorPattern: 'Zomato', category: 'Unknown' }).ok, false);
  assert.equal(parseRuleRequest({ vendorPattern: 'Zomato', category: 'Pizza' }).ok, false);
  assert.equal(parseRuleRequest({ vendorPattern: 'Zomato', category: 'Other', extra: 1 }).ok, false);
  assert.equal(parseRuleRequest(null).ok, false);
});

test('rowsMatchingPattern: substring on the normalised bank text', () => {
  const rows = [
    { id: 'a', particulars: 'UPIAR/1/DR/Kanishka/SBIN/ 91@ib' },
    { id: 'b', particulars: 'UPIAR/2/DR/KANISHKA S/HDFC/x' },
    { id: 'c', particulars: 'UPIAR/3/DR/Swiggy/YESB/x' },
  ];
  assert.deepEqual(rowsMatchingPattern(rows, 'kanishka').map((r) => r.id), ['a', 'b']);
});

test('rowsMatchingPattern: a direction keeps only money moving that way', () => {
  const rows = [
    { id: 'a', particulars: 'UPI/RAVI KUMAR/x', type: 'debit' },
    { id: 'b', particulars: 'UPI/RAVI KUMAR/y', type: 'credit' },
  ];
  assert.deepEqual(rowsMatchingPattern(rows, 'ravikumar', 'credit').map((r) => r.id), ['b']);
});

test('parseRuleUpdate: category, direction or mode; nothing else', () => {
  assert.deepEqual(parseRuleUpdate({ category: 'Transport & Fuel' }), { ok: true, category: 'Transport & Fuel' });
  assert.deepEqual(parseRuleUpdate({ mode: 'ask' }), { ok: true, mode: 'ask' });
  assert.equal(parseRuleUpdate({ category: 'Unknown' }).ok, false);
  assert.equal(parseRuleUpdate({ category: 'Transport & Fuel', vendorPattern: 'x' }).ok, false);
  assert.equal(parseRuleUpdate({}).ok, false);
});
