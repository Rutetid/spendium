'use client';

import { useMemo } from 'react';
import { normalizeMatchKey } from '@/lib/parse-statement';
import { buildReviewQueue, type ReviewQueue, type VendorGroup } from '@/lib/review-queue';
import { suggestTransfers, type TransferSuggestion } from '@/lib/own-transfers';
import { suggestSettlements, type SettlementSuggestion } from '@/lib/settlements';
import { useAppStore } from '@/store/use-app-store';
import { useReviewStore, useSettlementDismissals, useTransferDismissals } from '@/store/use-review-store';

export interface ReviewQuestions {
  queue: ReviewQueue;
  /** Vendor cards not skipped for now. */
  vendors: VendorGroup[];
  skippedVendors: number;
  transfers: TransferSuggestion[];
  settlements: SettlementSuggestion[];
  /** Questions waiting now: vendor + transfer + settlement cards, skipped
   * vendors left out. The one number the badge, the overview banner and
   * the Review page all show. */
  open: number;
  /** Everything still to answer, skipped vendors and vendors queued behind
   * the first ten included: the "x of y answered" denominator's remainder. */
  remaining: number;
}

/**
 * The questions Review asks, computed once the same way for every place that
 * counts them. Questions, not rows: one vendor card can hold nine payments.
 */
export function useReviewQuestions(): ReviewQuestions {
  const transactions = useAppStore((s) => s.transactions);
  const rules = useAppStore((s) => s.rules);
  const accounts = useAppStore((s) => s.accounts);
  const skipped = useReviewStore((s) => s.skipped);
  const settleDismissed = useSettlementDismissals((s) => s.dismissed);
  const transferDismissed = useTransferDismissals((s) => s.dismissed);

  const queue = useMemo(() => buildReviewQueue(transactions, rules), [transactions, rules]);

  // Only worth asking once there's more than one account to move money between.
  const transfers = useMemo(
    () => (accounts.length > 1 ? suggestTransfers(transactions, accounts, new Set(transferDismissed)) : []),
    [transactions, accounts, transferDismissed],
  );

  const settlements = useMemo(() => {
    // Rows already asked about as a transfer aren't offered as a settlement too.
    const inTransferCards = new Set(
      transfers.flatMap((t) => (t.kind === 'pair' ? [t.rowId, ...t.candidateIds] : [t.rowId])),
    );
    // Credits from people with an "always ask" rule are the likeliest covers.
    const askPatterns = rules
      .filter((rule) => rule.mode === 'ask' && rule.direction !== 'debit')
      .map((rule) => rule.vendorPattern);
    const prefer = new Set(
      transactions
        .filter(
          (row) =>
            row.type === 'credit' && askPatterns.some((p) => normalizeMatchKey(row.particulars).includes(p)),
        )
        .map((row) => row.id),
    );
    return suggestSettlements(
      transactions.filter((row) => !inTransferCards.has(row.id)),
      new Set(settleDismissed),
      prefer,
    );
  }, [transactions, rules, settleDismissed, transfers]);

  const vendors = queue.vendors.filter((g) => !skipped.has(g.key));
  const skippedVendors = queue.vendors.length - vendors.length;
  const open = vendors.length + transfers.length + settlements.length;
  return {
    queue,
    vendors,
    skippedVendors,
    transfers,
    settlements,
    open,
    remaining: open + skippedVendors + queue.overflow,
  };
}
