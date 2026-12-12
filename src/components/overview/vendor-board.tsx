'use client';

import { LayoutGroup, motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Segmented } from '@/components/ui/segmented';
import { CATEGORY_COLORS } from '@/lib/categories';
import { computeSmallPayments, computeVendorLeaderboard } from '@/lib/dashboard';
import { formatInr, formatNumber } from '@/lib/format';
import { DURATION_BASE, EASE } from '@/lib/motion';
import { useDateFilteredRows } from '@/store/use-dashboard-store';
import { Panel, PanelEmpty, useOpenInLedger } from './panel';

type Rank = 'total' | 'count';

/**
 * Who you paid: the most actionable view, because small repeated payments
 * are where money leaks. "By total" finds the big ones, "By count" the
 * habits. Switching re-ranks in place (rows glide, nothing re-mounts), so
 * the eye can follow a vendor from one ranking to the other.
 */
export function VendorBoard() {
  const rows = useDateFilteredRows();
  const [rank, setRank] = useState<Rank>('total');
  const vendors = useMemo(() => computeVendorLeaderboard(rows, rank, 7), [rows, rank]);
  const small = useMemo(() => computeSmallPayments(rows), [rows]);
  const open = useOpenInLedger();
  const max = vendors.length ? Math.max(...vendors.map((v) => (rank === 'total' ? v.total : v.count))) : 0;

  return (
    <Panel
      title="Who you paid"
      action={
        <Segmented
          label="Rank vendors by"
          value={rank}
          onChange={setRank}
          options={[
            { value: 'total', label: 'Total' },
            { value: 'count', label: 'How often' },
          ]}
        />
      }
    >
      {vendors.length === 0 ? (
        <PanelEmpty>No payments in this range.</PanelEmpty>
      ) : (
        <>
          <LayoutGroup>
            <ol className="-mx-2 flex flex-col">
              {vendors.map((v, i) => {
                const measure = rank === 'total' ? v.total : v.count;
                return (
                  <motion.li
                    key={v.vendor}
                    layout="position"
                    transition={{ duration: DURATION_BASE / 1000, ease: EASE }}
                  >
                    <button
                      type="button"
                      onClick={() => open.ids(v.ids, `paid to ${v.vendor}`)}
                      title="Open these payments in Transactions"
                      className="group grid w-full grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1.5 rounded-md px-2 py-2 text-left transition-colors duration-[var(--duration-quick)] hover:bg-raised"
                    >
                      <span className="text-[12px] text-subtle tabular-nums">{i + 1}</span>
                      <span className="flex min-w-0 items-center gap-2 text-[13px]">
                        <span className="truncate">{v.vendor}</span>
                        <span
                          aria-hidden
                          className="size-1.5 shrink-0 rounded-full"
                          style={{ background: CATEGORY_COLORS[v.category] }}
                        />
                      </span>
                      <span className="text-right text-[13px] tabular-nums">
                        {rank === 'total' ? (
                          formatInr(v.total)
                        ) : (
                          <>
                            {v.count}×
                            <span className="ml-1.5 text-[12px] text-muted-foreground">
                              {formatInr(v.total)}
                            </span>
                          </>
                        )}
                      </span>
                      <span aria-hidden className="col-span-2 col-start-2 h-1 rounded-full bg-raised group-hover:bg-border">
                        <span
                          className="block h-full rounded-full bg-series opacity-80 transition-[width,opacity] duration-[var(--duration-slow)] ease-[var(--ease-smooth-out)] group-hover:opacity-100"
                          style={{ width: `${Math.max((measure / max) * 100, 1.5)}%` }}
                        />
                      </span>
                    </button>
                  </motion.li>
                );
              })}
            </ol>
          </LayoutGroup>

          {small.count > 0 && (
            <button
              type="button"
              onClick={() => open.ids(small.ids, `under ₹${small.threshold}`)}
              className="group mt-3 flex items-baseline justify-between gap-3 border-t border-border pt-3 text-left"
            >
              <span className="text-[13px]">
                <span className="tabular-nums">{small.count}</span> payments under ₹{small.threshold}
                <span className="block text-[12px] text-muted-foreground">
                  {formatNumber(small.shareOfPayments * 100, 0)}% of all payments, the easiest to miss
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1 text-[13px] tabular-nums">
                {formatInr(small.total)}
                <ArrowRight
                  aria-hidden
                  className="size-3 text-subtle transition-transform duration-[var(--duration-quick)] ease-[var(--ease-smooth-out)] group-hover:translate-x-0.5 group-hover:text-foreground"
                />
              </span>
            </button>
          )}
        </>
      )}
    </Panel>
  );
}
