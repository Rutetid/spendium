'use client';

import { useMemo } from 'react';
import { CATEGORY_COLORS } from '@/lib/categories';
import { computeCategoryBreakdown } from '@/lib/dashboard';
import { formatInr, formatNumber } from '@/lib/format';
import { useDateFilteredRows } from '@/store/use-dashboard-store';
import { Panel, PanelEmpty, useOpenInLedger } from './panel';

/**
 * Where it went: consumption by category as ranked bars, because lengths
 * compare more truly than donut angles. Bars wear one sage ink: the name
 * says which category it is; the small dot only ties it to the ledger.
 * Investments and transfers are out, or one big deposit dwarfs everything.
 */
export function CategoryRanking() {
  const rows = useDateFilteredRows();
  const slices = useMemo(() => computeCategoryBreakdown(rows), [rows]);
  const open = useOpenInLedger();
  const max = slices[0]?.total ?? 0;

  return (
    <Panel title="Where it went">
      {slices.length === 0 ? (
        <PanelEmpty>No spending in this range.</PanelEmpty>
      ) : (
        <ol className="-mx-2 flex flex-col">
          {slices.map((slice) => (
            <li key={slice.category}>
              <button
                type="button"
                onClick={() => open.category(slice.category)}
                title={`${slice.count} payment${slice.count === 1 ? '' : 's'} · open in Transactions`}
                className="group grid w-full grid-cols-[minmax(0,1fr)_auto_3.25rem] items-center gap-x-3 gap-y-1.5 rounded-md px-2 py-2 text-left transition-colors duration-[var(--duration-quick)] hover:bg-raised"
              >
                <span className="flex min-w-0 items-center gap-2 text-[13px]">
                  <span
                    aria-hidden
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ background: CATEGORY_COLORS[slice.category] }}
                  />
                  <span className="truncate">{slice.category}</span>
                </span>
                <span className="text-[13px] tabular-nums">{formatInr(slice.total)}</span>
                <span className="text-right text-[12px] text-muted-foreground tabular-nums">
                  {slice.share < 0.001
                    ? '<0.1%'
                    : `${formatNumber(slice.share * 100, slice.share < 0.1 ? 1 : 0)}%`}
                </span>
                <span aria-hidden className="col-span-3 h-1 rounded-full bg-raised group-hover:bg-border">
                  <span
                    className="block h-full rounded-full bg-series opacity-80 transition-[width,opacity] duration-[var(--duration-slow)] ease-[var(--ease-smooth-out)] group-hover:opacity-100"
                    style={{ width: `${Math.max((slice.total / max) * 100, 1.5)}%` }}
                  />
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
