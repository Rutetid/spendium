import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseStatement } from '../src/lib/parse-statement';
import { sanitizeForLlm } from '../src/lib/sanitize-for-llm';

test('DMRCUPI@mairte -> includes dmrcupi, no @ no long digit runs', () => {
  const out = sanitizeForLlm({ particulars: 'DMRCUPI@mairte' });
  assert.ok(!out.includes('@'));
  assert.ok(out.toLowerCase().includes('dmrcupi'));
  assert.doesNotMatch(out, /\d{9,}/);
});

test('phone-handle and qr-handle cases', () => {
  assert.equal(sanitizeForLlm({ particulars: '9125923638@ib' }), 'phone-handle');
  const out = sanitizeForLlm({ particulars: 'Q607384895@yb' });
  assert.ok(!out.includes('@'));
  assert.ok(out.includes('qr-handle') || out.toLowerCase().includes('q607384895') === false);
});

test('no raw handles or 9+ digit sequences survive in fixture', () => {
  const parsed = parseStatement(
    readFileSync(
      fileURLToPath(new URL('./fixtures/union-bank-75.txt', import.meta.url)),
      'utf8',
    ),
  );
  for (const txn of parsed.transactions) {
    const out = sanitizeForLlm(txn);
    assert.ok(!out.includes('@'), `@ leaked in "${out}"`);
    assert.doesNotMatch(out, /\d{9,}/, `long digits leaked in "${out}"`);
  }
});