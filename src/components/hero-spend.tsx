'use client';

import { animate, useReducedMotion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { computeKpis } from '@/lib/dashboard';
import { formatInr, formatNumber } from '@/lib/format';
import { DURATION_BASE, EASE } from '@/lib/motion';
import { useAppStore } from '@/store/use-app-store';
import {
  effectiveDateRange,
  useDashboardStore,
  useDateFilteredRows,
} from '@/store/use-dashboard-store';

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(from: string, to: string): number {
  return (
    Math.round(
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        DAY_MS,
    ) + 1
  );
}

function shiftDays(date: string, delta: number): string {
  return new Date(
    Date.parse(`${date}T00:00:00Z`) + delta * DAY_MS,
  )
    .toISOString()
    .slice(0, 10);
}

function useCountUp(target: number): number {
  const reduced = useReducedMotion();
  const valueRef = useRef(target);
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    if (reduced) {
      // Snap instantly — track the value for the animation path without
      // touching React state.
      valueRef.current = target;
      return;
    }
    const controls = animate(valueRef.current, target, {
      duration: DURATION_BASE / 1000,
      ease: EASE,
      onUpdate: (latest) => {
        valueRef.current = latest;
        setDisplay(latest);
      },
    });
    return () => controls.stop();
  }, [target, reduced]);

  return reduced ? target : display;
}

/**
 * Hero: total spend (the one 32px number on the page) plus a muted
 * comparison against the previous window of equal length. Spend going DOWN
 * is positive; up is negative. With no prior window (full statement), falls
 * back to a muted stats line — no comparison claim.
 */
export function HeroSpend() {
  const rows = useDateFilteredRows();
  const transactions = useAppStore((state) => state.transactions);
  const dateMode = useDashboardStore((state) => state.dateMode);
  const customRange = useDashboardStore((state) => state.customRange);

  const kpis = useMemo(() => computeKpis(rows), [rows]);
  const total = kpis.totalSpend;
  const animated = useCountUp(total);

  const range = effectiveDateRange({ dateMode, customRange });
  const prev = useMemo(() => {
    if (range === null) return null;
    const span = daysBetween(range.from, range.to);
    const prevTo = shiftDays(range.from, -1);
    const prevFrom = shiftDays(prevTo, -(span - 1));
    const windowRows = transactions.filter(
      (row) => row.date >= prevFrom && row.date <= prevTo,
    );
    if (windowRows.length === 0) return null;
    return {
      from: prevFrom,
      to: prevTo,
      span,
      spend: computeKpis(windowRows).totalSpend,
    };
  }, [range, transactions]);

  const deltaPct =
    prev !== null && prev.spend > 0
      ? ((total - prev.spend) / prev.spend) * 100
      : null;
  const spendDown = deltaPct !== null && deltaPct < 0;

  return (
    <section className="mb-6" aria-label="Total spend">
      <p className="text-[13px] text-muted-foreground">Total spend</p>
      <p className="mt-1 text-[32px] leading-none font-semibold tabular-nums">
        ₹{formatNumber(animated)}
      </p>

      {deltaPct !== null && prev !== null ? (
        <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px]">
          <span className="tabular-nums text-muted-foreground">
            {spendDown ? '↓' : '↑'} {formatNumber(Math.abs(deltaPct), 1)}%
          </span>
          <span className={spendDown ? 'text-positive' : 'text-negative'}>
            {spendDown ? 'less' : 'more'} than{' '}
            <span className="tabular-nums">{formatInr(prev.spend)}</span>
          </span>
          <span className="text-muted-foreground">
            previous {prev.span} days
          </span>
        </p>
      ) : (
        <p className="mt-3 text-[13px] tabular-nums text-muted-foreground">
          {kpis.spendCount} transaction{kpis.spendCount === 1 ? '' : 's'} ·{' '}
          {formatInr(kpis.totalIncome)} in · {formatInr(kpis.netBalance)} net
        </p>
      )}
    </section>
  );
}
