'use client';

import { ArrowDownLeft, ArrowUpRight, Handshake, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cn } from 'cn';
import { Money } from '@/components/money';
import { buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { Transaction } from '@/db/schema';
import { settle } from '@/hooks/use-transaction-edits';
import { formatDay, formatInr } from '@/lib/format';
import { nearbyDebits, type SettlementSuggestion } from '@/lib/settlements';
import { prettyVendor } from '@/lib/vendor';
import { useAppStore } from '@/store/use-app-store';

const TOLERANCE = 1;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * "Did this money cover those payments?" One credit and the debits that
 * add up to it. Settling keeps all of them out of spending and income.
 *
 * The guess is a starting point: untick a payment that doesn't belong, or
 * add one it missed, and the card says what will still count. A repayment
 * of a payment marked as owed is a plain yes / no.
 */
export function SettleCard({
  suggestion,
  byId,
  onDismiss,
}: {
  suggestion: SettlementSuggestion;
  byId: ReadonlyMap<string, Transaction>;
  onDismiss: (creditId: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const credit = byId.get(suggestion.creditId);
  const suggested = suggestion.debitIds.map((id) => byId.get(id)).filter((r): r is Transaction => !!r);
  if (!credit || suggested.length === 0) return null;
  if (suggestion.kind === 'repay') {
    return <RepayCard suggestion={suggestion} credit={credit} debit={suggested[0]!} busy={busy} setBusy={setBusy} onDismiss={onDismiss} />;
  }
  return <CoverCard credit={credit} suggested={suggested} busy={busy} setBusy={setBusy} onDismiss={onDismiss} />;
}

function CoverCard({
  credit,
  suggested,
  busy,
  setBusy,
  onDismiss,
}: {
  credit: Transaction;
  suggested: Transaction[];
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onDismiss: (creditId: string) => void;
}) {
  const transactions = useAppStore((s) => s.transactions);
  const [rows, setRows] = useState<Transaction[]>(suggested);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(suggested.map((r) => r.id)));
  const from = prettyVendor(credit.particulars);

  const chosen = rows.filter((r) => picked.has(r.id));
  const sum = round2(chosen.reduce((s, r) => s + r.amount, 0));
  const diff = round2(credit.amount - sum);
  const edited = chosen.length !== suggested.length || rows.length !== suggested.length;
  const nearby = useMemo(
    () => nearbyDebits(transactions, credit, new Set(rows.map((r) => r.id))) as Transaction[],
    [transactions, credit, rows],
  );

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const add = (row: Transaction) => {
    setRows((prev) => [...prev, row]);
    setPicked((prev) => new Set(prev).add(row.id));
  };

  const confirm = async () => {
    if (chosen.length === 0) return;
    setBusy(true);
    await settle(
      { kind: 'create', ids: [credit.id, ...chosen.map((d) => d.id)] },
      `Settled ${formatInr(credit.amount)} from ${from}`,
    );
    setBusy(false);
  };

  const outcome =
    chosen.length === 0
      ? 'Tick at least one payment it paid for.'
      : Math.abs(diff) <= TOLERANCE
        ? `Settle them and none of it counts as your spending or income.${diff !== 0 ? ` (${formatInr(Math.abs(diff))} apart, rounding.)` : ''}`
        : diff > 0
          ? `Settle them and ${formatInr(diff)} of the money in still counts as income.`
          : `Settle them and ${formatInr(-diff)} of these payments still counts as your spending.`;

  return (
    <article className="rounded-lg border border-accent/25 bg-surface px-4 py-4 lg:px-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
          <Handshake className="size-3.5" strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px]">
            <span className="font-medium">{formatInr(credit.amount)}</span> from{' '}
            <span className="font-medium">{from}</span> {edited ? 'paid for' : 'looks like it paid for'}{' '}
            {chosen.length === 1 ? 'a payment' : `${chosen.length} payments`} you made
          </h3>
          <p className="mt-0.5 text-[12px] text-muted-foreground">{outcome}</p>
          <ul className="mt-3 divide-y divide-border rounded-md border border-border bg-background/50">
            <Line row={credit} />
            {rows.map((row) => (
              <Line key={row.id} row={row} checked={picked.has(row.id)} onToggle={() => toggle(row.id)} />
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || chosen.length === 0}
              onClick={confirm}
              className={cn(buttonVariants({ variant: 'secondary' }), 'pressable border border-border-strong')}
            >
              {edited ? `Settle ${chosen.length === 1 ? 'this one' : `these ${chosen.length}`}` : 'Yes, settle these'}
            </button>
            {nearby.length > 0 && <AddPayment options={nearby} onAdd={add} />}
            <button
              type="button"
              disabled={busy}
              onClick={() => onDismiss(credit.id)}
              className={cn(buttonVariants({ variant: 'ghost' }), 'pressable ml-auto text-muted-foreground')}
            >
              Not related
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function RepayCard({
  suggestion,
  credit,
  debit,
  busy,
  setBusy,
  onDismiss,
}: {
  suggestion: SettlementSuggestion;
  credit: Transaction;
  debit: Transaction;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onDismiss: (creditId: string) => void;
}) {
  const from = prettyVendor(credit.particulars);
  const to = prettyVendor(debit.particulars);
  const confirm = async () => {
    setBusy(true);
    await settle(
      suggestion.settlementId
        ? { kind: 'update', settlementId: suggestion.settlementId, addIds: [credit.id] }
        : { kind: 'create', ids: [credit.id, debit.id] },
      `${from} paid you back for ${to}`,
    );
    setBusy(false);
  };
  return (
    <article className="rounded-lg border border-accent/25 bg-surface px-4 py-4 lg:px-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
          <Handshake className="size-3.5" strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px]">
            Is <span className="font-medium">{formatInr(credit.amount)}</span> from{' '}
            <span className="font-medium">{from}</span> paying you back for{' '}
            <span className="font-medium">{to}</span>?
          </h3>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            You marked {formatInr(debit.owedAmount ?? 0)} of that payment as owed to you. Linking them settles it.
          </p>
          <ul className="mt-3 divide-y divide-border rounded-md border border-border bg-background/50">
            <Line row={credit} />
            <Line row={debit} />
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={confirm}
              className={cn(buttonVariants({ variant: 'secondary' }), 'pressable border border-border-strong')}
            >
              Yes, paid back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onDismiss(credit.id)}
              className={cn(buttonVariants({ variant: 'ghost' }), 'pressable ml-auto text-muted-foreground')}
            >
              Not related
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function Line({ row, checked, onToggle }: { row: Transaction; checked?: boolean; onToggle?: () => void }) {
  const vendor = prettyVendor(row.particulars);
  return (
    <li
      className={cn(
        'grid grid-cols-[1rem_1rem_3.25rem_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 transition-opacity',
        onToggle && !checked && 'opacity-45',
      )}
    >
      {onToggle ? (
        <Checkbox checked={checked} onCheckedChange={onToggle} aria-label={`Include ${vendor}, ${formatInr(row.amount)}`} />
      ) : (
        <span />
      )}
      {row.type === 'credit' ? (
        <ArrowDownLeft className="size-3.5 text-positive" aria-label="Money in" />
      ) : (
        <ArrowUpRight className="size-3.5 text-subtle" aria-label="Money out" />
      )}
      <span className="text-[12px] text-muted-foreground tabular-nums">{formatDay(row.date)}</span>
      <span className="truncate text-[13px]" title={row.particulars}>
        {vendor}
      </span>
      <Money amount={row.amount} type={row.type} className="text-[12px]" />
    </li>
  );
}

/** Payments out from around the credit's date that the guess left out. */
function AddPayment({ options, onAdd }: { options: Transaction[]; onAdd: (row: Transaction) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn(buttonVariants({ variant: 'ghost' }), 'pressable text-muted-foreground')}>
        <Plus className="size-3.5" />
        Add a payment
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-1.5">
        <p className="px-2 pt-1 pb-1.5 text-[12px] text-muted-foreground">Payments out from around that date</p>
        <ul className="max-h-64 overflow-y-auto">
          {options.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                onClick={() => {
                  onAdd(row);
                  setOpen(false);
                }}
                className="grid w-full grid-cols-[3.25rem_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-raised"
              >
                <span className="text-[12px] text-muted-foreground tabular-nums">{formatDay(row.date)}</span>
                <span className="truncate text-[13px]">{prettyVendor(row.particulars)}</span>
                <Money amount={row.amount} type={row.type} className="text-[12px]" />
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
