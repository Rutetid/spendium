'use client';

import { Check, ChevronDown, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { cn } from 'cn';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { accountColor, type AccountSummary } from '@/lib/accounts';
import { bankName } from '@/lib/statement-account';

/** '' = detect the account from the statement itself. */
export function AccountSelect({
  accounts,
  value,
  onChange,
}: {
  accounts: AccountSummary[];
  value: string;
  onChange: (accountId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const chosen = accounts.find((a) => a.id === value);
  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
  };

  return (
    <div className="mb-3">
      <span id="upload-account-label" className="mb-1.5 block text-[12px] text-muted-foreground">
        Add it to
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          aria-labelledby="upload-account-label"
          className="flex w-full items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2.5 text-left outline-none transition-colors hover:border-border-strong focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:border-border-strong aria-expanded:bg-raised"
        >
          {chosen ? <AccountBody account={chosen} accounts={accounts} /> : <DetectBody />}
          <ChevronDown className="ml-auto size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--anchor-width) gap-0 p-1">
          <div role="listbox" aria-label="Account">
            <Option selected={value === ''} onClick={() => pick('')}>
              <DetectBody />
            </Option>
            <p className="px-2.5 pt-2 pb-1 text-[11px] font-medium tracking-wide text-subtle uppercase">
              Your accounts
            </p>
            {accounts.map((account) => (
              <Option key={account.id} selected={value === account.id} onClick={() => pick(account.id)}>
                <AccountBody account={account} accounts={accounts} />
              </Option>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function Option({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left outline-none transition-colors hover:bg-raised focus-visible:bg-raised"
    >
      {children}
      <Check
        className={cn('ml-auto size-4 shrink-0 text-accent', !selected && 'invisible')}
        strokeWidth={2}
      />
    </button>
  );
}

function DetectBody() {
  return (
    <>
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-accent-soft text-accent">
        <Sparkles className="size-4" strokeWidth={1.8} />
      </span>
      <span className="min-w-0">
        <span className="block text-[14px] text-foreground">Detect from the statement</span>
        <span className="block truncate text-[12px] text-muted-foreground">
          Reads the bank and account number for you
        </span>
      </span>
    </>
  );
}

function AccountBody({ account, accounts }: { account: AccountSummary; accounts: AccountSummary[] }) {
  const color = accountColor(account.id, accounts);
  // Only what the name doesn't already say ("Union Bank ••5260" needs nothing more).
  const bank = bankName(account.bankCode);
  const detail = [
    bank && !account.name.toLowerCase().includes(bank.toLowerCase()) ? bank : null,
    account.last4 && !account.name.includes(account.last4) ? `••${account.last4}` : null,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <>
      <span
        className="grid size-8 shrink-0 place-items-center rounded-md text-[13px] font-medium"
        style={{ background: `color-mix(in oklab, ${color} 16%, transparent)`, color }}
      >
        {account.name.trim().charAt(0).toUpperCase() || '•'}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[14px] text-foreground">{account.name}</span>
        {detail && <span className="block truncate text-[12px] text-muted-foreground">{detail}</span>}
      </span>
    </>
  );
}
