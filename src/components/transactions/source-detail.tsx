'use client';

import { ArrowLeftRight } from 'lucide-react';
import { useMemo } from 'react';
import type { Transaction } from '@/db/schema';
import { unlinkTransfer } from '@/hooks/use-transaction-edits';
import { formatInr } from '@/lib/format';
import { transferLine } from '@/lib/source-label';
import { useAppStore } from '@/store/use-app-store';
import { useTableStore } from '@/store/use-table-store';
import { StatusStrip, StripAction } from './settlement-bits';

/** A linked transfer between the user's own accounts: where it went, and the ways out. */
export function TransferStrip({ txn }: { txn: Transaction }) {
  const accounts = useAppStore((s) => s.accounts);
  const transactions = useAppStore((s) => s.transactions);
  const pinIds = useTableStore((s) => s.pinIds);
  const partner = useMemo(
    () => (txn.transferId ? transactions.find((r) => r.transferId === txn.transferId && r.id !== txn.id) : undefined),
    [transactions, txn.transferId, txn.id],
  );
  if (!txn.transferId) return null;
  return (
    <StatusStrip
      icon={<ArrowLeftRight className="size-3.5" strokeWidth={1.6} />}
      actions={
        <>
          {partner && (
            <StripAction onClick={() => pinIds([txn.id, partner.id], 'of one transfer between your accounts')}>
              Show both sides
            </StripAction>
          )}
          <StripAction
            onClick={() => unlinkTransfer(txn.transferId!, `${formatInr(txn.amount)} unlinked: no longer a transfer`)}
          >
            Not a transfer
          </StripAction>
        </>
      }
    >
      {partner ? transferLine(txn, partner, accounts) : 'Moved between your accounts'}
    </StatusStrip>
  );
}
