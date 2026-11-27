'use client';

import { CategoryBars } from '@/components/category-bars';
import { ChatPanel } from '@/components/chat-panel';
import { DashboardHeader } from '@/components/dashboard-header';
import { HeroSpend } from '@/components/hero-spend';
import { ReviewCallout } from '@/components/review-callout';
import { SpendAreaChart } from '@/components/spend-area-chart';
import { TransactionsTable } from '@/components/transactions-table';
import { UploadZone } from '@/components/upload-zone';
import { useAppStore } from '@/store/use-app-store';

/**
 * Client branch of the dashboard: no rows anywhere → the upload empty
 * state; otherwise the full composition (callout → hero → charts →
 * table + chat rail). The store can gain rows without a reload (first
 * upload), so emptiness is `initialHasRows || store length`, never the
 * server prop alone.
 */
export function DashboardBody({ hasRows }: { hasRows: boolean }) {
  const storeRows = useAppStore((state) => state.transactions);
  const showUpload = !hasRows && storeRows.length === 0;

  return (
    <main className="mx-auto w-full max-w-[1200px] px-8 py-8">
      <DashboardHeader />

      {showUpload ? (
        <UploadZone />
      ) : (
        <>
          <ReviewCallout />
          <HeroSpend />

          <div className="mb-6 grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <SpendAreaChart />
            </div>
            <CategoryBars />
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <section aria-label="Transactions">
              <TransactionsTable />
            </section>
            <ChatPanel />
          </div>
        </>
      )}
    </main>
  );
}
