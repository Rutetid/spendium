'use client';

import { Check, ChevronDown, Landmark } from 'lucide-react';
import { useState } from 'react';
import { cn } from 'cn';
import { AccountDot } from '@/components/accounts/account-chip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { accountLabel } from '@/lib/accounts';
import { useAppStore } from '@/store/use-app-store';
import { useAccountScope, useDashboardStore } from '@/store/use-dashboard-store';

/**
 * Which accounts every number on screen covers: all of them (the default),
 * or the ones ticked. Sits beside the period control and writes only the
 * dashboard store. Hidden until there is a second account.
 */
export function AccountControl() {
  const accounts = useAppStore((s) => s.accounts);
  const scope = useAccountScope();
  const setAccountIds = useDashboardStore((s) => s.setAccountIds);
  const [open, setOpen] = useState(false);
  if (accounts.length < 2) return null;

  const chosen = new Set(scope);
  const label =
    scope.length === 0
      ? 'All accounts'
      : scope.length === 1
        ? accountLabel(accounts.find((a) => a.id === scope[0])!)
        : `${scope.length} accounts`;

  const toggle = (id: string) => {
    const next = chosen.has(id) ? scope.filter((x) => x !== id) : [...scope, id];
    setAccountIds(next);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`Accounts: ${label}`}
        className="pressable inline-flex h-8 items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-[13px] text-foreground outline-none transition-[background-color,border-color] duration-150 hover:border-border-strong focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:border-border-strong aria-expanded:bg-raised"
      >
        {scope.length === 1 ? (
          <AccountDot accountId={scope[0]} className="size-2" />
        ) : (
          <Landmark className="size-4 text-muted-foreground" strokeWidth={1.6} />
        )}
        <span className="hidden max-w-[9.5rem] truncate sm:inline">{label}</span>
        <ChevronDown className="size-3.5 text-muted-foreground" strokeWidth={1.8} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-0 p-1.5">
        <Row active={scope.length === 0} onClick={() => setAccountIds([])}>
          All accounts
        </Row>
        <div className="my-1.5 h-px bg-border" />
        {accounts.map((account) => (
          <Row key={account.id} active={chosen.has(account.id)} onClick={() => toggle(account.id)}>
            <span className="flex min-w-0 items-center gap-2">
              <AccountDot accountId={account.id} className="size-2" />
              <span className="truncate">{accountLabel(account)}</span>
            </span>
          </Row>
        ))}
      </PopoverContent>
    </Popover>
  );
}

function Row({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'flex h-8 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-[13px] transition-colors duration-100',
        active ? 'text-foreground' : 'text-muted-foreground hover:bg-raised hover:text-foreground',
      )}
    >
      {children}
      {active && <Check className="size-3.5 shrink-0 text-accent" strokeWidth={2} />}
    </button>
  );
}
