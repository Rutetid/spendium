import { db } from '@/db';
import { rules, statements, transactions, type Transaction } from '@/db/schema';
import { auth } from '@/lib/auth';
import { categorizeTransactions } from '@/lib/llm-categorize';
import { matchRules } from '@/lib/match-rules';
import { parseStatement } from '@/lib/parse-statement';
import {
  extractAndSanitize,
  IngestionError,
  PAGE1_HEADER_STRIP_FRACTION,
  RAW_TEXT_TTL_DAYS,
} from '@/lib/pdf-extract';
import { eq } from 'drizzle-orm';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

/**
 * The stages a client can show while an upload runs (NDJSON mode). Counts
 * ride along where they're known, so the UI can say "41 matched your rules".
 */
export type UploadStage =
  | { stage: 'reading' }
  | { stage: 'matching'; total: number }
  | { stage: 'categorizing'; total: number; matched: number }
  | { stage: 'saving'; total: number };

class UploadFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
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
      { error: 'File is too large — statements should be under 15 MB.' },
      { status: 413 },
    );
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
  const streaming = (req.headers.get('accept') ?? '').includes('application/x-ndjson');

  if (!streaming) {
    try {
      return Response.json(await ingest(bytes, userId, () => {}));
    } catch (error) {
      const failure = asFailure(error);
      return Response.json({ error: failure.message }, { status: failure.status });
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (line: object) => controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      try {
        const result = await ingest(bytes, userId, send);
        send({ stage: 'done', result });
      } catch (error) {
        const failure = asFailure(error);
        send({ stage: 'error', status: failure.status, error: failure.message });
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
async function ingest(
  bytes: Uint8Array,
  userId: string,
  emit: (stage: UploadStage) => void,
) {
  emit({ stage: 'reading' });
  let extraction;
  try {
    extraction = await extractAndSanitize(bytes);
  } catch (error) {
    if (error instanceof IngestionError) {
      throw new UploadFailure(error.message, 422);
    }
    console.error('[ingest] extraction failed:', error);
    throw new UploadFailure('Something went wrong while reading this PDF.', 500);
  }

  if (process.env.NODE_ENV !== 'production') {
    console.log(
      `[ingest] pages=${extraction.totalPages} chars/page=[${extraction.pageCharCounts.join(', ')}] ` +
        `stripFrac=${PAGE1_HEADER_STRIP_FRACTION} stripped ${extraction.stripped.itemCount} items -> ` +
        `"${extraction.stripped.sample.slice(0, 400)}"`,
    );
  }

  let parsed;
  try {
    parsed = parseStatement(extraction.text);
  } catch (error) {
    console.error('[ingest] parse failed:', error);
    throw new UploadFailure("We couldn't find any transactions in this statement.", 422);
  }

  emit({ stage: 'matching', total: parsed.transactions.length });
  const userRules = await db
    .select()
    .from(rules)
    .where(eq(rules.userId, userId));
  const matched = matchRules(parsed.transactions, userRules);

  emit({
    stage: 'categorizing',
    total: matched.length,
    matched: matched.filter((t) => t.category !== null).length,
  });
  let categorized;
  try {
    categorized = await categorizeTransactions(matched);
  } catch (error) {
    console.error('[ingest] LLM categorization failed:', error);
    throw new UploadFailure('Automatic categorization failed. Please try again.', 502);
  }
  if (categorized.some((t) => t.category === null)) {
    console.error('[ingest] categorization left null categories');
    throw new UploadFailure('Automatic categorization failed. Please try again.', 502);
  }

  emit({ stage: 'saving', total: categorized.length });
  const [row] = await db
    .insert(statements)
    .values({
      id: crypto.randomUUID(),
      userId,
      rawText: extraction.text,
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
      : await db
          .insert(transactions)
          .values(
            categorized.map((t) => ({
              id: crypto.randomUUID(),
              statementId: row.id,
              userId,
              date: t.date,
              particulars: t.particulars,
              amount: t.amount,
              type: t.type,
              category: t.category,
              tags: t.tags,
              isClarificationNeeded: t.isClarificationNeeded,
              userNotes: t.userNotes,
            })),
          )
          .returning();

  return {
    id: row.id,
    uploadedAt: row.uploadedAt,
    rawTextExpiresAt: row.rawTextExpiresAt,
    totalPages: extraction.totalPages,
    text: extraction.text,
    transactions: inserted,
  };
}
