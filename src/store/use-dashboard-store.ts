import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Transaction } from '@/db/schema';
import {
  dateFilteredRows,
  type DateRange,
} from '@/lib/dashboard';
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
  setView: (view: DashboardView) => void;
  setDateMode: (mode: DateMode) => void;
  setCustomDate: (bound: 'from' | 'to', value: string) => void;
}

export const useDashboardStore = create<DashboardState>()(
  persist(
    (set) => ({
      view: 'all',
      dateMode: 'full',
      customRange: { from: '', to: '' },
      setView: (view) => set({ view }),
      setDateMode: (dateMode) => set({ dateMode }),
      setCustomDate: (bound, value) =>
        set((state) => ({
          customRange: { ...state.customRange, [bound]: value },
        })),
    }),
    {
      name: 'spendium-dashboard',
      partialize: (state) => ({
        view: state.view,
        dateMode: state.dateMode,
        customRange: state.customRange,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<DashboardState>;
        return {
          ...current,
          view: p.view === 'review' ? 'review' : 'all',
          dateMode: p.dateMode === 'custom' ? 'custom' : 'full',
          customRange: p.customRange ?? current.customRange,
        };
      },
    },
  ),
);

/** The active date range for the current mode, or null (= full statement). */
export function effectiveDateRange(state: {
  dateMode: DateMode;
  customRange: { from: string; to: string };
}): DateRange | null {
  if (state.dateMode === 'custom') {
    const { from, to } = state.customRange;
    if (!from || !to || from > to) return null;
    return { from, to };
  }
  return null;
}

/** Store rows narrowed to the active date range — what hero/charts/table
 * read. Subscribes to BOTH stores so a chat correction (app store) or a date
 * change (dashboard store) re-renders live, no reload. */
export function useDateFilteredRows(): Transaction[] {
  const transactions = useAppStore((state) => state.transactions);
  const dateMode = useDashboardStore((state) => state.dateMode);
  const customRange = useDashboardStore((state) => state.customRange);
  const range = effectiveDateRange({ dateMode, customRange });
  return dateFilteredRows(transactions, range);
}
