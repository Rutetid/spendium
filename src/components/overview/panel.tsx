'use client';

import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { cn } from 'cn';
import type { CategoryType } from '@/lib/categories';
import { useTableStore } from '@/store/use-table-store';

/** A leaf on the binding: one surface step up, a hairline, a quiet title. */
export function Panel({
  title,
  action,
  className,
  children,
}: {
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={cn('flex min-w-0 flex-col rounded-lg border border-border bg-surface p-4 lg:p-5', className)}
    >
      <header className="mb-4 flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-[14px] font-medium">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

export function PanelEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center py-10">
      <p className="text-[13px] text-muted-foreground">{children}</p>
    </div>
  );
}

/**
 * Every chart mark answers "which rows?" by opening the ledger on exactly
 * them: by category, by search text, or by pinned ids.
 */
export function useOpenInLedger() {
  const router = useRouter();
  const go = () => router.push('/dashboard/transactions');
  return {
    ids: (ids: string[], label: string) => {
      useTableStore.getState().pinIds(ids, label);
      go();
    },
    category: (category: CategoryType) => {
      const { resetFilters, setFilter } = useTableStore.getState();
      resetFilters();
      setFilter('type', 'debit');
      setFilter('categories', [category]);
      go();
    },
    query: (query: string) => {
      const { resetFilters, setFilter } = useTableStore.getState();
      resetFilters();
      setFilter('query', query);
      go();
    },
  };
}
