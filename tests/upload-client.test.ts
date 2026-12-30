import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitNdjson, UploadError, uploadErrorMessage, uploadStatement } from '../src/lib/upload-client';

test('splitNdjson: complete lines become events, a partial line waits', () => {
  const a = splitNdjson('{"stage":"reading"}\n{"stage":"matching","to');
  assert.deepEqual(a.events, [{ stage: 'reading' }]);
  const b = splitNdjson(`${a.rest}tal":74}\n\n`);
  assert.deepEqual(b.events, [{ stage: 'matching', total: 74 }]);
  assert.equal(b.rest, '');
});

test('splitNdjson: a garbled line is skipped, not fatal', () => {
  assert.deepEqual(splitNdjson('nope\n{"stage":"saving","total":3}\n').events, [
    { stage: 'saving', total: 3 },
  ]);
});

test('uploadErrorMessage: 502 says nothing was saved; 422 keeps the server reason', () => {
  assert.match(uploadErrorMessage(502, 'x'), /wasn’t saved/);
  assert.equal(uploadErrorMessage(422, 'This PDF has no text layer.'), 'This PDF has no text layer.');
});

/* ── uploadStatement: password and error codes ─────────────────────────── */

function mockFetch(respond: (body: FormData) => Response) {
  const sent: FormData[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    sent.push(init?.body as FormData);
    return respond(init?.body as FormData);
  }) as typeof fetch;
  return { sent, restore: () => (globalThis.fetch = original) };
}

const pdf = () => new File(['%PDF-1.7'], 'statement.pdf', { type: 'application/pdf' });
const ndjson = (...lines: object[]) =>
  new Response(lines.map((l) => JSON.stringify(l)).join('\n') + '\n', {
    headers: { 'content-type': 'application/x-ndjson' },
  });

test('uploadStatement: sends the password only when one is given', async () => {
  const m = mockFetch(() => ndjson({ stage: 'error', status: 422, error: 'x' }));
  try {
    await uploadStatement(pdf(), () => {}).catch(() => {});
    await uploadStatement(pdf(), () => {}, { password: 'pw123' }).catch(() => {});
    assert.equal(m.sent[0].get('password'), null);
    assert.equal(m.sent[1].get('password'), 'pw123');
  } finally {
    m.restore();
  }
});

test('uploadStatement: a password code on the stream reaches UploadError', async () => {
  const m = mockFetch(() =>
    ndjson({ stage: 'reading' }, { stage: 'error', status: 422, error: 'locked', code: 'password_required' }),
  );
  try {
    await assert.rejects(uploadStatement(pdf(), () => {}), (e) => {
      assert.ok(e instanceof UploadError);
      assert.equal(e.code, 'password_required');
      assert.equal(e.stage, 'reading');
      return true;
    });
  } finally {
    m.restore();
  }
});

test('uploadStatement: a password code on a plain JSON error reaches UploadError', async () => {
  const m = mockFetch(() => Response.json({ error: 'wrong', code: 'password_incorrect' }, { status: 422 }));
  try {
    await assert.rejects(uploadStatement(pdf(), () => {}, { password: 'nope' }), (e) => {
      assert.ok(e instanceof UploadError);
      assert.equal(e.code, 'password_incorrect');
      return true;
    });
  } finally {
    m.restore();
  }
});

test('uploadStatement: sends the account choice, and an account question comes back with its details', async () => {
  const details = {
    detected: { bankCode: 'SBIN', bankName: 'SBI', last4: '2203', suggestedName: 'SBI ••2203' },
    accounts: [{ id: 'a1', name: 'HDFC', bankCode: 'HDFC', last4: '4411' }],
  };
  const m = mockFetch(() =>
    ndjson({ stage: 'reading' }, { stage: 'error', status: 422, error: 'Which account?', code: 'account_unconfirmed', details }),
  );
  try {
    await assert.rejects(
      uploadStatement(pdf(), () => {}, { accountId: 'a1', newAccountName: 'Mine', force: true }),
      (e) => {
        assert.ok(e instanceof UploadError);
        assert.equal(e.code, 'account_unconfirmed');
        assert.deepEqual(e.details, details);
        return true;
      },
    );
    assert.equal(m.sent[0].get('accountId'), 'a1');
    assert.equal(m.sent[0].get('newAccountName'), 'Mine');
    assert.equal(m.sent[0].get('force'), 'true');
  } finally {
    m.restore();
  }
});
