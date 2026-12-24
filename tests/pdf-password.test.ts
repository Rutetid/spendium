import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { extractText, PdfPasswordError } from '../src/lib/pdf-extract';

// tests/fixtures/locked.pdf: made with Ghostscript, user password "pw123".
const locked = () => new Uint8Array(readFileSync(new URL('./fixtures/locked.pdf', import.meta.url)));

async function reasonFor(password?: string) {
  try {
    await extractText(locked(), password);
  } catch (error) {
    assert.ok(error instanceof PdfPasswordError, `expected PdfPasswordError, got ${error}`);
    return error.reason;
  }
  assert.fail('expected extractText to throw');
}

test('extractText: a locked PDF with no password asks for one', async () => {
  assert.equal(await reasonFor(), 'required');
});

test('extractText: a wrong password is told apart from a missing one', async () => {
  assert.equal(await reasonFor('nope'), 'incorrect');
});

test('extractText: the right password opens it', async () => {
  const doc = await extractText(locked(), 'pw123');
  assert.equal(doc.totalPages, 1);
  const text = doc.pages[0].lines.map((l) => l.items.map((i) => i.str).join(' ')).join('\n');
  assert.match(text, /UPI-COFFEE/);
});
