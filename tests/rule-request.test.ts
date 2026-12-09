import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRuleRequest, parseRuleUpdate, rowsMatchingPattern } from '../src/lib/rule-request';

test('parseRuleRequest: normalises the pattern like the matcher does', () => {
  assert.deepEqual(parseRuleRequest({ vendorPattern: '  Kanishka S. ', category: 'Food & Grocery' }), {
    ok: true,
    vendorPattern: 'kanishkas',
    category: 'Food & Grocery',
  });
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

test('parseRuleUpdate: a category, nothing else', () => {
  assert.deepEqual(parseRuleUpdate({ category: 'Transport' }), { ok: true, category: 'Transport' });
  assert.equal(parseRuleUpdate({ category: 'Unknown' }).ok, false);
  assert.equal(parseRuleUpdate({ category: 'Transport', vendorPattern: 'x' }).ok, false);
  assert.equal(parseRuleUpdate({}).ok, false);
});
