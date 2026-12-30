'use client';

import { useEffect } from 'react';
import type { Rule, Transaction } from '@/db/schema';
import type { AccountSummary } from '@/lib/accounts';
import type { CustomCategory } from '@/lib/categories';
import { dateFilteredRows } from '@/lib/dashboard';
import { useAppStore } from '@/store/use-app-store';
import { effectiveDateRange, useDashboardStore } from '@/store/use-dashboard-store';

/**
 * Seeds the Zustand store from the server-rendered dashboard rows (runs on
 * navigation/refresh only). Every consumer — table, KPIs, charts, review
 * view — reads the SAME store, and chat/inline mutations write back to it,
 * which is what keeps the whole dashboard live without reloads.
 */
export function StoreHydrator({
  transactions,
  rules,
  accounts,
  customCategories,
}: {
  transactions: Transaction[];
  rules: Rule[];
  accounts: AccountSummary[];
  customCategories: CustomCategory[];
}) {
  const hydrate = useAppStore((state) => state.hydrate);
  useEffect(() => {
    hydrate(transactions, rules, accounts, customCategories);
  }, [transactions, rules, accounts, customCategories, hydrate]);

  // The picked month / range is remembered in the browser, across sign-ins
  // and uploads. One that matches none of the rows (another account's month,
  // a range before this statement) would show an empty dashboard, so fall
  // back to the full statement. Watches the store, so it also covers rows
  // that arrive by upload or leave by delete without a page load.
  const rows = useAppStore((state) => state.transactions);
  useEffect(() => {
    const dash = useDashboardStore.getState();
    const range = effectiveDateRange(dash, dash.monthFilter);
    if (range && rows.length > 0 && dateFilteredRows(rows, range).length === 0) {
      dash.setDateMode('full');
      dash.setMonthFilter(null);
    }
  }, [rows]);
  return null;
}
