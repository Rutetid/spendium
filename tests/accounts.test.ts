/** Which account an upload goes into. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountLabel, cleanAccountName, resolveAccount, type AccountSummary } from '../src/lib/accounts';

const sbi: AccountSummary = { id: 'sbi', name: 'SBI Savings', bankCode: 'SBIN', last4: '2203' };
const hdfc: AccountSummary = { id: 'hdfc', name: 'HDFC Bank ••4411', bankCode: 'HDFC', last4: '4411' };
const legacy: AccountSummary = { id: 'old', name: 'My account', bankCode: null, last4: null };

const SBI_STMT = { bankCode: 'SBIN', last4: '2203' };
const NEW_STMT = { bankCode: 'UTIB', last4: '9001' };
const NOTHING = { bankCode: null, last4: null };

test('a statement for a known account goes straight in', () => {
  assert.deepEqual(resolveAccount([sbi, hdfc], SBI_STMT, {}), { kind: 'use', accountId: 'sbi', learn: null });
});

test('a new account is not created silently: the user confirms it first', () => {
  const r = resolveAccount([sbi], NEW_STMT, {});
  assert.equal(r.kind, 'unconfirmed');
  if (r.kind === 'unconfirmed') {
    assert.equal(r.detected.bankName, 'Axis Bank');
    assert.equal(r.detected.suggestedName, 'Axis Bank ••9001');
  }
});

test('confirming creates the account with the detected bank and last 4', () => {
  assert.deepEqual(resolveAccount([sbi], NEW_STMT, { newAccountName: '  Axis   Salary ' }), {
    kind: 'create',
    name: 'Axis Salary',
    bankCode: 'UTIB',
    last4: '9001',
  });
});

test('asking for a new account for a statement we already know uses the known one', () => {
  assert.deepEqual(resolveAccount([sbi], SBI_STMT, { newAccountName: 'SBI again' }), {
    kind: 'use',
    accountId: 'sbi',
    learn: null,
  });
});

test('nothing detected and nothing chosen: ask', () => {
  assert.equal(resolveAccount([sbi, hdfc], NOTHING, {}).kind, 'unconfirmed');
  assert.equal(resolveAccount([], NOTHING, {}).kind, 'unconfirmed');
});

test('picking an account that fits: used, and it learns what it was missing', () => {
  assert.deepEqual(resolveAccount([legacy], SBI_STMT, { accountId: 'old' }), {
    kind: 'use',
    accountId: 'old',
    learn: { bankCode: 'SBIN', last4: '2203' },
  });
  assert.deepEqual(resolveAccount([sbi], NOTHING, { accountId: 'sbi' }), { kind: 'use', accountId: 'sbi', learn: null });
});

test('picking an account the statement contradicts: warn, unless forced', () => {
  const r = resolveAccount([sbi, hdfc], SBI_STMT, { accountId: 'hdfc' });
  assert.equal(r.kind, 'mismatch');
  if (r.kind === 'mismatch') {
    assert.equal(r.account.id, 'hdfc');
    assert.equal(r.detected.last4, '2203');
  }
  assert.deepEqual(resolveAccount([sbi, hdfc], SBI_STMT, { accountId: 'hdfc', force: true }), {
    kind: 'use',
    accountId: 'hdfc',
    learn: null,
  });
});

test("someone else's account id is refused", () => {
  assert.deepEqual(resolveAccount([sbi], SBI_STMT, { accountId: 'not-mine' }), { kind: 'not-found' });
});

test('two accounts with the same last 4 at different banks: matched by bank', () => {
  const axis = { id: 'axis', name: 'Axis', bankCode: 'UTIB', last4: '2203' };
  assert.deepEqual(resolveAccount([sbi, axis], SBI_STMT, {}), { kind: 'use', accountId: 'sbi', learn: null });
  // Bank unknown on the statement: ambiguous, so ask.
  assert.equal(resolveAccount([sbi, axis], { bankCode: null, last4: '2203' }, {}).kind, 'unconfirmed');
});

test('names and labels', () => {
  assert.equal(cleanAccountName('   '), null);
  assert.equal(cleanAccountName('x'.repeat(100))?.length, 60);
  assert.equal(accountLabel(sbi), 'SBI Savings ••2203');
  assert.equal(accountLabel(hdfc), 'HDFC Bank ••4411');
  assert.equal(accountLabel(legacy), 'My account');
});

test('inAccounts keeps every row when no account is chosen', async () => {
  const { inAccounts } = await import('../src/lib/accounts');
  const rows = [{ id: 1, accountId: 'a' }, { id: 2, accountId: 'b' }];
  assert.deepEqual(inAccounts(rows, []).map((r) => r.id), [1, 2]);
  assert.deepEqual(inAccounts(rows, ['b']).map((r) => r.id), [2]);
});
