'use client';

import { ArrowLeftRight } from 'lucide-react';
import { useMemo } from 'react';
import { AccountDot } from '@/components/accounts/account-chip';
import { Button } from '@/components/ui/button';
import type { Transaction } from '@/db/schema';
import { unlinkTransfer } from '@/hooks/use-transaction-edits';
import { useUploads } from '@/hooks/use-uploads';
import { formatInr } from '@/lib/format';
import { sourceParts, transferLine } from '@/lib/source-label';
import { useAppStore } from '@/store/use-app-store';
import { useTableStore } from '@/store/use-table-store';

/**
 * In the expanded row: where this transaction came from (account, statement,
 * page), so it can be checked against the PDF. A linked transfer also says
 * where the money went, with a way to see both sides or unlink them.
 */
export function SourceDetail({ txn }: { txn: Transaction }) {
  const accounts = useAppStore((s) => s.accounts);
  const transactions = useAppStore((s) => s.transactions);
  const pinIds = useTableStore((s) => s.pinIds);
  const uploads = useUploads();
  const parts = sourceParts(txn, accounts, uploads.data);
  const partner = useMemo(
    () => (txn.transferId ? transactions.find((r) => r.transferId === txn.transferId && r.id !== txn.id) : undefined),
    [transactions, txn.transferId, txn.id],
  );

  return (
    <div className="space-y-1.5">
      <p className="text-[12px] text-muted-foreground">Source</p>
      <p className="flex items-center gap-2 text-[13px]">
        <AccountDot accountId={txn.accountId} className="size-2" />
        {parts.account}
      </p>
      {(parts.statement || parts.page) && (
        <p className="text-[12px] text-subtle">{[parts.statement, parts.page].filter(Boolean).join(' · ')}</p>
      )}
      {txn.transferId && (
        <div className="space-y-1.5 pt-1.5">
          <p className="flex items-center gap-2 text-[13px]">
            <ArrowLeftRight aria-hidden className="size-3.5 text-muted-foreground" strokeWidth={1.6} />
            {partner ? transferLine(txn, partner, accounts) : 'Moved between your accounts'}
          </p>
          <div className="flex flex-wrap gap-2">
            {partner && (
              <Button
                variant="outline"
                size="sm"
                className="border-border bg-surface"
                onClick={() => pinIds([txn.id, partner.id], 'of one transfer between your accounts')}
              >
                Show both sides
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => unlinkTransfer(txn.transferId!, `${formatInr(txn.amount)} unlinked: no longer a transfer`)}
            >
              Not a transfer
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
