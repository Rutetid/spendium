import { db } from '@/db';
import { listCustomCategories } from '@/lib/custom-categories-server';
import { rules, statements, transactions, type Transaction } from '@/db/schema';
import { accountLabel, resolveAccount, type AccountChoice, type AccountSummary } from '@/lib/accounts';
import { createAccount, learnAccount, listAccounts } from '@/lib/accounts-server';
import { auth } from '@/lib/auth';
import { balanceGaps, balanceGapText } from '@/lib/continuity';
import { dedupeKeys, existingKeys, freshIndexes } from '@/lib/dedupe';
import { categorizeTransactions, fillDailyExpenses } from '@/lib/llm-categorize';
import { matchRules } from '@/lib/match-rules';
import { findTransferPairs } from '@/lib/own-transfers';
import { linkPairs, transferPool } from '@/lib/transfers-server';
import { parseStatement, StatementLayoutError } from '@/lib/parse-statement';
import { extractText, IngestionError, PdfPasswordError, RAW_TEXT_TTL_DAYS } from '@/lib/pdf-extract';
import {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
  type AccountQuestion,
  type UploadErrorCode,
} from '@/lib/upload-client';
import { and, eq, gte, lte } from 'drizzle-orm';

export const runtime = 'nodejs';
export const maxDuration = 60;


/**
 * The stages a client can show while an upload runs (NDJSON mode). Counts
 * ride along where they're known, so the UI can say "41 matched your rules".
 */
export type UploadStage =
  | { stage: 'reading' }
  | { stage: 'matching'; total: number }
  | { stage: 'categorizing'; total: number; matched: number }
  | { stage: 'saving'; total: number };


/** Longest password accepted; real statement passwords are short. */
const MAX_PASSWORD_LENGTH = 256;

/** Longest file name kept for the source label. */
const MAX_FILE_NAME_LENGTH = 120;

class UploadFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: UploadErrorCode,
    readonly details?: AccountQuestion,
  ) {
    super(message);
  }
}

/** The error body: message, plus code and details when the client can act on them. */
function failureBody(failure: UploadFailure) {
  return {
    error: failure.message,
    ...(failure.code ? { code: failure.code } : {}),
    ...(failure.details ? { details: failure.details } : {}),
  };
}

/** Upload options the user picked, from the form. */
function accountChoiceOf(form: FormData): AccountChoice {
  const str = (key: string) => {
    const v = form.get(key);
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
  };
  return {
    accountId: str('accountId'),
    newAccountName: str('newAccountName'),
    force: str('force') === 'true',
  };
}

interface IngestInput {
  bytes: Uint8Array;
  userId: string;
  emit: (stage: UploadStage) => void;
  password?: string;
  fileName: string | null;
  choice: AccountChoice;
}

/**
 * POST a statement PDF. Default response: one JSON body (unchanged contract).
 * With `Accept: application/x-ndjson` the same pipeline streams one JSON line
 * per stage, then `{ stage: 'done', result }` or `{ stage: 'error', status,
 * error }`. The HTTP status is 200 once streaming starts; errors found before
 * that (auth, bad form, size, not a PDF) still return their status code.
 */
export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return Response.json({ error: 'Not signed in.' }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: 'Expected a file upload.' }, { status: 400 });
  }

  const file = form.get('file');
  if (!(file instanceof File)) {
    return Response.json({ error: 'No file provided.' }, { status: 400 });
  }
  if (file.size === 0) {
    return Response.json({ error: 'That file is empty.' }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return Response.json(
      { error: `File is too large — statements should be under ${MAX_UPLOAD_LABEL}.` },
      { status: 413 },
    );
  }

  // Optional, for an encrypted PDF. Used once in memory; never logged or stored.
  const rawPassword = form.get('password');
  const password = typeof rawPassword === 'string' && rawPassword !== '' ? rawPassword : undefined;
  if (password && password.length > MAX_PASSWORD_LENGTH) {
    return Response.json({ error: 'That password is too long.' }, { status: 400 });
  }

  /**  The upload lives only in memory for the lifetime of this request 
   *  it is never written to disk or any blob storage. */
  const bytes = new Uint8Array(await file.arrayBuffer());
  const head = Buffer.from(
    bytes.buffer,
    bytes.byteOffset,
    Math.min(bytes.byteLength, 1024),
  );
  if (!head.includes('%PDF-')) {
    return Response.json(
      { error: "That doesn't look like a PDF file." },
      { status: 400 },
    );
  }

  const userId = session.user.id;
  // Shown in the transaction's source label. Kept short; never parsed.
  const fileName = file.name ? file.name.slice(0, MAX_FILE_NAME_LENGTH) : null;
  const choice = accountChoiceOf(form);
  const streaming = (req.headers.get('accept') ?? '').includes('application/x-ndjson');

  if (!streaming) {
    try {
      return Response.json(await ingest({ bytes, userId, emit: () => {}, password, fileName, choice }));
    } catch (error) {
      const failure = asFailure(error);
      return Response.json(failureBody(failure), { status: failure.status });
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (line: object) => controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      try {
        const result = await ingest({ bytes, userId, emit: send, password, fileName, choice });
        send({ stage: 'done', result });
      } catch (error) {
        const failure = asFailure(error);
        send({ stage: 'error', status: failure.status, ...failureBody(failure) });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function asFailure(error: unknown): UploadFailure {
  if (error instanceof UploadFailure) return error;
  console.error('[ingest] unexpected failure:', error);
  return new UploadFailure('Something went wrong while processing this statement.', 500);
}

/** `emit` reports each stage. */
async function ingest({ bytes, userId, emit, password, fileName, choice }: IngestInput) {
  emit({ stage: 'reading' });
  let extraction;
  try {
    extraction = await extractText(bytes, password);
  } catch (error) {
    if (error instanceof PdfPasswordError) {
      throw new UploadFailure(
        error.message,
        422,
        error.reason === 'required' ? 'password_required' : 'password_incorrect',
      );
    }
    if (error instanceof IngestionError) {
      throw new UploadFailure(error.message, 422);
    }
    console.error('[ingest] extraction failed:', error);
    throw new UploadFailure('Something went wrong while reading this PDF.', 500);
  }

  // Everything above the table's header row (name, address, account
  // number) is cut inside parseStatement; only `parsed.text`, the table
  // itself with identifiers masked, is kept.
  let parsed;
  try {
    parsed = parseStatement(extraction);
  } catch (error) {
    if (error instanceof StatementLayoutError) {
      console.warn(`[ingest] layout not recognised (pages=${extraction.totalPages})`);
      throw new UploadFailure(
        "We couldn't recognise this statement's layout. Spendium reads statements with a table of date, amount and balance columns.",
        422,
      );
    }
    console.error('[ingest] parse failed:', error);
    throw new UploadFailure("We couldn't find any transactions in this statement.", 422);
  }
  // Layout only (column labels, how rows wrap, counts): never row data.
  const d = parsed.diagnostics;
  console.log(
    `[ingest] pages=${extraction.totalPages} header(p${d.header.page})=[` +
      d.header.columns.map((c) => `${c.label}:${c.role}`).join(' | ') +
      `] wrap=${d.wrapMode}/${d.wrapModeFrom} order=${d.order} opening=${d.openingBalanceFrom} ` +
      `rows=${parsed.rows.length} cutAbove=${d.linesAboveHeader} skipped=${d.skippedLines} ` +
      `unbalanced=${d.unbalancedRows.length} rowIssues=${d.rowIssues.length} verified=${parsed.verified} ` +
      // Whether each was found, never the values.
      `account=bank:${parsed.account.bankCode ? 'yes' : 'no'}/last4:${parsed.account.last4 ? 'yes' : 'no'}`,
  );
  if (parsed.transactions.length === 0) {
    throw new UploadFailure("We couldn't find any transactions in this statement.", 422);
  }

  // Which account, settled before the slow categoriser runs. Nothing is
  // written until saving, so asking the user costs only a re-send.
  const userAccounts = await listAccounts(db, userId);
  const resolution = resolveAccount(userAccounts, parsed.account, choice);
  if (resolution.kind === 'not-found') {
    throw new UploadFailure('That account no longer exists. Pick another one.', 404);
  }
  if (resolution.kind === 'unconfirmed') {
    throw new UploadFailure('Which account is this statement from?', 422, 'account_unconfirmed', {
      detected: resolution.detected,
      accounts: userAccounts,
    });
  }
  if (resolution.kind === 'mismatch') {
    throw new UploadFailure(
      `This statement looks like it's from another account, not ${resolution.account.name}.`,
      422,
      'account_mismatch',
      { detected: resolution.detected, accounts: userAccounts, chosen: resolution.account },
    );
  }

  // Rows this account already has (a statement uploaded twice, or one that
  // overlaps the last) are dropped before the categoriser sees them.
  const keys = dedupeKeys(parsed.transactions);
  const dates = parsed.transactions.map((t) => t.date).sort();
  const periodStart = dates[0];
  const periodEnd = dates[dates.length - 1];
  const knownAccount =
    resolution.kind === 'use' ? userAccounts.find((a) => a.id === resolution.accountId) : undefined;
  const already = knownAccount
    ? existingKeys(
        await db
          .select({
            date: transactions.date,
            amount: transactions.amount,
            type: transactions.type,
            particulars: transactions.particulars,
            statementId: transactions.statementId,
            dedupeKey: transactions.dedupeKey,
          })
          .from(transactions)
          .where(
            and(
              eq(transactions.userId, userId),
              eq(transactions.accountId, knownAccount.id),
              gte(transactions.date, periodStart),
              lte(transactions.date, periodEnd),
            ),
          ),
      )
    : new Set<string>();
  const fresh = freshIndexes(keys, already);
  if (fresh.length === 0 && knownAccount) {
    throw new UploadFailure(
      `Every transaction in this statement is already in ${accountLabel(knownAccount)}.`,
      409,
      'already_imported',
    );
  }
  const incoming = fresh.map((i) => parsed.transactions[i]);
  const incomingKeys = fresh.map((i) => keys[i]);

  emit({ stage: 'matching', total: incoming.length });
  const userRules = await db
    .select()
    .from(rules)
    .where(eq(rules.userId, userId));
  const matched = matchRules(incoming, userRules);

  emit({
    stage: 'categorizing',
    total: matched.length,
    matched: matched.filter((t) => t.category !== null).length,
  });
  let categorized;
  try {
    categorized = await categorizeTransactions(matched, await listCustomCategories(db, userId));
  } catch (error) {
    console.error('[ingest] LLM categorization failed:', error);
    throw new UploadFailure('Automatic categorization failed. Please try again.', 502);
  }
  categorized = fillDailyExpenses(matched, categorized);
  if (categorized.some((t) => t.category === null)) {
    console.error('[ingest] categorization left null categories');
    throw new UploadFailure('Automatic categorization failed. Please try again.', 502);
  }
  // Rows that break the balance walk go to Review whatever their category.
  // matchRules and the categoriser keep row order, so indexes line up.
  categorized = categorized.map((t, i) =>
    incoming[i].isClarificationNeeded ? { ...t, isClarificationNeeded: true } : t,
  );

  emit({ stage: 'saving', total: categorized.length });
  // The statement's own figures describe all of it, skipped rows included.
  const openingBalance = parsed.totals.opening;
  const closingBalance = parsed.totals.closing ?? parsed.rows[parsed.rows.length - 1]?.statedBalance ?? null;
  // One transaction: a failure never leaves a new account or a half-saved statement.
  const { account, row, inserted, relinked, linkedTransfers } = await db.transaction(async (tx) => {
    let account: AccountSummary;
    if (resolution.kind === 'create') {
      account = await createAccount(tx, userId, {
        name: resolution.name,
        bankCode: resolution.bankCode,
        last4: resolution.last4,
      });
    } else {
      const existing = userAccounts.find((a) => a.id === resolution.accountId);
      if (!existing) throw new UploadFailure('That account no longer exists. Pick another one.', 404);
      account = resolution.learn ? await learnAccount(tx, userId, existing, resolution.learn) : existing;
    }
    const accountId = account.id;
    const [row] = await tx
      .insert(statements)
      .values({
        id: crypto.randomUUID(),
        userId,
        accountId,
        fileName,
        periodStart,
        periodEnd,
        openingBalance,
        closingBalance,
        rawText: parsed.text,
        rawTextExpiresAt: new Date(
          Date.now() + RAW_TEXT_TTL_DAYS * 24 * 60 * 60 * 1000,
        ),
      })
      .returning();

    if (!row) {
      throw new UploadFailure('Failed to save the statement.', 500);
    }

    const inserted: Transaction[] =
      categorized.length === 0
        ? []
        : await tx
            .insert(transactions)
            .values(
              categorized.map((t, i) => ({
                id: crypto.randomUUID(),
                statementId: row.id,
                userId,
                accountId,
                sourcePage: incoming[i].page,
                dedupeKey: incomingKeys[i],
                date: t.date,
                particulars: t.particulars,
                amount: t.amount,
                type: t.type,
                category: t.category,
                // A rule decided it before the categoriser saw it.
                categorySource: matched[i].category !== null ? ('rule' as const) : ('auto' as const),
                tags: t.tags,
                isClarificationNeeded: t.isClarificationNeeded,
                userNotes: t.userNotes,
              })),
            )
            .returning();

    // Moves between the user's own accounts that are plainly one transfer
    // are linked now; less certain ones wait in Review.
    const pool = await transferPool(tx, userId, accountId, periodStart, periodEnd);
    const knownAccounts = [...userAccounts.filter((a) => a.id !== account.id), account];
    const pairs = findTransferPairs([...inserted, ...pool], knownAccounts, new Set(inserted.map((t) => t.id))).filter(
      (p) => p.confident,
    );
    const linked = pairs.length > 0 ? await linkPairs(tx, userId, pairs) : [];
    const linkedById = new Map(linked.map((t) => [t.id, t]));
    const ownRows = inserted.map((t) => linkedById.get(t.id) ?? t);
    const ownIds = new Set(inserted.map((t) => t.id));
    return {
      account,
      row,
      inserted: ownRows,
      relinked: linked.filter((t) => !ownIds.has(t.id)),
      linkedTransfers: pairs.length,
    };
  });

  // Does it follow on from the account's other statements?
  const spans = await db
    .select({
      id: statements.id,
      periodStart: statements.periodStart,
      periodEnd: statements.periodEnd,
      openingBalance: statements.openingBalance,
      closingBalance: statements.closingBalance,
    })
    .from(statements)
    .where(and(eq(statements.userId, userId), eq(statements.accountId, account.id)));
  const gaps = balanceGaps(
    { id: row.id, periodStart, periodEnd, openingBalance, closingBalance },
    spans,
  );

  return {
    account,
    id: row.id,
    uploadedAt: row.uploadedAt,
    rawTextExpiresAt: row.rawTextExpiresAt,
    totalPages: extraction.totalPages,
    text: parsed.text,
    transactions: inserted,
    skippedDuplicates: keys.length - fresh.length,
    /** Moves between your own accounts linked during this upload. */
    linkedTransfers,
    /** Rows from earlier uploads that became the other side of one. */
    relinked,
    parseWarnings: {
      unbalancedRows: parsed.diagnostics.unbalancedRows.length,
      unreadRows: parsed.diagnostics.rowIssues.length,
      totalsMatch: parsed.verified,
    },
    continuityWarnings: gaps.map(balanceGapText),
  };
}
