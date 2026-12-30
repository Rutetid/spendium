import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sourceLabel, transferLine } from '../src/lib/source-label';

const accounts = [
  { id: 'a1', name: 'HDFC Savings', bankCode: 'HDFC', last4: '4411' },
  { id: 'a2', name: 'SBI ••2203', bankCode: 'SBIN', last4: '2203' },
];
const uploads = [
  { id: 's1', uploadedAt: '2026-12-03T10:00:00.000Z', fileName: 'nov.pdf', firstDate: '2026-11-01', lastDate: '2026-11-30' },
];

test('names the account, the statement and the page', () => {
  assert.equal(
    sourceLabel({ accountId: 'a1', statementId: 's1', sourcePage: 2 }, accounts, uploads),
    'HDFC Savings ••4411 · Statement 1 Nov – 30 Nov 2026 (nov.pdf), uploaded 3 Dec · page 2',
  );
});

test('leaves out what it does not know', () => {
  assert.equal(sourceLabel({ accountId: 'a2', statementId: 's9', sourcePage: null }, accounts, undefined), 'SBI ••2203');
  assert.equal(sourceLabel({ accountId: 'gone', statementId: 's1', sourcePage: null }, accounts, []), 'Unknown account');
});

test('a statement across a new year shows both years', () => {
  const across = [{ ...uploads[0], firstDate: '2026-12-15', lastDate: '2027-01-14', fileName: null }];
  assert.equal(
    sourceLabel({ accountId: 'a1', statementId: 's1', sourcePage: null }, accounts, across),
    'HDFC Savings ••4411 · Statement 15 Dec 2026 – 14 Jan 2027, uploaded 3 Dec',
  );
});

test('a transfer names where the money went or came from', () => {
  assert.equal(transferLine({ type: 'debit' }, { accountId: 'a2', date: '2026-12-04' }, accounts), 'Moved to SBI ••2203 on 4 Dec');
  assert.equal(
    transferLine({ type: 'credit' }, { accountId: 'a1', date: '2026-12-03' }, accounts),
    'Moved in from HDFC Savings ••4411 on 3 Dec',
  );
});
