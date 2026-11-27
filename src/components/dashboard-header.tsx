'use client';

import { formatDay, formatMonthLabel } from '@/lib/format';
import { effectiveDateRange, useDashboardStore } from '@/store/use-dashboard-store';
import { useAppStore } from '@/store/use-app-store';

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

function monthKey(date: string): string {
  return date.slice(0, 7);
}

/** Page header: title left, period selector right (Full statement ↔ Custom
 * with date inputs — trip pinning is gone). */
export function DashboardHeader() {
  const transactions = useAppStore((state) => state.transactions);
  const dateMode = useDashboardStore((state) => state.dateMode);
  const setDateMode = useDashboardStore((state) => state.setDateMode);
  const customRange = useDashboardStore((state) => state.customRange);
  const setCustomDate = useDashboardStore((state) => state.setCustomDate);
  const monthFilter = useDashboardStore((state) => state.monthFilter);
  const setMonthFilter = useDashboardStore((state) => state.setMonthFilter);
  const range = effectiveDateRange({ dateMode, customRange }, monthFilter);
  const customStarted =
    customRange.from !== '' || customRange.to !== '';
  const invalid =
    customStarted && range === null;

  const months = (() => {
    const s = new Set<string>();
    for (const t of transactions) s.add(monthKey(t.date));
    return [...s].sort((a, b) => b.localeCompare(a));
  })();

  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-[20px] font-semibold">Dashboard</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {dateMode === 'custom' && range !== null
            ? `${formatDay(range.from)} – ${formatDay(range.to)}`
            : monthFilter
              ? formatMonthLabel(monthFilter)
              : 'Full statement'}
        </p>
      </div>

      <div className="flex flex-col items-end gap-2">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
            Month
            <select
              value={monthFilter ?? ''}
              onChange={(e) => {
                const v = e.target.value;
                setMonthFilter(v === '' ? null : v);
                if (v !== '') setDateMode('full');
              }}
              className="h-8 rounded-[6px] border border-input bg-transparent px-2.5 text-[13px] text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <option value="">All months</option>
              {months.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
            </select>
          </label>
          <div className="inline-flex gap-0.5 rounded-[6px] border border-border bg-surface p-0.5">
            <Seg active={dateMode === 'full'} onClick={() => setDateMode('full')}>
              Full
            </Seg>
            <Seg
              active={dateMode === 'custom'}
              onClick={() => setDateMode('custom')}
            >
              Custom
            </Seg>
          </div>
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
