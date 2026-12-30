'use client';

import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight } from 'lucide-react';
import { useState } from 'react';
import { cn } from 'cn';
import { Money } from '@/components/money';
import { buttonVariants } from '@/components/ui/button';
import type { Transaction } from '@/db/schema';
import { linkTransfer, useTransactionEdits } from '@/hooks/use-transaction-edits';
import { accountLabel, type AccountSummary } from '@/lib/accounts';
import { formatDay, formatInr } from '@/lib/format';
import type { TransferSuggestion } from '@/lib/own-transfers';
import { prettyVendor } from '@/lib/vendor';

const BUTTON = cn(buttonVariants({ variant: 'secondary' }), 'pressable border border-border-strong');
const GHOST = cn(buttonVariants({ variant: 'ghost' }), 'pressable text-muted-foreground');

/**
 * "Same money, moved between your accounts?" One payment and its possible
 * other side(s) in another account, or a payment naming another of your
 * accounts whose statement isn't in yet. Yes keeps both out of spending
 * and income.
 */
export function TransferCard({
  suggestion,
  byId,
  accounts,
  onDismiss,
}: {
  suggestion: TransferSuggestion;
  byId: ReadonlyMap<string, Transaction>;
  accounts: ReadonlyMap<string, AccountSummary>;
  onDismiss: (rowIds: string[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const edit = useTransactionEdits();
  const row = byId.get(suggestion.rowId);
  if (!row) return null;
  const where = (r: Transaction) => {
    const account = accounts.get(r.accountId);
    return account ? accountLabel(account) : 'another account';
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    await work();
    setBusy(false);
  };
  const link = (other: Transaction) => {
    const [debit, credit] = row.type === 'debit' ? [row, other] : [other, row];
    return run(() =>
      linkTransfer(debit.id, credit.id, `Linked ${formatInr(row.amount)} from ${where(debit)} to ${where(credit)}`),
    );
  };

  if (suggestion.kind === 'one-sided') {
    const named = accounts.get(suggestion.accountId);
    return (
      <Shell
        title={
          <>
            <span className="font-medium">{formatInr(row.amount)}</span> {row.type === 'debit' ? 'out of' : 'into'}{' '}
            <span className="font-medium">{where(row)}</span> mentions your{' '}
            <span className="font-medium">{named ? accountLabel(named) : 'other account'}</span>
          </>
        }
        note="Its statement isn’t uploaded, so the other side can’t be matched yet. Mark it as a move between your accounts and it won’t count as spending or income."
      >
        <Rows rows={[row]} where={where} />
        <Actions>
          <button
            type="button"
            disabled={busy || edit.isPending}
            onClick={() =>
              edit.mutate({
                body: { ids: [row.id], category: 'Own Transfers' },
                message: `Marked ${formatInr(row.amount)} as a move between your accounts`,
              })
            }
            className={BUTTON}
          >
            Yes, it’s my money moving
          </button>
          <button type="button" disabled={busy} onClick={() => onDismiss([row.id])} className={GHOST}>
            No
          </button>
        </Actions>
      </Shell>
    );
  }

  const candidates = suggestion.candidateIds.map((id) => byId.get(id)).filter((r): r is Transaction => !!r);
  if (candidates.length === 0) return null;

  if (candidates.length === 1) {
    const other = candidates[0];
    const [debit, credit] = row.type === 'debit' ? [row, other] : [other, row];
    return (
      <Shell
        title={
          <>
            <span className="font-medium">{formatInr(row.amount)}</span> out of{' '}
            <span className="font-medium">{where(debit)}</span> and into{' '}
            <span className="font-medium">{where(credit)}</span>: the same money?
          </>
        }
        note="Link them and neither side counts as spending or income."
      >
        <Rows rows={[debit, credit]} where={where} />
        <Actions>
          <button type="button" disabled={busy} onClick={() => link(other)} className={BUTTON}>
            Yes, link them
          </button>
          <button type="button" disabled={busy} onClick={() => onDismiss([row.id, other.id])} className={GHOST}>
            Not a transfer
          </button>
        </Actions>
      </Shell>
    );
  }

  return (
    <Shell
      title={
        <>
          <span className="font-medium">{formatInr(row.amount)}</span> {row.type === 'debit' ? 'out of' : 'into'}{' '}
          <span className="font-medium">{where(row)}</span>: which of these is the other side?
        </>
      }
      note={`${candidates.length} payments in your other accounts match it. Pick one to link, or say none of them.`}
    >
      <Rows rows={[row]} where={where} />
      <ul className="mt-2 flex flex-col gap-1.5">
        {candidates.map((c) => (
          <li key={c.id} className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <Rows rows={[c]} where={where} />
            </div>
            <button type="button" disabled={busy} onClick={() => link(c)} className={cn(BUTTON, 'mt-0 shrink-0')}>
              This one
            </button>
          </li>
        ))}
      </ul>
      <Actions>
        <button type="button" disabled={busy} onClick={() => onDismiss([row.id])} className={GHOST}>
          None of these
        </button>
      </Actions>
    </Shell>
  );
}

function Shell({ title, note, children }: { title: React.ReactNode; note: string; children: React.ReactNode }) {
  return (
    <article className="rounded-lg border border-accent/25 bg-surface px-4 py-4 lg:px-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
          <ArrowLeftRight className="size-3.5" strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px]">{title}</h3>
          <p className="mt-0.5 text-[12px] text-muted-foreground">{note}</p>
          {children}
        </div>
      </div>
    </article>
  );
}

function Rows({ rows, where }: { rows: Transaction[]; where: (r: Transaction) => string }) {
  return (
    <ul className="mt-3 divide-y divide-border rounded-md border border-border bg-background/50">
      {rows.map((r) => (
        <li key={r.id} className="grid grid-cols-[1rem_3.25rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2">
          {r.type === 'credit' ? (
            <ArrowDownLeft className="size-3.5 text-positive" aria-label="Money in" />
          ) : (
            <ArrowUpRight className="size-3.5 text-subtle" aria-label="Money out" />
          )}
          <span className="text-[12px] text-muted-foreground tabular-nums">{formatDay(r.date)}</span>
          <span className="min-w-0 truncate text-[13px]" title={r.particulars}>
            {prettyVendor(r.particulars)}
            <span className="ml-2 text-[12px] text-subtle">{where(r)}</span>
          </span>
          <Money amount={r.amount} type={r.type} className="text-[12px]" />
        </li>
      ))}
    </ul>
  );
}

function Actions({ children }: { children: React.ReactNode }) {
  return <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>;
}
