'use client';

import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { compactInr, niceTicks } from '@/lib/chart-scale';
import { bucketOf, computeDailySpend, computeRunRate, type DailySpend as Day } from '@/lib/dashboard';
import { formatDay, formatFullDay, formatInr } from '@/lib/format';
import { useDashboardStore, effectiveDateRange, useDateFilteredRows } from '@/store/use-dashboard-store';
import { Panel, PanelEmpty, useOpenInLedger } from './panel';

const TICK = { fill: 'var(--text-subtle)', fontSize: 11 } as const;

/**
 * Daily spend as one bar per calendar day. Bars, not a smoothed area: a
 * curve invents spending between days, and spikes (a trip cluster) are the
 * point. The peak gets the only direct label; everything else is on hover.
 * Clicking a day opens that day's payments.
 */
export function DailySpend({ className }: { className?: string }) {
  const rows = useDateFilteredRows();
  const dateMode = useDashboardStore((s) => s.dateMode);
  const customRange = useDashboardStore((s) => s.customRange);
  const monthFilter = useDashboardStore((s) => s.monthFilter);
  const days = useMemo(() => computeDailySpend(rows), [rows]);
  const pace = useMemo(
    () => computeRunRate(rows, effectiveDateRange({ dateMode, customRange }, monthFilter)),
    [rows, dateMode, customRange, monthFilter],
  );
  const open = useOpenInLedger();
  const [hover, setHover] = useState<number | null>(null);

  const peak = days.reduce<Day | null>((top, d) => (d.spend > (top?.spend ?? 0) ? d : top), null);
  const ticks = niceTicks(peak?.spend ?? 0);

  return (
    <Panel
      className={className}
      title="Day by day"
      action={
        pace && (
          <p className="text-[12px] text-muted-foreground tabular-nums">
            <span className="text-foreground">{formatInr(pace.perDay)}</span> a day ·{' '}
            {compactInr(pace.perMonth)} a month at this pace
          </p>
        )
      }
    >
      {!peak ? (
        <PanelEmpty>No spending in this range.</PanelEmpty>
      ) : (
        <div className="h-56 lg:h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={days}
              margin={{ top: 18, right: 0, left: 0, bottom: 0 }}
              barCategoryGap="22%"
              onMouseMove={(state) => setHover(indexOf(state?.activeTooltipIndex))}
              onMouseLeave={() => setHover(null)}
              onClick={(state) => {
                const i = indexOf(state?.activeTooltipIndex);
                const day = i === null ? undefined : days[i];
                if (!day || day.count === 0) return;
                open.ids(
                  rows
                    .filter((r) => r.date === day.date && bucketOf(r) === 'spent')
                    .map((r) => r.id),
                  `spent on ${formatDay(day.date)}`,
                );
              }}
              style={{ cursor: 'pointer' }}
            >
              <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
              <XAxis
                dataKey="date"
                tickFormatter={formatDay}
                tick={TICK}
                tickLine={false}
                axisLine={false}
                minTickGap={28}
                interval="preserveStartEnd"
              />
              <YAxis
                ticks={ticks}
                domain={[0, ticks[ticks.length - 1]!]}
                tickFormatter={compactInr}
                tick={TICK}
                tickLine={false}
                axisLine={false}
                width={44}
              />
              <Tooltip
                cursor={{ fill: 'var(--raised)', radius: 4 }}
                content={<DayTooltip />}
                isAnimationActive={false}
              />
              <Bar
                dataKey="spend"
                radius={[4, 4, 0, 0]}
                minPointSize={(value) => (Number(value) > 0 ? 2 : 0)}
                isAnimationActive={false}
                fill="var(--series)"
                shape={(props: BarShapeProps) => (
                  <rect
                    x={props.x}
                    y={props.y}
                    width={props.width}
                    height={props.height}
                    rx={Math.min(4, (props.width ?? 0) / 2)}
                    fill="var(--series)"
                    opacity={hover === null || hover === props.index ? 0.9 : 0.4}
                    style={{ transition: 'opacity 150ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                  />
                )}
              >
                <LabelList
                  dataKey="spend"
                  content={(props) =>
                    props.index === days.indexOf(peak) ? (
                      <text
                        x={Number(props.x) + Number(props.width) / 2}
                        y={Number(props.y) - 6}
                        textAnchor="middle"
                        fontSize={11}
                        fill="var(--text-muted)"
                        className="tabular-nums"
                      >
                        {compactInr(peak.spend)}
                      </text>
                    ) : null
                  }
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
}

/** Recharts 3 reports the hovered index as a string (or null). */
function indexOf(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isInteger(n) ? n : null;
}

type BarShapeProps = { x?: number; y?: number; width?: number; height?: number; index?: number };

function DayTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload?: Day }> }) {
  const day = active ? payload?.[0]?.payload : undefined;
  if (!day) return null;
  return (
    <div className="rounded-md border border-border-strong bg-popover px-3 py-2 shadow-[var(--shadow-float)]">
      <p className="text-[12px] text-muted-foreground">{formatFullDay(day.date)}</p>
      <p className="mt-0.5 text-[13px] tabular-nums">
        {day.count === 0 ? (
          'Nothing spent'
        ) : (
          <>
            {formatInr(day.spend)}
            <span className="text-muted-foreground">
              {' '}
              · {day.count} payment{day.count === 1 ? '' : 's'}
            </span>
          </>
        )}
      </p>
    </div>
  );
}
