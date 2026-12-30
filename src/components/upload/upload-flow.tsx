'use client';

import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ExternalLink,
  FileText,
  Landmark,
  Lock,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from 'cn';
import { Button, buttonVariants } from '@/components/ui/button';
import { accountLabel, cleanAccountName } from '@/lib/accounts';
import { reviewCounts } from '@/lib/dashboard';
import { DURATION_BASE, EASE, EASE_BOUNCE } from '@/lib/motion';
import { buildReviewQueue } from '@/lib/review-queue';
import { notify } from '@/lib/toast';
import {
  UploadError,
  MAX_UPLOAD_LABEL,
  parseWarningText,
  uploadStatement,
  type AccountQuestion,
  type UploadEvent,
  type UploadOptions,
  type UploadResult,
} from '@/lib/upload-client';
import { useAppStore } from '@/store/use-app-store';

/** A made-up statement (scripts/make-sample-statement.ts) for trying the app. */
const SAMPLE_STATEMENT_URL = '/sample-statement.pdf';

type Stage = Exclude<UploadEvent['stage'], 'done' | 'error'>;
type Counts = { total?: number; matched?: number };

/** `options` ride along so a re-send keeps the password and account already given. */
type Phase =
  | { kind: 'idle' }
  | { kind: 'working'; file: File; stage: Stage; counts: Counts; startedAt: number }
  | { kind: 'done'; file: File; result: UploadResult; counts: Counts }
  | { kind: 'error'; file: File; options: UploadOptions; error: UploadError; counts: Counts }
  /** The PDF is encrypted: ask for its password, then send the file again. */
  | { kind: 'locked'; file: File; options: UploadOptions; wrong: boolean }
  /** Which account is this from? Asked once per new account, then re-sent. */
  | { kind: 'account'; file: File; options: UploadOptions; question: AccountQuestion; mismatch: boolean };

const STAGES: { key: Stage; label: string; during: string; detail: (c: Counts) => string | null }[] = [
  {
    key: 'reading',
    label: 'Reading the PDF',
    during: 'reading the PDF',
    detail: () => 'Names, account and phone numbers are removed here, before anything else sees the text',
  },
  {
    key: 'matching',
    label: 'Applying your rules',
    during: 'applying your rules',
    detail: (c) => (c.total !== undefined ? `${c.total} transactions found` : null),
  },
  {
    key: 'categorizing',
    label: 'Categorising the rest',
    during: 'categorising',
    detail: (c) =>
      c.total !== undefined && c.matched !== undefined
        ? c.matched === 0
          ? `None matched a rule yet, so all ${c.total} go to the categoriser`
          : `${c.matched} matched your rules, ${c.total - c.matched} go to the categoriser`
        : null,
  },
  { key: 'saving', label: 'Saving', during: 'saving', detail: () => null },
];

/**
 * Upload a statement: drop zone → real stages streamed from the server →
 * a summary that says what happened and what needs you. The wait is the
 * longest in the app (often 20–60s), so it narrates what is actually
 * happening, never a fake progress bar.
 */
export function UploadFlow({ onFinished }: { onFinished?: () => void }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const queryClient = useQueryClient();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const start = async (file: File, options: UploadOptions = {}) => {
    const counts: Counts = {};
    setPhase({ kind: 'working', file, stage: 'reading', counts, startedAt: Date.now() });
    try {
      const result = await uploadStatement(file, (event) => {
        if ('total' in event) counts.total = event.total;
        if ('matched' in event) counts.matched = event.matched;
        setPhase((p) => (p.kind === 'working' ? { ...p, stage: event.stage, counts: { ...counts } } : p));
      }, options);
      const app = useAppStore.getState();
      app.upsertAccount(result.account);
      // Earlier rows that became the other side of a transfer just linked.
      if (result.relinked?.length) app.applyRows(result.relinked);
      app.addTransactions(result.transactions);
      app.markChanged(result.transactions.map((t) => t.id));
      void queryClient.invalidateQueries({ queryKey: ['uploads'] });
      if (!mounted.current) {
        notify(`${file.name} is in`, {
          description:
            `${result.transactions.length} transactions added to ${accountLabel(result.account)}` +
            (result.skippedDuplicates ? `, ${result.skippedDuplicates} already there.` : '.'),
        });
      }
      setPhase({ kind: 'done', file, result, counts: { ...counts } });
    } catch (error) {
      const err =
        error instanceof UploadError
          ? error
          : new UploadError('The upload didn’t reach the server. Check your connection and try again.', 0, null);
      if (err.code === 'password_required' || err.code === 'password_incorrect') {
        // Asking is the next step, not a failure, so no toast if the dialog closed.
        setPhase({ kind: 'locked', file, options, wrong: err.code === 'password_incorrect' });
        return;
      }
      if ((err.code === 'account_unconfirmed' || err.code === 'account_mismatch') && err.details) {
        // Also a next step, not a failure.
        setPhase({ kind: 'account', file, options, question: err.details, mismatch: err.code === 'account_mismatch' });
        return;
      }
      if (!mounted.current) notify(`${file.name} didn’t upload`, { description: err.message, tone: 'error' });
      setPhase({ kind: 'error', file, options, error: err, counts: { ...counts } });
    }
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={phase.kind}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4, transition: { duration: 0.15 } }}
        transition={{ duration: DURATION_BASE / 1000, ease: EASE }}
      >
        {phase.kind === 'idle' && <DropZone onFile={start} />}
        {phase.kind === 'working' && <Progress phase={phase} />}
        {phase.kind === 'done' && (
          <Summary phase={phase} onAnother={() => setPhase({ kind: 'idle' })} onFinished={onFinished} />
        )}
        {phase.kind === 'locked' && (
          <PasswordPrompt
            phase={phase}
            onUnlock={(password) => start(phase.file, { ...phase.options, password })}
            onAnother={() => setPhase({ kind: 'idle' })}
          />
        )}
        {phase.kind === 'error' && (
          <Failure
            phase={phase}
            onRetry={() => start(phase.file, phase.options)}
            onAnother={() => setPhase({ kind: 'idle' })}
          />
        )}
        {phase.kind === 'account' && (
          <AccountPrompt
            phase={phase}
            // The password stays; any earlier account choice is replaced.
            onChoose={(choice) => start(phase.file, { password: phase.options.password, ...choice })}
            onAnother={() => setPhase({ kind: 'idle' })}
          />
        )}
      </motion.div>
    </AnimatePresence>
  );
}

/* ── Drop zone ─────────────────────────────────────────────────────────── */

function DropZone({ onFile }: { onFile: (file: File, options: UploadOptions) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const accounts = useAppStore((s) => s.accounts);
  /** '' = detect from the statement. */
  const [accountId, setAccountId] = useState('');
  const send = (file: File) => onFile(file, accountId ? { accountId } : {});
  const [dragging, setDragging] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [fetchingSample, setFetchingSample] = useState(false);
  const reduced = useReducedMotion();

  // For people trying Spendium without their own statement: the same upload,
  // with a made-up statement served from /public.
  const loadSample = async () => {
    setFetchingSample(true);
    try {
      const res = await fetch(SAMPLE_STATEMENT_URL);
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      setRefused(null);
      send(new File([blob], 'sample-statement.pdf', { type: 'application/pdf' }));
    } catch {
      setRefused('Couldn’t load the sample statement. Check your connection and try again.');
    } finally {
      setFetchingSample(false);
    }
  };

  const accept = (file: File | undefined) => {
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setRefused(`“${file.name}” isn’t a PDF. Download the statement as PDF from your bank and drop that.`);
      return;
    }
    setRefused(null);
    send(file);
  };

  return (
    <div>
      <motion.button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          accept(e.dataTransfer.files?.[0]);
        }}
        animate={reduced ? undefined : { scale: dragging ? 1.01 : 1 }}
        transition={{ duration: 0.25, ease: EASE }}
        className={cn(
          'group relative flex w-full flex-col items-center rounded-lg border border-dashed px-6 py-10 text-center outline-none transition-colors duration-[var(--duration-quick)] focus-visible:ring-3 focus-visible:ring-ring/50',
          dragging
            ? 'border-accent bg-accent-soft'
            : 'border-border-strong bg-surface hover:border-muted-foreground/60 hover:bg-raised/60',
        )}
      >
        <motion.span
          aria-hidden
          animate={reduced ? undefined : { y: dragging ? -4 : 0 }}
          transition={{ duration: 0.25, ease: EASE }}
          className={cn(
            'mb-4 grid size-11 place-items-center rounded-full border transition-colors duration-[var(--duration-quick)]',
            dragging ? 'border-accent/50 text-accent' : 'border-border-strong text-muted-foreground group-hover:text-foreground',
          )}
        >
          <FileText className="size-5" strokeWidth={1.5} />
        </motion.span>
        <span className="text-[15px] font-medium">
          {dragging ? 'Drop to upload' : 'Drop your bank statement here'}
        </span>
        <span className="mt-1 text-[13px] text-muted-foreground">
          or <span className="text-foreground underline decoration-border-strong underline-offset-4">choose a PDF</span>, up to {MAX_UPLOAD_LABEL}
        </span>
        <span className="mt-5 max-w-sm text-[12px] text-subtle">
          Read in memory and never stored. Personal details are removed before the text reaches the categoriser.
        </span>
      </motion.button>
      {accounts.length > 0 && (
        <div className="mt-3 flex items-center gap-2 text-[12px] text-muted-foreground">
          <label htmlFor="upload-account">Account</label>
          <select
            id="upload-account"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="h-7 rounded-md border border-border bg-surface px-2 text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40"
          >
            <option value="">Detect from the statement</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {accountLabel(a)}
              </option>
            ))}
          </select>
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          accept(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <div className="mt-4 flex items-center gap-3 text-[11px] uppercase tracking-[0.08em] text-subtle">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
      <div className="mt-4 flex items-start gap-3 rounded-lg border border-border bg-raised/50 p-4">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"
        >
          <Sparkles className="size-4" strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-medium">Try it with a sample statement</p>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            Two months of made-up transactions from a fictional bank. No statement of your own needed.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={loadSample} disabled={fetchingSample}>
              {fetchingSample ? 'Loading…' : 'Use the sample'}
              {!fetchingSample && <ArrowRight className="size-3.5" />}
            </Button>
            <a
              href={SAMPLE_STATEMENT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            >
              Preview it
              <ExternalLink className="size-3" />
            </a>
          </div>
        </div>
      </div>
      {refused && (
        <p role="alert" className="mt-3 text-[13px] text-muted-foreground">
          {refused}
        </p>
      )}
    </div>
  );
}

/* ── Progress ──────────────────────────────────────────────────────────── */

function Progress({ phase }: { phase: Extract<Phase, { kind: 'working' }> }) {
  const seconds = useElapsed(phase.startedAt);
  const current = STAGES.findIndex((s) => s.key === phase.stage);
  return (
    <div role="status" aria-live="polite">
      <FileLine file={phase.file} trailing={seconds >= 5 ? `${seconds}s` : null} />
      <ol className="mt-5 flex flex-col">
        {STAGES.map((stage, i) => {
          const state = i < current ? 'done' : i === current ? 'active' : 'pending';
          const detail = state === 'pending' ? null : stage.detail(phase.counts);
          return (
            <li key={stage.key} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 pb-4 last:pb-0">
              <StageMark state={state} />
              <div className="min-w-0">
                <p
                  className={cn(
                    'text-[14px] leading-5',
                    state === 'pending' && 'text-subtle',
                    state === 'done' && 'text-muted-foreground',
                  )}
                >
                  {state === 'active' ? <span className="t-shimmer">{stage.label}</span> : stage.label}
                </p>
                {detail && <p className="mt-0.5 text-[12px] text-subtle tabular-nums">{detail}</p>}
                {state === 'active' && stage.key === 'categorizing' && seconds >= 15 && (
                  <p className="mt-0.5 text-[12px] text-subtle">
                    This is the slow part. Large statements can take up to a minute.
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function StageMark({ state }: { state: 'done' | 'active' | 'pending' }) {
  return (
    <span aria-hidden className="relative mt-0.5 grid size-4 place-items-center">
      {state === 'done' && (
        <motion.span
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.25, ease: EASE_BOUNCE }}
          className="grid size-4 place-items-center rounded-full bg-series/20 text-series"
        >
          <Check className="size-2.5" strokeWidth={3} />
        </motion.span>
      )}
      {state === 'active' && (
        <span className="size-4 animate-spin rounded-full border-[1.5px] border-border-strong border-t-foreground [animation-duration:0.9s] motion-reduce:animate-none" />
      )}
      {state === 'pending' && <span className="size-1.5 rounded-full bg-border-strong" />}
    </span>
  );
}

function useElapsed(startedAt: number) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 500);
    return () => clearInterval(timer);
  }, [startedAt]);
  return seconds;
}

/* ── Done ──────────────────────────────────────────────────────────────── */

function Summary({
  phase,
  onAnother,
  onFinished,
}: {
  phase: Extract<Phase, { kind: 'done' }>;
  onAnother: () => void;
  onFinished?: () => void;
}) {
  const router = useRouter();
  const rules = useAppStore((s) => s.rules);
  const rows = phase.result.transactions;
  const review = useMemo(() => reviewCounts(rows, rules), [rows, rules]);
  const queue = useMemo(() => buildReviewQueue(rows, rules), [rows, rules]);
  const [showText, setShowText] = useState(false);
  const warning = parseWarningText(phase.result.parseWarnings);
  const skipped = phase.result.skippedDuplicates ?? 0;
  const linked = phase.result.linkedTransfers ?? 0;
  const gaps = phase.result.continuityWarnings ?? [];
  const matched = phase.counts.matched ?? 0;
  const go = (href: string) => {
    onFinished?.();
    router.push(href);
  };

  return (
    <div>
      <FileLine file={phase.file} done />
      <p className="figure mt-5 text-[34px] leading-none">{rows.length}</p>
      <p className="mt-1.5 text-[14px]">
        transactions added to <span className="font-medium">{accountLabel(phase.result.account)}</span>
      </p>
      <p className="mt-1 text-[13px] text-muted-foreground tabular-nums">
        {matched > 0 && <>{matched} sorted by your rules, </>}
        {rows.length - matched} by the categoriser
        {review.needsReview > 0 && <>, {review.needsReview} it couldn’t place</>}
      </p>
      {linked > 0 && (
        <p className="mt-1 text-[13px] text-muted-foreground tabular-nums">
          {linked} {linked === 1 ? 'move' : 'moves'} between your accounts linked, so {linked === 1 ? 'it doesn’t' : 'they don’t'} count as spending
        </p>
      )}
      {skipped > 0 && (
        <p className="mt-1 text-[13px] text-muted-foreground tabular-nums">
          {skipped} {skipped === 1 ? 'was' : 'were'} already in this account and {skipped === 1 ? 'was' : 'were'} skipped
        </p>
      )}
      {warning && (
        <p role="status" className="mt-2 max-w-md text-[13px] text-accent">
          {warning}
        </p>
      )}
      {gaps.map((gap) => (
        <p key={gap} role="status" className="mt-2 max-w-md text-[13px] text-accent">
          {gap}
        </p>
      ))}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        {queue.vendors.length > 0 ? (
          <Button onClick={() => go('/dashboard/review')}>
            Answer {queue.vendors.length} {queue.vendors.length === 1 ? 'question' : 'questions'}
            <ArrowRight className="size-3.5" />
          </Button>
        ) : (
          <Button onClick={() => go('/dashboard')}>
            See the overview
            <ArrowRight className="size-3.5" />
          </Button>
        )}
        <Button variant="ghost" onClick={onAnother}>
          Upload another
        </Button>
      </div>
      {queue.vendors.length > 0 && (
        <p className="mt-2.5 text-[12px] text-subtle">
          One answer per vendor. Each becomes a rule, so the next statement sorts itself.
        </p>
      )}

      <div className="mt-6 border-t border-border pt-3">
        <button
          type="button"
          onClick={() => setShowText((v) => !v)}
          aria-expanded={showText}
          className="flex items-center gap-1.5 text-[12px] text-muted-foreground hover:text-foreground"
        >
          <ChevronDown
            className={cn('size-3.5 transition-transform duration-[var(--duration-quick)]', showText && 'rotate-180')}
          />
          What Spendium read ({phase.result.totalPages} page{phase.result.totalPages === 1 ? '' : 's'}, personal
          details removed)
        </button>
        {showText && (
          <pre className="mt-2 max-h-56 overflow-auto rounded-md bg-background px-3 py-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
            {phase.result.text}
          </pre>
        )}
      </div>
    </div>
  );
}

/* ── Locked ────────────────────────────────────────────────────────────── */

function PasswordPrompt({
  phase,
  onUnlock,
  onAnother,
}: {
  phase: Extract<Phase, { kind: 'locked' }>;
  onUnlock: (password: string) => void;
  onAnother: () => void;
}) {
  const [password, setPassword] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!password) return;
        const value = password;
        setPassword('');
        onUnlock(value);
      }}
    >
      <FileLine file={phase.file} locked />
      <p className="mt-5 text-[15px] font-medium">This statement is password-protected</p>
      <p className="mt-1 max-w-md text-[13px] text-muted-foreground">
        Banks usually send the password format in the email with the statement. It’s used once to open
        the file and never stored.
      </p>
      <label htmlFor="statement-password" className="sr-only">
        PDF password
      </label>
      <input
        id="statement-password"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="off"
        autoFocus
        placeholder="PDF password"
        aria-invalid={phase.wrong || undefined}
        aria-describedby={phase.wrong ? 'statement-password-error' : undefined}
        className={cn(
          'mt-4 h-9 w-full max-w-xs rounded-md border bg-background px-3 text-[14px] outline-none transition-colors duration-[var(--duration-quick)] placeholder:text-subtle focus-visible:ring-3 focus-visible:ring-ring/50',
          phase.wrong ? 'border-negative/60' : 'border-border-strong',
        )}
      />
      {phase.wrong && (
        <p id="statement-password-error" role="alert" className="mt-2 text-[13px] text-negative">
          That password didn’t open it. Check it and try again.
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button type="submit" disabled={!password}>
          Unlock
        </Button>
        <Button type="button" variant="ghost" onClick={onAnother}>
          Choose another file
        </Button>
      </div>
    </form>
  );
}

/* ── Which account ─────────────────────────────────────────────────────── */

const NEW = 'new';

/** "SBI ••2203", "SBI", "••2203", or null when the statement said nothing. */
function detectedLabel(d: AccountQuestion['detected']): string | null {
  if (d.bankName && d.last4) return `${d.bankName} ••${d.last4}`;
  return d.bankName ?? (d.last4 ? `••${d.last4}` : null);
}

function AccountPrompt({
  phase,
  onChoose,
  onAnother,
}: {
  phase: Extract<Phase, { kind: 'account' }>;
  onChoose: (choice: Pick<UploadOptions, 'accountId' | 'newAccountName' | 'force'>) => void;
  onAnother: () => void;
}) {
  const { detected, accounts, chosen } = phase.question;
  const seen = detectedLabel(detected);
  const others = accounts.filter((a) => a.id !== chosen?.id);
  // A statement that names its account is most likely a new one; one that
  // says nothing could be any of them, so nothing is pre-picked.
  const [pick, setPick] = useState<string | null>(detected.last4 || others.length === 0 ? NEW : null);
  const [name, setName] = useState(detected.suggestedName);
  const newName = cleanAccountName(name);
  const ready = pick === NEW ? newName !== null : pick !== null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        onChoose(pick === NEW ? { newAccountName: newName! } : { accountId: pick! });
      }}
    >
      <FileLine file={phase.file} />
      {phase.mismatch && chosen ? (
        <>
          <p className="mt-5 text-[15px] font-medium">This doesn’t look like {accountLabel(chosen)}</p>
          <p className="mt-1 max-w-md text-[13px] text-muted-foreground">
            The statement says {seen ?? 'another account'}. Pick where it belongs, or keep your choice.
          </p>
        </>
      ) : (
        <>
          <p className="mt-5 text-[15px] font-medium">Which account is this from?</p>
          <p className="mt-1 max-w-md text-[13px] text-muted-foreground">
            {seen
              ? `It looks like ${seen}, which Spendium hasn’t seen before.`
              : 'Spendium couldn’t tell from the statement.'}{' '}
            Asked once: later statements from the same account go straight in.
          </p>
        </>
      )}

      <fieldset className="mt-4 flex max-w-md flex-col gap-1.5">
        <legend className="sr-only">Account</legend>
        <AccountOption checked={pick === NEW} onSelect={() => setPick(NEW)} label="A new account">
          {pick === NEW && (
            <>
              <label htmlFor="new-account-name" className="sr-only">
                Account name
              </label>
              <input
                id="new-account-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                autoFocus
                placeholder="e.g. SBI Savings"
                className="mt-2 h-8 w-full rounded-md border border-border-strong bg-background px-2.5 text-[13px] outline-none transition-colors duration-[var(--duration-quick)] placeholder:text-subtle focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </>
          )}
        </AccountOption>
        {others.map((a) => (
          <AccountOption key={a.id} checked={pick === a.id} onSelect={() => setPick(a.id)} label={accountLabel(a)} />
        ))}
      </fieldset>

      <div className="mt-5 flex flex-wrap gap-2">
        <Button type="submit" disabled={!ready}>
          Upload here
          <ArrowRight className="size-3.5" />
        </Button>
        {phase.mismatch && chosen && (
          <Button type="button" variant="ghost" onClick={() => onChoose({ accountId: chosen.id, force: true })}>
            Use {accountLabel(chosen)} anyway
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onAnother}>
          Choose another file
        </Button>
      </div>
    </form>
  );
}

function AccountOption({
  checked,
  onSelect,
  label,
  children,
}: {
  checked: boolean;
  onSelect: () => void;
  label: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-md border px-3 py-2.5 transition-colors duration-[var(--duration-quick)]',
        checked ? 'border-accent/60 bg-accent-soft/40' : 'border-border hover:border-border-strong',
      )}
    >
      <label className="flex cursor-pointer items-center gap-2.5 text-[13px]">
        <input type="radio" name="upload-account" checked={checked} onChange={onSelect} className="accent-[var(--accent)]" />
        <Landmark aria-hidden className="size-3.5 text-muted-foreground" strokeWidth={1.8} />
        {label}
      </label>
      {children}
    </div>
  );
}

/* ── Error ─────────────────────────────────────────────────────────────── */

function Failure({
  phase,
  onRetry,
  onAnother,
}: {
  phase: Extract<Phase, { kind: 'error' }>;
  onRetry: () => void;
  onAnother: () => void;
}) {
  const { error } = phase;
  const stage = STAGES.find((s) => s.key === error.stage);
  const already = error.code === 'already_imported';
  // A bad PDF (422/400/413) won't improve on retry; a busy model or a
  // dropped connection might.
  const retryable = error.status === 0 || error.status >= 500;
  return (
    <div role="alert">
      <FileLine file={phase.file} failed />
      <p className="mt-5 text-[15px] font-medium">
        {already ? 'Already imported' : stage ? `Stopped while ${stage.during}` : 'Couldn’t upload this file'}
      </p>
      <p className="mt-1 max-w-md text-[13px] text-muted-foreground">{error.message}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        {retryable && (
          <Button onClick={onRetry}>
            <RotateCcw className="size-3.5" />
            Try again
          </Button>
        )}
        <Button variant={retryable ? 'ghost' : 'default'} onClick={onAnother}>
          Choose another file
        </Button>
      </div>
    </div>
  );
}

function FileLine({
  file,
  trailing,
  done,
  failed,
  locked,
}: {
  file: File;
  trailing?: string | null;
  done?: boolean;
  failed?: boolean;
  locked?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 rounded-md border border-border bg-background/60 px-3 py-2.5">
      <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
      <span className="min-w-0 flex-1 truncate text-[13px]">{file.name}</span>
      <span className="shrink-0 text-[12px] text-subtle tabular-nums">
        {trailing ?? fileSize(file.size)}
      </span>
      {done && <Check aria-label="Uploaded" className="size-3.5 shrink-0 text-series" strokeWidth={2.4} />}
      {failed && <X aria-label="Failed" className="size-3.5 shrink-0 text-negative" strokeWidth={2.4} />}
      {locked && <Lock aria-label="Locked" className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={2} />}
    </div>
  );
}

function fileSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
