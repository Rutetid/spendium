'use client';

import { useMemo } from 'react';
import {
  ConfidenceIndicator,
  type ConfidenceState,
} from '@/components/confidence-indicator';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CATEGORY_COLORS } from '@/lib/categories';
import {
  deriveDashboardRows,
  matchedRulesFor,
  type DerivedRow,
} from '@/lib/dashboard';
import { formatFullDay, formatInr } from '@/lib/format';
import { useAppStore } from '@/store/use-app-store';
import { useChatStore } from '@/store/use-chat-store';
import {
  effectiveDateRange,
  useDashboardStore,
} from '@/store/use-dashboard-store';

function confidenceFor(
  txn: DerivedRow,
  rules: Parameters<typeof matchedRulesFor>[1],
): ConfidenceState {
  if (txn.isClarificationNeeded) return 'review';
  if (matchedRulesFor(txn, rules).length > 0) return 'rule';
  return 'ai';
}

/** Chat prefill for a row: flagged rows get a recheck sentence to complete;
 * unflagged rows get a "why this category?" question. */
function promptFor(txn: DerivedRow): string {
  const when = formatFullDay(txn.date);
  if (txn.isClarificationNeeded) {
    return `Recheck "${txn.particulars}" (${formatInr(txn.amount)} on ${when}) — it should be `;
  }
  return `Why is "${txn.particulars}" (${when}) categorised as ${txn.category ?? '—'}?`;
}

/**
 * The statement table — display only. Rows derive from the live store
 * through `deriveDashboardRows` (view + date range), so chat corrections
 * land here without a reload. Category is a colour dot + label (colour
 * never travels alone); the Confidence indicator's click pre-fills the chat
 * for that row.
 */
export function TransactionsTable() {
  const transactions = useAppStore((state) => state.transactions);
  const rules = useAppStore((state) => state.rules);
  const view = useDashboardStore((state) => state.view);
  const dateMode = useDashboardStore((state) => state.dateMode);
  const customRange = useDashboardStore((state) => state.customRange);
  const setView = useDashboardStore((state) => state.setView);
  const setPendingPrompt = useChatStore((state) => state.setPendingPrompt);

  const dateRange = effectiveDateRange({ dateMode, customRange });
  const rows = useMemo(
    () =>
      deriveDashboardRows({
        transactions,
        rules,
        view,
        dateRange,
      }),
    [transactions, rules, view, dateRange],
  );

  if (transactions.length === 0) return null;

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-surface px-5 py-8">
        <p className="text-[13px] text-muted-foreground">
          {view === 'review'
            ? 'Nothing to review in this date range.'
            : 'No transactions match the current date filter.'}
        </p>
        {view === 'review' && (
          <Button
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => setView('all')}
          >
            Show all transactions
          </Button>
        )}
      </div>
    );
  }

  const isReview = view === 'review';

  return (
    <div className="rounded-xl border border-border bg-surface p-5">
      <Table className="text-[13px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-9 pl-0 text-[12px] text-muted-foreground">
              Date
            </TableHead>
            <TableHead className="h-9 text-[12px] text-muted-foreground">
              Particulars
            </TableHead>
            <TableHead className="h-9 text-[12px] text-muted-foreground">
              Category
            </TableHead>
            <TableHead className="h-9 pr-0 text-right text-[12px] text-muted-foreground">
              Amount
            </TableHead>
            <TableHead className="h-9 w-10 pr-0 text-right text-[12px] text-muted-foreground">
              <span className="sr-only">Confidence</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((txn) => {
            const credit = txn.type === 'credit';
            return (
              <TableRow key={txn.id} className="h-11 hover:bg-muted/50">
                <TableCell className="py-0 pl-0 text-muted-foreground tabular-nums">
                  {txn.date}
                </TableCell>
                <TableCell className="max-w-72 py-0 whitespace-normal">
                  <span
                    className="block truncate"
                    title={txn.particulars}
                  >
                    {txn.particulars}
                  </span>
                </TableCell>
                <TableCell className="py-0">
                  {txn.category !== null && (
                    <span className="inline-flex items-center gap-2">
                      <span
                        aria-hidden
                        className="size-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: CATEGORY_COLORS[txn.category],
                        }}
                      />
                      <span className="truncate">{txn.category}</span>
                    </span>
                  )}
                </TableCell>
                <TableCell className="py-0 pr-0 text-right tabular-nums">
                  {credit ? `+${formatInr(txn.amount)}` : formatInr(txn.amount)}
                </TableCell>
                <TableCell className="py-0 pr-0 text-right">
                  <ConfidenceIndicator
                    state={confidenceFor(txn, rules)}
                    onActivate={() => setPendingPrompt(promptFor(txn))}
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
        <TableCaption className="mt-3 text-left text-[13px] text-muted-foreground tabular-nums">
          {isReview
            ? `${rows.length} flagged of ${transactions.length} transactions`
            : rows.length === transactions.length
              ? `${rows.length} transaction${rows.length === 1 ? '' : 's'}`
              : `Showing ${rows.length} of ${transactions.length} transactions`}
        </TableCaption>
      </Table>
    </div>
  );
}
