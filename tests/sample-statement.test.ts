import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { extractText } from '../src/lib/pdf-extract';
import { parseStatement } from '../src/lib/parse-statement';

// public/sample-statement.pdf is what "Try a sample statement" uploads
// (built by scripts/make-sample-statement.ts). It has to read cleanly.
test('sample statement: every row reads and the balances and totals check out', async () => {
  const pdf = new Uint8Array(readFileSync(new URL('../public/sample-statement.pdf', import.meta.url)));
  const parsed = parseStatement(await extractText(pdf));
  assert.equal(parsed.verified, true);
  assert.equal(parsed.transactions.length, 145);
  assert.equal(parsed.diagnostics.unbalancedRows.length, 0);
  assert.equal(parsed.diagnostics.rowIssues.length, 0);
  assert.equal(parsed.transactions[0].date, '2026-09-01');
  assert.equal(parsed.transactions.at(-1)?.date, '2026-10-31');
});
