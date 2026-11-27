'use client';

import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { computeDailySpend, type DailySpend } from '@/lib/dashboard';
import { formatDay, formatFullDay, formatInr } from '@/lib/format';
import { useDateFilteredRows } from '@/store/use-dashboard-store';

const ACCENT = '#3b5bdb';

const AXIS_TICK = {
  fill: 'var(--muted-foreground)',
  fontSize: 12,
} as const;

function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: DailySpend }>;
}) {
  if (!active || !payload?.length) return null;
  const day = payload[0]?.payload;
  if (!day) return null;
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 shadow-md">
      <p className="text-[13px] font-medium">{formatFullDay(day.date)}</p>
      <p className="mt-0.5 text-[13px] tabular-nums text-muted-foreground">
        {formatInr(day.spend)} spend
      </p>
    </div>
  );
}

/**
 * Daily spend as a soft area — the hero of the chart row (2/3 width).
 * Zero-spend days stay in the series so gaps read as gaps. No entry
 * animation (chart animation would fight the 250ms page rhythm).
 */
export function SpendAreaChart() {
  const rows = useDateFilteredRows();
  const data = useMemo(() => computeDailySpend(rows), [rows]);

  if (data.length === 0) {
    return (
      <div className="flex h-full min-h-[280px] flex-col rounded-xl border border-border bg-surface p-5">
        <h2 className="text-[14px] font-medium">Daily spend</h2>
        <div className="flex flex-1 items-center justify-center">
          <p className="text-[13px] text-muted-foreground">
            No transactions in this date range.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[280px] flex-col rounded-xl border border-border bg-surface p-5">
      <h2 className="text-[14px] font-medium">Daily spend</h2>
      <div className="mt-4 min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data}
            margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
          >
            <defs>
              <linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={ACCENT} stopOpacity={0.24} />
                <stop offset="100%" stopColor={ACCENT} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="date"
              tickFormatter={formatDay}
              tick={AXIS_TICK}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
              minTickGap={32}
              interval="preserveStartEnd"
            />
            <YAxis
              tickFormatter={(value: number) =>
                value >= 1000
                  ? `${Math.round(value / 1000)}k`
                  : String(value)
              }
              tick={AXIS_TICK}
              tickLine={false}
              axisLine={false}
              width={44}
            />
            <Tooltip
              cursor={{ stroke: 'var(--border-strong)' }}
              content={<ChartTooltip />}
            />
            <Area
              type="monotone"
              dataKey="spend"
              stroke={ACCENT}
              strokeWidth={1.5}
              fill="url(#spendFill)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
