'use client';

import { cn } from 'cn';
import { accountColor } from '@/lib/accounts';
import { accountName } from '@/lib/source-label';
import { useAppStore } from '@/store/use-app-store';

/** A colour dot per account, the same colour everywhere that account appears. */
export function AccountDot({ accountId, className }: { accountId: string; className?: string }) {
  const accounts = useAppStore((s) => s.accounts);
  return (
    <span
      aria-hidden
      className={cn('inline-block size-1.5 shrink-0 rounded-full', className)}
      style={{ backgroundColor: accountColor(accountId, accounts) }}
    />
  );
}

/**
 * Which account a row came from. Shown only once there is more than one
 * account: with one, every row would say the same thing.
 */
export function AccountChip({ accountId, className }: { accountId: string; className?: string }) {
  const accounts = useAppStore((s) => s.accounts);
  if (accounts.length < 2) return null;
  const name = accountName(accountId, accounts);
  return (
    <span
      title={`From ${name}`}
      className={cn(
        'inline-flex h-5 max-w-[11rem] shrink-0 items-center gap-1.5 rounded-full bg-raised px-2 text-[11px] text-muted-foreground',
        className,
      )}
    >
      <AccountDot accountId={accountId} />
      <span className="truncate">{name}</span>
    </span>
  );
}
