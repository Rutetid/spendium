'use client';

import { ArrowDownLeft, ArrowUpRight, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cn } from 'cn';
import { Money } from '@/components/money';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import type { Transaction } from '@/db/schema';
import { settle } from '@/hooks/use-transaction-edits';
import { formatDay, formatInr } from '@/lib/format';
import { prettyVendor } from '@/lib/vendor';
import { useAppStore } from '@/store/use-app-store';

const DAY = 86_400_000;
const NEAR_DAYS = 21;
const SHOWN = 8;
const TOLERANCE = 1;
const round2 = (n: number) => Math.round(n * 100) / 100;
const dayOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/**
 * Settle this row with others from the other direction: the money in that
 * covered it, or the payments it covered. Close dates and close amounts come
 * first; search reaches the rest. Ticking rows shows what will still count.
 */
export function SettleWith({ txn, onDone }: { txn: Transaction; onDone: () => void }) {
  const transactions = useAppStore((s) => s.transactions);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const other = txn.type === 'debit' ? 'credit' : 'debit';

  const open = useMemo(
    () => transactions.filter((r) => r.type === other && !r.settlementId && !r.transferId && r.id !== txn.id),
    [transactions, other, txn.id],
  );

  const options = useMemo(() => {
    const at = dayOf(txn.date);
    const q = query.trim().toLowerCase();
    const qAmount = Number(q.replace(/[,₹\s]/g, ''));
    const matches = q
      ? open.filter(
          (r) =>
            r.particulars.toLowerCase().includes(q) ||
            prettyVendor(r.particulars).toLowerCase().includes(q) ||
            (qAmount > 0 && Math.abs(r.amount - qAmount) < 1),
        )
      : open.filter((r) => Math.abs(dayOf(r.date) - at) <= NEAR_DAYS * DAY);
    // Closest amount first, then closest date: the likely partner on top.
    const score = (r: Transaction) => Math.abs(r.amount - txn.amount) / Math.max(txn.amount, 1) + Math.abs(dayOf(r.date) - at) / (NEAR_DAYS * DAY);
    const list = [...matches].sort((a, b) => score(a) - score(b)).slice(0, SHOWN);
    // Keep ticked rows visible even when the search moves on.
    const extra = open.filter((r) => picked.has(r.id) && !list.includes(r));
    return [...extra, ...list];
  }, [open, query, txn.date, txn.amount, picked]);

  const chosen = open.filter((r) => picked.has(r.id));
  const sum = round2(chosen.reduce((s, r) => s + r.amount, 0));
  const diff = round2(txn.amount - sum);
  const inWord = txn.type === 'debit' ? 'money in' : 'payment';
  const outcome =
    chosen.length === 0
      ? `Tick the ${txn.type === 'debit' ? 'money that came in for this' : 'payments this money paid for'}.`
      : Math.abs(diff) <= TOLERANCE
        ? 'They cancel out: none of it counts as spending or income.'
        : (diff > 0) === (txn.type === 'debit')
          ? `${formatInr(Math.abs(diff))} of the money out still counts as your spending.`
          : `${formatInr(Math.abs(diff))} of the money in still counts as income.`;

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const confirm = async () => {
    if (chosen.length === 0) return;
    setBusy(true);
    await settle({ kind: 'create', ids: [txn.id, ...chosen.map((r) => r.id)] }, `Settled ${chosen.length + 1} transactions`);
    setBusy(false);
    onDone();
  };

  return (
    <div className="rounded-md border border-border bg-background/50 p-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-[12.5px]">
          {txn.type === 'debit' ? 'Which money in paid you back?' : 'What did this money pay for?'}{' '}
          <span className="text-muted-foreground">Settled money counts as neither spending nor income.</span>
        </p>
        <label className="ml-auto flex h-7 min-w-56 flex-1 items-center gap-2 rounded-md border border-border bg-surface px-2 focus-within:border-border-strong sm:max-w-72">
          <Search className="size-3.5 text-subtle" strokeWidth={1.8} aria-hidden />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or amount"
            aria-label={`Search ${inWord}s`}
            className="h-full flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-subtle"
          />
        </label>
      </div>

      {options.length === 0 ? (
        <p className="px-1 py-3 text-center text-[12px] text-muted-foreground">
          {query ? 'Nothing matches.' : `No open ${inWord}s within three weeks. Search to find one.`}
        </p>
      ) : (
        <ul className="mt-2 max-h-52 divide-y divide-border overflow-y-auto rounded-md border border-border bg-surface">
          {options.map((row) => {
            const on = picked.has(row.id);
            return (
              <li key={row.id}>
                <label
                  className={cn(
                    'grid cursor-pointer grid-cols-[1rem_1rem_3.25rem_minmax(0,1fr)_auto] items-center gap-3 px-2.5 py-1.5 transition-colors hover:bg-raised/60',
                    on && 'bg-accent-soft/50',
                  )}
                >
                  <Checkbox checked={on} onCheckedChange={() => toggle(row.id)} aria-label={`Include ${prettyVendor(row.particulars)}, ${formatInr(row.amount)}`} />
                  {row.type === 'credit' ? (
                    <ArrowDownLeft className="size-3.5 text-positive" aria-label="Money in" />
                  ) : (
                    <ArrowUpRight className="size-3.5 text-subtle" aria-label="Money out" />
                  )}
                  <span className="text-[12px] text-muted-foreground tabular-nums">{formatDay(row.date)}</span>
                  <span className="truncate text-[13px]" title={row.particulars}>
                    {prettyVendor(row.particulars)}
                  </span>
                  <Money amount={row.amount} type={row.type} className="text-[12px]" />
                </label>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" className="border border-border-strong" disabled={busy || chosen.length === 0} onClick={confirm}>
          {chosen.length === 0 ? 'Settle' : `Settle ${chosen.length + 1} together`}
        </Button>
        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={onDone}>
          Cancel
        </Button>
        <p className="ml-auto text-[12px] text-muted-foreground tabular-nums">{outcome}</p>
      </div>
    </div>
  );
}
