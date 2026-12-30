'use client';

import { Handshake, Hourglass } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Transaction } from '@/db/schema';
import { settle, useTransactionEdits } from '@/hooks/use-transaction-edits';
import { formatInr } from '@/lib/format';
import { countedAmounts, outstandingOwed } from '@/lib/settlements';
import { useAppStore } from '@/store/use-app-store';

/** Marks a row that is part of a settlement (kept out of spending and income). */
export function SettledChip({ className }: { className?: string }) {
  return (
    <span
      title="Settled: money that passed through you, kept out of spending and income"
      className={`inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-raised px-2 text-[11px] text-muted-foreground ${className ?? ''}`}
    >
      <Handshake className="size-3" strokeWidth={1.8} aria-hidden />
      Settled
    </span>
  );
}

/** Someone still owes the user back for this payment: not their spending. */
export function UnsettledChip({ amount, className }: { amount: number; className?: string }) {
  return (
    <span
      title="Unsettled: someone owes you this back. It doesn’t count as your spending."
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-raised px-2 text-[11px] text-foreground/80 tabular-nums',
        className,
      )}
    >
      <Hourglass className="size-3" strokeWidth={1.8} aria-hidden />
      Unsettled {formatInr(amount).replace(/\.00$/, '')}
    </span>
  );
}

/** The row's settlement status: Unsettled while money is owed, else Settled. */
export function SettleStatusChip({ row }: { row: Pick<Transaction, 'settlementId'> & { owedLeft: number | null } }) {
  if (row.owedLeft !== null) return <UnsettledChip amount={row.owedLeft} />;
  return row.settlementId ? <SettledChip /> : null;
}

const half = (n: number) => Math.round((n / 2) * 100) / 100;

/**
 * In the expanded row of a payment out: "someone owes me for this". You paid
 * ₹1,000 for two; mark ₹500 (or all of it) as owed and only your share counts
 * as spending. Their repayment, when it arrives, is offered in Review.
 */
export function OwedDetail({ txn }: { txn: Transaction }) {
  const transactions = useAppStore((s) => s.transactions);
  const edit = useTransactionEdits();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const left = useMemo(() => outstandingOwed(transactions).get(txn.id) ?? 0, [transactions, txn.id]);
  if (txn.type !== 'debit') return null;

  const owed = txn.owedAmount ?? 0;
  const save = (amount: number | null) => {
    edit.mutate({
      body: { ids: [txn.id], owedAmount: amount },
      message:
        amount === null
          ? 'Not owed anymore: the whole payment counts as yours'
          : `${formatInr(amount)} owed to you: kept out of your spending`,
    });
    setOpen(false);
    setCustom('');
  };
  const customValue = Number(custom.replace(/[,₹\s]/g, ''));
  const customOk = custom.trim() !== '' && customValue > 0 && customValue <= txn.amount;

  if (owed > 0 && !open) {
    const back = Math.round((owed - left) * 100) / 100;
    return (
      <div className="space-y-1.5">
        <p className="text-[12px] text-muted-foreground">Owed to you</p>
        <p className="text-[13px]">
          {formatInr(owed)} of {formatInr(txn.amount)}.{' '}
          <span className="text-muted-foreground">
            {left <= 0
              ? 'All of it has come back.'
              : back > 0
                ? `${formatInr(back)} back so far, ${formatInr(left)} still to come.`
                : 'Not paid back yet. When it comes in, Review will ask to link it.'}
          </span>
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button variant="outline" size="sm" className="border-border bg-surface" onClick={() => setOpen(true)}>
            Change amount
          </Button>
          {!txn.settlementId && (
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => save(null)}>
              Not owed anymore
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (!open) {
    return (
      <div>
        <Button variant="outline" size="sm" className="border-border bg-surface" onClick={() => setOpen(true)}>
          <Hourglass className="size-3.5" strokeWidth={1.8} />
          Someone owes me for this
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-[12px] text-muted-foreground">
        How much of {formatInr(txn.amount)} will you get back? It stays out of your spending, marked Unsettled until
        it comes in.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" className="border-border bg-surface" onClick={() => save(txn.amount)}>
          All of it
        </Button>
        <Button variant="outline" size="sm" className="border-border bg-surface" onClick={() => save(half(txn.amount))}>
          Half, {formatInr(half(txn.amount))}
        </Button>
        {[3, 4].map((n) => (
          <Button
            key={n}
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            title={`Split between ${n} people, you included: the other ${n - 1} owe you their shares`}
            onClick={() => save(Math.round(((txn.amount * (n - 1)) / n) * 100) / 100)}
          >
            Split {n} ways
          </Button>
        ))}
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (customOk) save(Math.round(customValue * 100) / 100);
          }}
        >
          <Input
            inputMode="decimal"
            placeholder="Other amount"
            aria-label="Amount owed to you"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            className="h-7 w-32 text-[13px]"
          />
          <Button type="submit" size="sm" variant="secondary" disabled={!customOk}>
            Save
          </Button>
        </form>
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      {custom.trim() !== '' && !customOk && (
        <p className="text-[12px] text-negative">Enter an amount up to {formatInr(txn.amount)}.</p>
      )}
    </div>
  );
}

/** In the expanded row: what the settlement holds, and the ways out of it. */
export function SettlementDetail({ txn }: { txn: Transaction }) {
  const transactions = useAppStore((s) => s.transactions);
  const group = useMemo(
    () => (txn.settlementId ? transactions.filter((row) => row.settlementId === txn.settlementId) : []),
    [transactions, txn.settlementId],
  );
  if (!txn.settlementId || group.length === 0) return null;
  const sum = (type: string) => group.filter((r) => r.type === type).reduce((s, r) => s + r.amount, 0);
  const credits = sum('credit');
  const debits = sum('debit');
  const counted = countedAmounts(group);
  const stillOwed = [...outstandingOwed(group).values()].reduce((s, v) => s + v, 0);
  const countedIn = group.filter((r) => r.type === 'credit').reduce((s, r) => s + (counted.get(r.id) ?? r.amount), 0);
  const countedOut = group.filter((r) => r.type === 'debit').reduce((s, r) => s + (counted.get(r.id) ?? r.amount), 0);
  const outcome = [
    countedOut > 0.005 && `${formatInr(countedOut)} still counts as your spending.`,
    countedIn > 0.005 && `${formatInr(countedIn)} of the money in still counts.`,
    stillOwed > 0.005 && `${formatInr(stillOwed)} is still owed to you.`,
  ].filter(Boolean);
  const sameSide = group.filter((r) => r.type === txn.type).length;
  const id = txn.settlementId;

  return (
    <div className="space-y-1.5">
      <p className="text-[12px] text-muted-foreground">Settlement</p>
      <p className="text-[13px]">
        {formatInr(credits)} in, {formatInr(debits)} out across {group.length} payments.{' '}
        <span className="text-muted-foreground">
          {outcome.length === 0 ? 'They cancel out.' : outcome.join(' ')}
        </span>
      </p>
      <div className="flex flex-wrap gap-2 pt-1">
        {group.length > 2 && sameSide > 1 && (
          <Button
            variant="outline"
            size="sm"
            className="border-border bg-surface"
            onClick={() =>
              settle({ kind: 'update', settlementId: id, removeIds: [txn.id] }, 'Taken out of the settlement')
            }
          >
            Take this one out
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onClick={() => settle({ kind: 'dissolve', settlementId: id }, 'Settlement undone')}
        >
          Unsettle all {group.length}
        </Button>
      </div>
    </div>
  );
}
