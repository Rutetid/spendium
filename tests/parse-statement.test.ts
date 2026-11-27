import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { normalizeMatchKey, parseStatement, type ParseResult } from '../src/lib/parse-statement';

const raw = readFileSync(
  fileURLToPath(new URL('./fixtures/union-bank-75.txt', import.meta.url)),
  'utf8',
);
const result: ParseResult = parseStatement(raw);

function dump(): string {
  return JSON.stringify(
    { verified: result.verified, totals: result.totals, diagnostics: result.diagnostics },
    null,
    2,
  );
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.005;
}

const bySi = new Map(result.rows.map((r) => [r.si, r]));

test('parses 75 numbered entries: opening balance skipped + 74 transactions, SI sequence intact', () => {
  assert.equal(result.diagnostics.openingBalanceSkipped?.si, 1);
  assert.equal(result.diagnostics.openingBalanceSkipped?.balance, 28428.27);
  assert.equal(result.transactions.length, 74);
  assert.deepEqual(
    result.rows.map((r) => r.si),
    Array.from({ length: 74 }, (_, i) => i + 2),
  );
  assert.deepEqual(result.diagnostics.wideGaps, [], dump());
});

test('Rule 7: parsed totals match statement totals and balance walk has no divergence', () => {
  assert.equal(result.verified, true, dump());
  assert.ok(near(result.totals.parsedDebits, 52582.76), dump());
  assert.ok(near(result.totals.parsedCredits, 33878.6), dump());
  assert.ok(
    near(
      result.totals.opening + result.totals.parsedCredits - result.totals.parsedDebits,
      result.totals.closing ?? NaN,
    ),
    dump(),
  );
  assert.equal(result.diagnostics.firstDivergence, null, dump());
  assert.deepEqual(result.diagnostics.amountVsBalanceMismatches, [], dump());
  assert.deepEqual(result.diagnostics.markerMismatches, [], dump());
});

test('row 23: inline + trailing fragment reassembled without separator', () => {
  const r = bySi.get(23);
  assert.ok(r);
  assert.equal(r.date, '2026-09-07');
  assert.equal(r.type, 'debit');
  assert.equal(r.amount, 16);
  assert.equal(r.particulars, 'POS:FLIPKARTPAYMEN/GURGAON/625026004332');
});

test('row 39: fully inline narration, credit derived from balance delta alone (no DR/CR marker)', () => {
  const r = bySi.get(39);
  assert.ok(r);
  assert.equal(r.date, '2026-09-16');
  assert.equal(r.type, 'credit');
  assert.equal(r.amount, 49);
  assert.equal(r.particulars, 'UPI 110666618047 DT');
});

test('row 45: wrap-around credit keeps full lines including ARN prefix', () => {
  const r = bySi.get(45);
  assert.ok(r);
  assert.equal(r.date, '2026-09-17');
  assert.equal(r.type, 'credit');
  assert.equal(r.amount, 1);
  assert.equal(r.particulars, 'UPIAB/626099880816/CR/BROKENTU/CITI/setuverify@cit');
});

test('row 73: inline bank charge, debit from balance delta', () => {
  const r = bySi.get(73);
  assert.ok(r);
  assert.equal(r.date, '2026-09-24');
  assert.equal(r.type, 'debit');
  assert.equal(r.amount, 47.5);
  assert.equal(r.particulars, 'Sms Charges For Sept Qtr ,2026');
});

test('single-line gap heuristic assigns boundary lines to the correct neighbor', () => {
  assert.equal(bySi.get(38)?.particulars, 'UPIAR/625865239011/DR/Jaimata/YESB/ q607384895@yb');
  assert.equal(bySi.get(40)?.particulars, 'UPIAR/822676372596/DR/lazypay/UTIB/lazypay.payu@a');
  assert.equal(bySi.get(72)?.particulars, 'UPIAR/626706086632/DR/AKASHKU/IPOS/ 7858091702@ax');
  assert.equal(bySi.get(74)?.particulars, 'UPIAR/626745113178/DR/AdityaK/SBIN/akhilesh.7131@');
  assert.equal(bySi.get(28)?.particulars, 'NEFT:GR0WW INVEST TECH PVTLTD - DSCNBA AXNH262510');
  assert.equal(bySi.get(37)?.particulars, 'REFUND/625026004332/6080437020');
});

test('multi-line wrap and page-break reassembly across artifacts', () => {
  assert.equal(bySi.get(3)?.particulars, 'UPIAR/135634641865/DR/GROWW IN/HDFC/groww.brk@vali');
  assert.equal(
    bySi.get(55)?.particulars,
    'UPIAB/104080220864/CR/NPCIBHI/HDFC/bhimcashback@h',
  );
  assert.equal(bySi.get(5)?.particulars, 'UPIAR/661161078092/DR/Jaimata/YESB/ Q607384895@yb');
});

test('output shape: ISO dates, positive amounts, placeholder category/tags', () => {
  for (const t of result.transactions) {
    assert.match(t.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(t.amount > 0);
    assert.equal(t.category, 'Other');
    assert.deepEqual(t.tags, []);
    assert.equal(t.isClarificationNeeded, false);
    assert.equal(t.userNotes, null);
    assert.ok(t.particulars.length > 0);
  }
});

test('preamble discarded and page artifacts fully stripped', () => {
  assert.deepEqual(result.diagnostics.preambleLines, [
    'STATEMENT OF ACCOUNT FOR THE PERIOD FROM 01-09-2026 TO 26-09-2026',
  ]);
  for (const r of result.rows) {
    assert.doesNotMatch(r.particulars, /SI Date Particulars/);
    assert.doesNotMatch(r.particulars, /^\d+ of \d+$/);
  }
});

test('counterparty: UPI /DR/ and /CR/ name segment (rows 5, 13)', () => {
  assert.equal(bySi.get(5)?.counterparty, 'Jaimata');
  assert.equal(bySi.get(13)?.counterparty, 'HARIOM');
});

test('counterparty: null for NEFT (row 28) and non-UPIAR/UPIAB form (row 39)', () => {
  assert.equal(bySi.get(28)?.counterparty, null);
  assert.equal(bySi.get(39)?.counterparty, null);
});

test('matchKey: lowercase alphanumeric-only, rule patterns normalize identically', () => {
  for (const t of result.transactions) {
    assert.ok(t.matchKey.length > 0);
    assert.match(t.matchKey, /^[a-z0-9]+$/);
    assert.equal(t.matchKey, normalizeMatchKey(t.particulars));
  }
  assert.equal(bySi.get(39)?.matchKey, 'upi110666618047dt');
  assert.equal(normalizeMatchKey('Jai mata'), 'jaimata');
  assert.equal(normalizeMatchKey('Jaimata'), 'jaimata');
  assert.equal(normalizeMatchKey('jai-mata'), 'jaimata');
});
