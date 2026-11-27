'use client';

import { formatDay } from '@/lib/format';
import { effectiveDateRange, useDashboardStore } from '@/store/use-dashboard-store';

function Seg({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-[6px] px-2.5 py-1.5 text-[13px] font-medium transition-colors ${
        active
          ? 'bg-accent-soft text-accent'
          : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      {children}
    </button>
  );
}

/** Page header: title left, period selector right (Full statement ↔ Custom
 * with date inputs — trip pinning is gone). */
export function DashboardHeader() {
  const dateMode = useDashboardStore((state) => state.dateMode);
  const setDateMode = useDashboardStore((state) => state.setDateMode);
  const customRange = useDashboardStore((state) => state.customRange);
  const setCustomDate = useDashboardStore((state) => state.setCustomDate);
  const range = effectiveDateRange({ dateMode, customRange });
  const customStarted =
    customRange.from !== '' || customRange.to !== '';
  const invalid =
    customStarted && range === null;

  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-[20px] font-semibold">Dashboard</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {range !== null
            ? `${formatDay(range.from)} – ${formatDay(range.to)}`
            : 'Full statement'}
        </p>
      </div>

      <div className="flex flex-col items-end gap-2">
        <div className="inline-flex gap-0.5 rounded-[6px] border border-border bg-surface p-0.5">
          <Seg active={dateMode === 'full'} onClick={() => setDateMode('full')}>
            Full statement
          </Seg>
          <Seg
            active={dateMode === 'custom'}
            onClick={() => setDateMode('custom')}
          >
            Custom
          </Seg>
        </div>

        {dateMode === 'custom' && (
          <div className="flex items-center gap-2 text-[13px]">
            <label className="flex items-center gap-1.5 text-muted-foreground">
              From
              <input
                type="date"
                value={customRange.from}
                onChange={(event) => setCustomDate('from', event.target.value)}
                className="h-8 rounded-[6px] border border-input bg-transparent px-2.5 text-[13px] text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </label>
            <label className="flex items-center gap-1.5 text-muted-foreground">
              To
              <input
                type="date"
                value={customRange.to}
                onChange={(event) => setCustomDate('to', event.target.value)}
                className="h-8 rounded-[6px] border border-input bg-transparent px-2.5 text-[13px] text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </label>
            {invalid && (
              <span className="text-[13px] text-negative">
                {customRange.to === ''
                  ? 'Pick an end date'
                  : 'Start date is after end date'}
              </span>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
