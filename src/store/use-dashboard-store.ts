import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Transaction } from '@/db/schema';
import {
  comparisonWindows,
  dateFilteredRows,
  type DateRange,
} from '@/lib/dashboard';
import { inAccounts } from '@/lib/accounts';
import { countedRows, settledSpend } from '@/lib/settlements';
import { useAppStore } from './use-app-store';

export type DashboardView = 'all' | 'review';
export type DateMode = 'full' | 'custom';

/** Dashboard-only UI state: view (all ↔ review) and date-range mode
 * (full statement / custom range). Sort, trip pinning, review-source
 * and category drill-down are gone with the redesigned table.
 *
 * Deliberately SEPARATE from the chat's `filterState` scope: the chat model
 * mutates its scope autonomously (including `reset` on fresh topics), and a
 * model-driven reset must never silently wipe the dashboard's filters. The
 * date RANGE LOGIC is still shared — derivation goes through agent-plan's
 * `filterTransactions`, the same function the query_transactions tool uses. */
interface DashboardState {
  view: DashboardView;
  dateMode: DateMode;
  customRange: { from: string; to: string };
  monthFilter: string | null;
  /** Accounts every number is scoped to; empty = all of them (persisted). */
  accountIds: string[];
  /** Copilot dock open on desktop (persisted). Mobile uses a sheet instead. */
  copilotOpen: boolean;
  setCopilotOpen: (open: boolean) => void;
  setView: (view: DashboardView) => void;
  setDateMode: (mode: DateMode) => void;
  setCustomDate: (bound: 'from' | 'to', value: string) => void;
  setMonthFilter: (month: string | null) => void;
  setAccountIds: (ids: string[]) => void;
}

export const useDashboardStore = create<DashboardState>()(
  persist(
    (set) => ({
      view: 'all',
      dateMode: 'full',
      customRange: { from: '', to: '' },
      monthFilter: null,
      accountIds: [],
      copilotOpen: true,
      setCopilotOpen: (copilotOpen) => set({ copilotOpen }),
      setView: (view) => set({ view }),
      setDateMode: (dateMode) => set({ dateMode }),
      setCustomDate: (bound, value) =>
        set((state) => ({
          customRange: { ...state.customRange, [bound]: value },
        })),
      setMonthFilter: (monthFilter) => set({ monthFilter }),
      setAccountIds: (accountIds) => set({ accountIds }),
    }),
    {
      name: 'spendium-dashboard',
      partialize: (state) => ({
        view: state.view,
        dateMode: state.dateMode,
        customRange: state.customRange,
        monthFilter: state.monthFilter,
        accountIds: state.accountIds,
        copilotOpen: state.copilotOpen,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<DashboardState>;
        return {
          ...current,
          view: p.view === 'review' ? 'review' : 'all',
          dateMode: p.dateMode === 'custom' ? 'custom' : 'full',
          customRange: p.customRange ?? current.customRange,
          monthFilter: typeof p.monthFilter === 'string' ? p.monthFilter : null,
          accountIds: Array.isArray(p.accountIds) ? p.accountIds.filter((id) => typeof id === 'string') : [],
          copilotOpen: p.copilotOpen !== false,
        };
      },
    },
  ),
);

/** The active date range for the current mode, or null (= full statement). */
export function effectiveDateRange(
  state: {
    dateMode: DateMode;
    customRange: { from: string; to: string };
  },
  monthFilter?: string | null,
): DateRange | null {
  if (state.dateMode === 'custom') {
    const { from, to } = state.customRange;
    if (!from || !to || from > to) return null;
    return { from, to };
  }
  if (monthFilter) {
    const [yStr, mStr] = monthFilter.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return null;
    const from = `${yStr}-${mStr}-01`;
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const to = `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`;
    return { from, to };
  }
  return null;
}

function useActiveRange(): DateRange | null {
  const dateMode = useDashboardStore((state) => state.dateMode);
  const customRange = useDashboardStore((state) => state.customRange);
  const monthFilter = useDashboardStore((state) => state.monthFilter);
  return effectiveDateRange({ dateMode, customRange }, monthFilter);
}

/** The account filter, minus accounts that no longer exist (deleted, or
 * another sign-in). Empty = every account. */
export function useAccountScope(): string[] {
  const chosen = useDashboardStore((state) => state.accountIds);
  const accounts = useAppStore((state) => state.accounts);
  return useMemo(() => {
    const known = new Set(accounts.map((a) => a.id));
    const kept = chosen.filter((id) => known.has(id));
    // Every account picked is the same as none.
    return kept.length === accounts.length ? [] : kept;
  }, [chosen, accounts]);
}

/** Store rows in the chosen accounts (all dates). What the ledger starts from. */
export function useScopedTransactions(): Transaction[] {
  const transactions = useAppStore((state) => state.transactions);
  const scope = useAccountScope();
  return useMemo(() => inAccounts(transactions, scope), [transactions, scope]);
}

/** Rows as the totals count them (settlements applied across every account,
 * then narrowed to the chosen accounts), all dates. */
export function useCountedRows(): Transaction[] {
  const transactions = useAppStore((state) => state.transactions);
  const scope = useAccountScope();
  return useMemo(() => inAccounts(countedRows(transactions), scope), [transactions, scope]);
}

/** Store rows narrowed to the active date range, as the totals count them:
 * settled rows (money passed through you) drop out or keep only their
 * uncovered part. What the overview's figures and charts read. Subscribes
 * to BOTH stores so a chat correction (app store) or a date change
 * (dashboard store) re-renders live, no reload. */
export function useDateFilteredRows(): Transaction[] {
  const range = useActiveRange();
  const counted = useCountedRows();
  return dateFilteredRows(counted, range);
}

/**
 * The rows of the period before the active one, for "vs August" figures, and
 * what to call it. Null with no range picked (a whole statement has nothing
 * before it to compare to) or when the data doesn't reach back that far.
 * Same windows as the pace chart and the KPI note, from `comparisonWindows`.
 */
export function useBaselineRows(): { rows: Transaction[]; label: string } | null {
  const transactions = useAppStore((state) => state.transactions);
  const counted = useCountedRows();
  const range = useActiveRange();
  const from = range?.from;
  const to = range?.to;
  return useMemo(() => {
    if (!from || !to) return null;
    const windows = comparisonWindows(transactions, { from, to });
    if (!windows?.baselineWindow) return null;
    const { baselineWindow, baselineKind } = windows;
    return {
      rows: dateFilteredRows(counted, baselineWindow),
      label:
        baselineKind === 'month'
          ? MONTHS[Number(baselineWindow.from.slice(5, 7)) - 1]!
          : `the ${Math.round((Date.parse(baselineWindow.to) - Date.parse(baselineWindow.from)) / 86400000) + 1} days before`,
    };
  }, [transactions, counted, from, to]);
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Spending in the active range that someone else covered (settlements). */
export function useSettledSpend(): number {
  const transactions = useAppStore((state) => state.transactions);
  const scope = useAccountScope();
  const range = useActiveRange();
  const from = range?.from;
  const to = range?.to;
  return useMemo(
    () =>
      settledSpend(
        dateFilteredRows(inAccounts(transactions, scope), from && to ? { from, to } : null),
        transactions,
      ),
    [transactions, scope, from, to],
  );
}
