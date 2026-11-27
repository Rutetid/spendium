'use client';

import { useMemo } from 'react';
import { CATEGORY_COLORS } from '@/lib/categories';
import { computeCategoryBreakdown } from '@/lib/dashboard';
import { formatInr } from '@/lib/format';
import { useDateFilteredRows } from '@/store/use-dashboard-store';

/**
 * Where money went: one row per category — label line (dot + name left,
 * amount right) over a thin proportional bar on a muted track. Display
 * only; no click/drill-down in this design.
 */
export function CategoryBars() {
  const rows = useDateFilteredRows();
  const slices = useMemo(() => computeCategoryBreakdown(rows), [rows]);

  if (slices.length === 0) {
    return (
      <div className="flex h-full min-h-[280px] flex-col rounded-xl border border-border bg-surface p-5">
        <h2 className="text-[14px] font-medium">By category</h2>
        <div className="flex flex-1 items-center justify-center">
          <p className="text-[13px] text-muted-foreground">
            No spend in this date range.
          </p>
        </div>
      </div>
    );
  }

  const max = slices[0]?.total ?? 1;

  return (
    <div className="flex h-full min-h-[280px] flex-col rounded-xl border border-border bg-surface p-5">
      <h2 className="text-[14px] font-medium">By category</h2>
      <ul className="mt-4 flex flex-1 flex-col justify-between gap-3">
        {slices.map((slice) => (
          <li key={slice.category}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-[13px]">
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: CATEGORY_COLORS[slice.category],
                  }}
                />
                <span className="truncate">{slice.category}</span>
              </span>
              <span className="shrink-0 text-[13px] tabular-nums">
                {formatInr(slice.total)}
              </span>
            </div>
            <div
              aria-hidden
              className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full transition-[width] duration-200"
                style={{
                  width: `${Math.max((slice.total / max) * 100, 2)}%`,
                  backgroundColor: CATEGORY_COLORS[slice.category],
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
