'use client';

import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  type Bucket,
  bucketOf,
  comparisonWindows,
  computeKpis,
  dateFilteredRows,
  percentChange,
} from '@/lib/dashboard';
import { formatInr, formatNumber } from '@/lib/format';
import { DURATION_BASE, EASE } from '@/lib/motion';
import { useAppStore } from '@/store/use-app-store';
import {
  effectiveDateRange,
  useCountedRows,
  useDashboardStore,
  useDateFilteredRows,
  useSettledSpend,
} from '@/store/use-dashboard-store';
import { useOwedList } from '@/components/shell/owed-pill';
import { useTableStore } from '@/store/use-table-store';

/**
 * The four numbers: Income, Spent, Invested (net), Left over. One surface
 * split by hairlines, not four floating cards: they're one sentence
 * ("this came in, this went out, this is what's left"), so they share a page.
 * Every number comes from `computeKpis`; this file only formats.
 */
export function KpiRow() {
  const rows = useDateFilteredRows();
  const transactions = useAppStore((s) => s.transactions);
  const counted = useCountedRows();
  const dateMode = useDashboardStore((s) => s.dateMode);
  const customRange = useDashboardStore((s) => s.customRange);
  const monthFilter = useDashboardStore((s) => s.monthFilter);

  const k = useMemo(() => computeKpis(rows), [rows]);
  const settled = useSettledSpend();

  // "vs previous" only when a range is picked and the data covers the
  // whole window before it.
  const prevSpent = useMemo(() => {
    const range = effectiveDateRange({ dateMode, customRange }, monthFilter);
    const prev = range ? comparisonWindows(transactions, range)?.baselineWindow : null;
    return prev ? computeKpis(dateFilteredRows(counted, prev)).spent : null;
  }, [transactions, counted, dateMode, customRange, monthFilter]);
  const spentChange = prevSpent === null ? null : percentChange(k.spent, prevSpent);

  // Clicking a figure opens the rows behind it in Transactions.
  const router = useRouter();
  const pinIds = useTableStore((s) => s.pinIds);
  const openBuckets = (buckets: Bucket[], label: string) => () => {
    pinIds(rows.filter((row) => buckets.includes(bucketOf(row))).map((row) => row.id), label);
    router.push('/dashboard/transactions');
  };

  return (
    <section aria-label="Totals for this period" className="mb-6">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border lg:grid-cols-4">
        <Kpi
          label="Income"
          value={k.income}
          onOpen={k.incomeCount > 0 ? openBuckets(['income'], 'counted as income') : undefined}
        >
          {k.incomeCount > 0
            ? plural(k.incomeCount, 'credit')
            : 'None marked yet'}
        </Kpi>
        <Kpi
          label="Spent"
          value={k.spent}
          onOpen={
            k.spentCount + k.refundCount > 0
              ? openBuckets(['spent', 'refund'], 'behind Spent, refunds included')
              : undefined
          }
        >
          {spentChange !== null ? (
            <Change pct={spentChange} />
          ) : k.refunds > 0 ? (
            <>after {compact(k.refunds)} refunded</>
          ) : (
            plural(k.spentCount, 'payment')
          )}
        </Kpi>
        <Kpi
          label="Invested (net)"
          value={k.invested}
          onOpen={
            k.investedCount > 0 ? openBuckets(['invested'], 'into or out of investments') : undefined
          }
        >
          {k.investedCount > 0 ? (
            <>
              {compact(k.investedOut)} in · {compact(k.investedIn)} out
            </>
          ) : (
            'No investment activity'
          )}
        </Kpi>
        <Kpi label="Left over" value={k.leftOver}>
          {k.leftOver < 0
            ? 'More out than in'
            : k.income > 0
              ? `${formatNumber((k.leftOver / k.income) * 100, 0)}% of income`
              : 'Income − spent − invested'}
        </Kpi>
      </div>
      <KeptAside
        neutralOut={k.neutralOut}
        neutralIn={k.neutralIn}
        neutralCount={k.neutralCount}
        settled={settled}
        unclassifiedIn={k.unclassifiedIn}
        unclassifiedCount={k.unclassifiedCount}
        rows={rows}
      />
    </section>
  );
}

function Kpi({
  label,
  value,
  onOpen,
  children,
}: {
  label: string;
  value: number;
  /** When set, the card is a button that opens its rows. */
  onOpen?: () => void;
  children: ReactNode;
}) {
  const { ref, whole, paise } = useLiveNumber(value);
  const body = (
    <>
      <p className="flex items-center gap-1 text-[13px] text-muted-foreground">
        {label}
        {onOpen && (
          <ArrowRight
            aria-hidden
            className="size-3 -translate-x-0.5 opacity-0 transition-[opacity,transform] duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
          />
        )}
      </p>
      <p
        ref={ref}
        className="figure mt-1.5 text-[26px] leading-none lg:text-[32px]"
        aria-label={formatInr(value)}
      >
        <motion.span>{whole}</motion.span>
        <motion.span className="text-[0.55em] text-subtle">{paise}</motion.span>
      </p>
      <p className="mt-2.5 truncate text-[12px] text-muted-foreground tabular-nums">
        {children}
      </p>
    </>
  );
  const box = 'bg-surface px-4 py-4 lg:px-5 lg:py-5';
  if (!onOpen) return <div className={box}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`See the ${label.toLowerCase()} transactions`}
      className={`${box} group block w-full text-left outline-none transition-colors duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] hover:bg-raised focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
    >
      {body}
    </button>
  );
}

/** Spend going down is good news (green); up stays neutral, because spending
 * is never red here. Red is kept for a budget cap being crossed. */
function Change({ pct }: { pct: number }) {
  const down = pct < 0;
  return (
    <span className={down ? 'text-positive' : undefined}>
      {down ? '↓' : '↑'} {formatNumber(Math.abs(pct), 0)}% vs previous period
    </span>
  );
}

/**
 * Neutral transfers and unclassified inflows sit under the row as a footnote,
 * never inside the main numbers. Unclassified money is the one thing here that
 * needs the user, so it's the one brass link.
 */
/** Money moved between the user's own accounts, in the fewest words. */
function ownLine(own: { out: number; in: number }): string {
  if (own.out > 0 && Math.abs(own.out - own.in) < 0.01) return `${compact(own.out)} moved between your accounts`;
  const parts = [own.out > 0 && `${compact(own.out)} out to`, own.in > 0 && `${compact(own.in)} in from`].filter(Boolean);
  return `${parts.join(' and ')} your other accounts`;
}

function KeptAside({
  neutralOut,
  neutralIn,
  neutralCount,
  settled,
  unclassifiedIn,
  unclassifiedCount,
  rows,
}: {
  neutralOut: number;
  neutralIn: number;
  neutralCount: number;
  settled: number;
  unclassifiedIn: number;
  unclassifiedCount: number;
  rows: ReturnType<typeof useDateFilteredRows>;
}) {
  const router = useRouter();
  const pinIds = useTableStore((s) => s.pinIds);
  const owed = useOwedList();
  const owedTotal = owed.reduce((sum, o) => sum + o.left, 0);
  if (owed.length === 0 && neutralCount === 0 && unclassifiedCount === 0 && settled === 0) return null;

  // Money moved between your own accounts, apart from transfers to people.
  const own = { out: 0, in: 0, count: 0 };
  for (const row of rows) {
    if (row.category !== 'Own Transfers') continue;
    own.count += 1;
    if (row.type === 'debit') own.out += row.amount;
    else own.in += row.amount;
  }
  const people = { out: neutralOut - own.out, in: neutralIn - own.in, count: neutralCount - own.count };

  const sortUnclassified = () => {
    pinIds(
      rows.filter((row) => bucketOf(row) === 'unclassified').map((row) => row.id),
      'that came in unclassified',
    );
    router.push('/dashboard/transactions');
  };

  return (
    <p className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[12px] text-subtle tabular-nums">
      <span>Kept aside:</span>
      {people.count > 0 && (
        <span>
          {compact(people.out)} to and {compact(people.in)} from people (
          {plural(people.count, 'transfer')})
        </span>
      )}
      {own.count > 0 && <span>{ownLine(own)}</span>}
      {settled > 0 && <span>{compact(settled)} spent on others&rsquo; behalf, settled</span>}
      {owed.length > 0 && (
        // On wider screens this lives beside the page title (OwedPill).
        <button
          type="button"
          onClick={() => {
            pinIds(owed.map((o) => o.row.id), 'still owed to you');
            router.push('/dashboard/transactions');
          }}
          className="pressable rounded-sm text-foreground/80 sm:hidden"
        >
          {compact(owedTotal)} owed to you ({plural(owed.length, 'payment')})
        </button>
      )}
      {unclassifiedCount > 0 && (
        <button
          type="button"
          onClick={sortUnclassified}
          className="pressable group inline-flex items-center gap-1 rounded-sm text-accent hover:text-accent/80"
        >
          {compact(unclassifiedIn)} came in unclassified ({unclassifiedCount}), sort these
          <ArrowRight
            aria-hidden
            className="size-3 transition-transform duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] group-hover:translate-x-0.5"
          />
        </button>
      )}
    </p>
  );
}

/**
 * Tweens to a new value when it changes (a copilot correction landing), and
 * tints the figure brass for a moment so the eye finds what moved. First
 * render shows the value as-is: numbers you open the page to are not a show.
 * Both run outside React (a MotionValue and WAAPI), so nothing re-renders.
 */
function useLiveNumber(target: number) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLParagraphElement>(null);
  const value = useMotionValue(target);
  const whole = useTransform(value, (v) => {
    const rupees = formatNumber(Math.abs(v)).split('.')[0];
    return `${v < 0 ? '−' : ''}₹${rupees}`;
  });
  const paise = useTransform(value, (v) => `.${formatNumber(Math.abs(v)).split('.')[1]}`);

  useEffect(() => {
    if (value.get() === target) return;
    ref.current?.animate(
      [{ color: 'var(--brass)' }, { color: 'var(--brass)', offset: 0.3 }, {}],
      { duration: reduced ? 0 : 900, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
    if (reduced) {
      value.jump(target);
      return;
    }
    const controls = animate(value, target, {
      duration: DURATION_BASE / 1000,
      ease: EASE,
    });
    return () => controls.stop();
  }, [target, reduced, value]);

  return { ref, whole, paise };
}

function compact(value: number): string {
  return `₹${formatNumber(value, 0)}`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
