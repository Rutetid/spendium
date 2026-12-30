/** Moves between the user's own accounts. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  findTransferPairs,
  mentionsLast4,
  suggestTransfers,
  transferProblem,
  type AccountRef,
  type TransferRow,
} from '../src/lib/own-transfers';

const ACCOUNTS: AccountRef[] = [
  { id: 'sbi', last4: '2203' },
  { id: 'hdfc', last4: '4411' },
  { id: 'axis', last4: '9001' },
];

let seq = 0;
function row(o: Partial<TransferRow> & Pick<TransferRow, 'accountId' | 'type' | 'amount' | 'date'>): TransferRow {
  seq += 1;
  return {
    id: `r${seq}`,
    category: 'Unknown',
    particulars: 'IMPS/P2A/123456789012/TRANSFER',
    transferId: null,
    settlementId: null,
    ...o,
  };
}

test('same amount out of one account and into another the same day: linked without asking', () => {
  const out = row({ accountId: 'sbi', type: 'debit', amount: 10000, date: '2026-12-04' });
  const inn = row({ accountId: 'hdfc', type: 'credit', amount: 10000, date: '2026-12-04' });
  assert.deepEqual(findTransferPairs([out, inn], ACCOUNTS), [{ debitId: out.id, creditId: inn.id, confident: true }]);
});

test('three days apart: still a pair, but only a suggestion unless the narration backs it up', () => {
  const out = row({ accountId: 'sbi', type: 'debit', amount: 5000, date: '2026-12-04' });
  const inn = row({ accountId: 'hdfc', type: 'credit', amount: 5000, date: '2026-12-07' });
  assert.equal(findTransferPairs([out, inn], ACCOUNTS)[0].confident, false);

  const named = row({ accountId: 'sbi', type: 'debit', amount: 5000, date: '2026-12-04', particulars: 'NEFT/TO XXXX4411/OWN' });
  const inn2 = row({ accountId: 'hdfc', type: 'credit', amount: 5000, date: '2026-12-07' });
  assert.equal(findTransferPairs([named, inn2], ACCOUNTS)[0].confident, true);

  const self = row({ accountId: 'sbi', type: 'debit', amount: 7000, date: '2026-12-04', particulars: 'UPI/DR/SELF/hdfc' });
  const inn3 = row({ accountId: 'hdfc', type: 'credit', amount: 7000, date: '2026-12-06' });
  assert.equal(findTransferPairs([self, inn3], ACCOUNTS)[0].confident, true);
});

test('four days apart, same account, different amount or same direction: no pair', () => {
  const out = row({ accountId: 'sbi', type: 'debit', amount: 5000, date: '2026-12-01' });
  assert.deepEqual(findTransferPairs([out, row({ accountId: 'hdfc', type: 'credit', amount: 5000, date: '2026-12-05' })], ACCOUNTS), []);
  assert.deepEqual(findTransferPairs([out, row({ accountId: 'sbi', type: 'credit', amount: 5000, date: '2026-12-01' })], ACCOUNTS), []);
  assert.deepEqual(findTransferPairs([out, row({ accountId: 'hdfc', type: 'credit', amount: 5000.5, date: '2026-12-01' })], ACCOUNTS), []);
  assert.deepEqual(findTransferPairs([out, row({ accountId: 'hdfc', type: 'debit', amount: 5000, date: '2026-12-01' })], ACCOUNTS), []);
});

test('money to a broker is never offered as a move between your own accounts', () => {
  const groww = row({ accountId: 'sbi', type: 'debit', amount: 5000, date: '2026-12-03', category: 'Investments' });
  const inn = row({ accountId: 'hdfc', type: 'credit', amount: 5000, date: '2026-12-03', category: 'Peer Transfers' });
  assert.deepEqual(findTransferPairs([groww, inn], ACCOUNTS), []);
  assert.deepEqual(suggestTransfers([groww, inn], ACCOUNTS), []);
});

test('the categoriser placed a row somewhere specific: suggest, never overwrite', () => {
  const out = row({ accountId: 'sbi', type: 'debit', amount: 20000, date: '2026-12-04', category: 'Health & Fitness' });
  const inn = row({ accountId: 'hdfc', type: 'credit', amount: 20000, date: '2026-12-04' });
  assert.equal(findTransferPairs([out, inn], ACCOUNTS)[0].confident, false);
  // Peer Transfers and Other are not real opinions about a move to yourself.
  const peer = row({ accountId: 'sbi', type: 'debit', amount: 3000, date: '2026-12-04', category: 'Peer Transfers' });
  const back = row({ accountId: 'hdfc', type: 'credit', amount: 3000, date: '2026-12-04', category: 'Other' });
  assert.equal(findTransferPairs([peer, back], ACCOUNTS)[0].confident, true);
});

test('two possible other sides: no automatic link, both offered', () => {
  const out = row({ accountId: 'sbi', type: 'debit', amount: 2000, date: '2026-12-04' });
  const a = row({ accountId: 'hdfc', type: 'credit', amount: 2000, date: '2026-12-04' });
  const b = row({ accountId: 'axis', type: 'credit', amount: 2000, date: '2026-12-05' });
  assert.deepEqual(findTransferPairs([out, a, b], ACCOUNTS), []);
  assert.deepEqual(suggestTransfers([out, a, b], ACCOUNTS), [{ kind: 'pair', rowId: out.id, candidateIds: [a.id, b.id] }]);
});

test('linked, settled, small, charges and refunds are left alone', () => {
  const pairOf = (o: Partial<TransferRow>, amount = 1000) => [
    row({ accountId: 'sbi', type: 'debit', amount, date: '2026-12-04', ...o }),
    row({ accountId: 'hdfc', type: 'credit', amount, date: '2026-12-04' }),
  ];
  assert.deepEqual(findTransferPairs(pairOf({ transferId: 't' }), ACCOUNTS), []);
  assert.deepEqual(findTransferPairs(pairOf({ settlementId: 's' }), ACCOUNTS), []);
  assert.deepEqual(findTransferPairs(pairOf({}, 50), ACCOUNTS), []);
  assert.deepEqual(findTransferPairs(pairOf({ category: 'Fees & Charges' }), ACCOUNTS), []);
});

test('only pairs touching the new rows, when asked', () => {
  const old1 = row({ accountId: 'sbi', type: 'debit', amount: 1500, date: '2026-11-04' });
  const old2 = row({ accountId: 'hdfc', type: 'credit', amount: 1500, date: '2026-11-04' });
  const new1 = row({ accountId: 'sbi', type: 'debit', amount: 2500, date: '2026-12-04' });
  const new2 = row({ accountId: 'hdfc', type: 'credit', amount: 2500, date: '2026-12-04' });
  const pairs = findTransferPairs([old1, old2, new1, new2], ACCOUNTS, new Set([new2.id]));
  assert.deepEqual(pairs.map((p) => p.debitId), [new1.id]);
});

test('Review: a unique pair is asked once; dismissed rows are not asked again', () => {
  const out = row({ accountId: 'sbi', type: 'debit', amount: 5000, date: '2026-12-04' });
  const inn = row({ accountId: 'hdfc', type: 'credit', amount: 5000, date: '2026-12-07' });
  assert.deepEqual(suggestTransfers([out, inn], ACCOUNTS), [{ kind: 'pair', rowId: out.id, candidateIds: [inn.id] }]);
  assert.deepEqual(suggestTransfers([out, inn], ACCOUNTS, new Set([out.id])), []);
});

test('Review: a row naming another of your accounts, whose statement isn\'t in yet', () => {
  const out = row({ accountId: 'sbi', type: 'debit', amount: 8000, date: '2026-12-04', particulars: 'NEFT/TO A/C XXXXXX9001' });
  assert.deepEqual(suggestTransfers([out], ACCOUNTS), [{ kind: 'one-sided', rowId: out.id, accountId: 'axis' }]);
  // Its own account's digits don't count.
  const own = row({ accountId: 'axis', type: 'debit', amount: 8000, date: '2026-12-04', particulars: 'CHQ 9001' });
  assert.deepEqual(suggestTransfers([own], ACCOUNTS), []);
});

test('last 4 inside a longer number is not a mention', () => {
  assert.equal(mentionsLast4('UPI/624512344411/X', '4411'), false);
  assert.equal(mentionsLast4('TO XXXX4411', '4411'), true);
  assert.equal(mentionsLast4('A/C 4411 OWN', '4411'), true);
});

test('linking by hand: checked the same way', () => {
  const out = row({ accountId: 'sbi', type: 'debit', amount: 100, date: '2026-12-04' });
  assert.equal(transferProblem([out, row({ accountId: 'hdfc', type: 'credit', amount: 100, date: '2026-12-20' })]), null);
  assert.match(transferProblem([out, row({ accountId: 'sbi', type: 'credit', amount: 100, date: '2026-12-04' })])!, /same account/);
  assert.match(transferProblem([out, row({ accountId: 'hdfc', type: 'credit', amount: 99, date: '2026-12-04' })])!, /differ/);
  assert.match(transferProblem([out])!, /not found/);
});
