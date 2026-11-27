import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseStatement } from '../src/lib/parse-statement';
import { sanitizeForLlm } from '../src/lib/sanitize-for-llm';

const parsed = parseStatement(
  readFileSync(
    fileURLToPath(new URL('./fixtures/union-bank-75.txt', import.meta.url)),
    'utf8',
  ),
);

const HANDLE_RE = /\S+@\S+/;
const LONG_DIGITS_RE = /\d{9,}/;

test('regression: vendor words after the first slash are kept, only PII is stripped', () => {
  const row = parsed.transactions.find((t) =>
    t.particulars.includes('nationalstock'),
  );
  assert.ok(row);
  // The parser's counterparty for this row is only the first segment...
  assert.equal(row.counterparty, 'National');
  const out = sanitizeForLlm(row);
  // ...but sanitization must NOT truncate there — the identifying vendor
  // word lives after additional slashes.
  assert.ok(out.includes('National'));
  assert.ok(out.includes('nationalstock.'), `lost vendor word in "${out}"`);
  assert.doesNotMatch(out, HANDLE_RE);
  assert.doesNotMatch(out, LONG_DIGITS_RE);
});

test('regression: inline handle in a space-less narration does not wipe the line', () => {
  // A naive \S+@\S+ regex matches the entire narration here and would send
  // "(no description available)" to the LLM, losing the vendor word.
  const row = parsed.transactions.find((t) =>
    t.particulars.includes('/Blinkit/'),
  );
  assert.ok(row);
  assert.ok(row.particulars.includes('@'));
  const out = sanitizeForLlm(row);
  assert.ok(out.includes('Blinkit'), `vendor wiped in "${out}"`);
  assert.ok(out.includes('HDFC'), `bank segment wiped in "${out}"`);
  assert.doesNotMatch(out, HANDLE_RE);
  assert.doesNotMatch(out, LONG_DIGITS_RE);
});

test('counterparty row: full narration kept except handle and digit runs', () => {
  const row = parsed.transactions.find((t) => t.counterparty === 'Jaimata');
  assert.ok(row);
  assert.match(row.particulars, /Q607384895@yb/);
  const out = sanitizeForLlm(row);
  assert.ok(out.includes('Jaimata'));
  assert.ok(out.includes('YESB'));
  assert.doesNotMatch(out, HANDLE_RE, `handle leaked in "${out}"`);
  assert.doesNotMatch(out, LONG_DIGITS_RE, `ref leaked in "${out}"`);
});

test('all 74 real fixture rows: no UPI handle and no 9+ digit run survives sanitization', () => {
  assert.equal(parsed.transactions.length, 74);
  for (const txn of parsed.transactions) {
    const out = sanitizeForLlm(txn);
    assert.ok(
      out.length > 0,
      `row wiped to empty (raw: ${txn.particulars})`,
    );
    assert.doesNotMatch(
      out,
      HANDLE_RE,
      `handle leaked in "${out}" (raw: ${txn.particulars})`,
    );
    assert.doesNotMatch(
      out,
      LONG_DIGITS_RE,
      `phone/reference leaked in "${out}" (raw: ${txn.particulars})`,
    );
  }
});

test('IMPS credit strips the beneficiary phone number, keeps merchant name', () => {
  const row = parsed.transactions.find((t) =>
    t.particulars.startsWith('IMPSAB/625414978253'),
  );
  assert.ok(row);
  assert.equal(row.counterparty, null);
  assert.match(row.particulars, /9876543210/); // raw contains a phone number
  const out = sanitizeForLlm(row);
  assert.ok(!out.includes('9876543210'));
  assert.ok(out.includes('GrowwInvest Tech P'));
});

test('POS Flipkart strips the 12-digit reference, keeps merchant', () => {
  const row = parsed.transactions.find((t) =>
    t.particulars.startsWith('POS:FLIPKARTPAYMEN'),
  );
  assert.ok(row);
  assert.equal(row.counterparty, null);
  const out = sanitizeForLlm(row);
  assert.ok(!out.includes('625026004332'));
  assert.match(out, /FLIPKARTPAYMEN/);
});

test('a handle-only description sanitizes to empty string', () => {
  assert.equal(sanitizeForLlm({ particulars: '9125923638@ib' }), '');
});

test('PII patterns are stripped wherever they occur, not just in the first segment', () => {
  assert.equal(
    sanitizeForLlm({ particulars: 'UPIAR/9125923638/DR/Shop/YESB/ 9876543210' }),
    'UPIAR/ /DR/Shop/YESB/',
  );
});
