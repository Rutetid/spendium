'use client';

import { CircleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { flagCounts } from '@/lib/dashboard';
import { useAppStore } from '@/store/use-app-store';
import {
  useDashboardStore,
  useDateFilteredRows,
} from '@/store/use-dashboard-store';

/**
 * The one nudge on the dashboard: how many rows need eyes, with the
 * rule-conflict / low-confidence split. Hidden entirely at zero flags —
 * the dashboard never nags a finished statement. While reviewing it flips
 * to an outline "Show all transactions" escape hatch (visible even at
 * zero, so a filtered-empty review view is never a dead end).
 */
export function ReviewCallout() {
  const rows = useDateFilteredRows();
  const rules = useAppStore((state) => state.rules);
  const view = useDashboardStore((state) => state.view);
  const setView = useDashboardStore((state) => state.setView);

  const counts = flagCounts(rows, rules);
  const isReview = view === 'review';

  if (counts.total === 0 && !isReview) return null;

  return (
    <div className="mb-6 flex flex-wrap items-center gap-4 rounded-xl bg-accent-soft px-5 py-4">
      <CircleAlert
        aria-hidden
        width={16}
        height={16}
        strokeWidth={1.5}
        className="shrink-0 text-warning"
      />
      <div className="min-w-0 flex-1">
        {counts.total > 0 ? (
          <>
            <p className="text-[14px] font-medium">
              {counts.total} transaction{counts.total === 1 ? '' : 's'} need
              your eyes
            </p>
            <p className="mt-0.5 text-[13px] text-muted-foreground tabular-nums">
              {counts.ruleConflict} rule conflict
              {counts.ruleConflict === 1 ? '' : 's'} ·{' '}
              {counts.lowConfidence} low-confidence{' '}
              {counts.lowConfidence === 1 ? 'guess' : 'guesses'}
            </p>
          </>
        ) : (
          <>
            <p className="text-[14px] font-medium">Nothing to review</p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              No flagged transactions in this date range.
            </p>
          </>
        )}
      </div>

      {isReview ? (
        <Button
          variant="outline"
          className="shrink-0"
          onClick={() => setView('all')}
        >
          Show all transactions
        </Button>
      ) : (
        <Button className="shrink-0" onClick={() => setView('review')}>
          Review now
        </Button>
      )}
    </div>
  );
}
