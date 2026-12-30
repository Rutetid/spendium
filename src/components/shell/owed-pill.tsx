'use client';

import { Hourglass } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { cn } from 'cn';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { Transaction } from '@/db/schema';
import { formatDay, formatInr, formatInrWhole, localIsoDate } from '@/lib/format';
import { outstandingOwed } from '@/lib/settlements';
import { prettyVendor } from '@/lib/vendor';
import { useAppStore } from '@/store/use-app-store';
import { useScopedTransactions } from '@/store/use-dashboard-store';
import { useTableStore } from '@/store/use-table-store';

const DAY = 86_400_000;
/** Past this, a debt is worth a nudge. */
const STALE_DAYS = 14;

const daysSince = (iso: string, today: string) =>
  Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / DAY);

function ago(days: number): string {
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 60) return `${days} days ago`;
  return `${Math.round(days / 30)} months ago`;
}

/** Every payment someone still owes back, oldest first, whatever the date
 * range: an old debt is exactly the one that slips. */
export function useOwedList(): { row: Transaction; left: number }[] {
  const all = useAppStore((s) => s.transactions);
  const scoped = useScopedTransactions();
  return useMemo(() => {
    const outstanding = outstandingOwed(all);
    return scoped
      .filter((row) => outstanding.has(row.id))
      .map((row) => ({ row, left: outstanding.get(row.id)! }))
      .sort((a, b) => a.row.date.localeCompare(b.row.date));
  }, [all, scoped]);
}

/**
 * "₹183 owed to you" beside the page title, on every page, so money people
 * owe isn't forgotten without taking dashboard space. Opens the list; a
 * payment opens in Transactions, where it can be changed or let go.
 */
export function OwedPill({ className }: { className?: string }) {
  const router = useRouter();
  const pinIds = useTableStore((s) => s.pinIds);
  const owed = useOwedList();
  const [open, setOpen] = useState(false);
  if (owed.length === 0) return null;

  const today = localIsoDate(new Date());
  const total = owed.reduce((s, o) => s + o.left, 0);
  const stale = owed.some((o) => daysSince(o.row.date, today) > STALE_DAYS);
  const go = (ids: string[], label: string) => {
    setOpen(false);
    pinIds(ids, label);
    router.push('/dashboard/transactions');
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        title="Unsettled: money people owe you back, kept out of your spending"
        className={cn(
          'pressable h-6 items-center gap-1.5 rounded-full border border-border px-2.5 text-[12px] text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground',
          className,
        )}
      >
        <Hourglass className={cn('size-3', stale && 'text-accent')} strokeWidth={1.8} aria-hidden />
        <span className="tabular-nums">{formatInrWhole(total)}</span> owed to you
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 gap-0 p-1.5">
        <p className="px-2 pt-1 pb-1.5 text-[12px] text-muted-foreground">
          Not counted as your spending until it comes back.
        </p>
        <ul className="max-h-72 overflow-y-auto">
          {owed.map(({ row, left }) => {
            const days = daysSince(row.date, today);
            const who = row.userNotes || prettyVendor(row.particulars);
            return (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => go([row.id], `owed by ${who}`)}
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-raised"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[13px]">
                      {prettyVendor(row.particulars)}
                      {row.userNotes && <span className="text-muted-foreground"> · {row.userNotes}</span>}
                    </span>
                    <span className="block text-[11px] text-muted-foreground tabular-nums">
                      {formatDay(row.date)},{' '}
                      <span className={cn(days > STALE_DAYS && 'text-accent')}>{ago(days)}</span>
                      {left < (row.owedAmount ?? 0) - 0.005 && <> · part paid back</>}
                    </span>
                  </span>
                  <span className="text-[13px] tabular-nums">{formatInr(left)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {owed.length > 1 && (
          <button
            type="button"
            onClick={() => go(owed.map((o) => o.row.id), 'still owed to you')}
            className="mt-1 w-full rounded-md px-2 py-1.5 text-left text-[12px] text-accent hover:bg-raised"
          >
            Show all {owed.length} in Transactions
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
