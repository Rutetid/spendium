import { create } from 'zustand';
import type { Rule, Transaction } from '@/db/schema';

interface AppState {
  transactions: Transaction[];
  rules: Rule[];
  /** True once the server rows have been written in (StoreHydrator). Lets
   * screens show skeletons instead of a misleading empty state on first paint. */
  hydrated: boolean;
  hydrate: (transactions: Transaction[], rules: Rule[]) => void;
  /** Merge server-returned rows into the array in place (keeps order). */
  applyRows: (rows: Transaction[]) => void;
  /** Rows changed by the last mutation, for the brass "just changed" wash.
   * `at` makes repeated changes to the same rows re-trigger it. */
  changed: { ids: ReadonlySet<string>; at: number } | null;
  markChanged: (ids: Iterable<string>) => void;
  setTransactions: (transactions: Transaction[]) => void;
  /** Add a new statement's rows (replacing any with the same id). */
  addTransactions: (rows: Transaction[]) => void;
  updateTransaction: (id: string, patch: Partial<Transaction>) => void;
  removeTransaction: (id: string) => void;
  setRules: (rules: Rule[]) => void;
  addRule: (rule: Rule) => void;
  /** Insert or replace by id (a rule saved from Review may already exist). */
  upsertRule: (rule: Rule) => void;
  removeRule: (id: string) => void;
  reset: () => void;
}

export const useAppStore = create<AppState>()((set) => ({
  transactions: [],
  rules: [],
  hydrated: false,
  hydrate: (transactions, rules) => set({ transactions, rules, hydrated: true }),
  applyRows: (rows) =>
    set((state) => {
      const byId = new Map(rows.map((row) => [row.id, row]));
      return {
        transactions: state.transactions.map((txn) => byId.get(txn.id) ?? txn),
      };
    }),
  changed: null,
  markChanged: (ids) => {
    const set_ = new Set(ids);
    if (set_.size > 0) set({ changed: { ids: set_, at: Date.now() } });
  },
  setTransactions: (transactions) => set({ transactions }),
  addTransactions: (rows) =>
    set((state) => {
      const incoming = new Set(rows.map((row) => row.id));
      return {
        transactions: [...state.transactions.filter((txn) => !incoming.has(txn.id)), ...rows],
      };
    }),
  updateTransaction: (id, patch) =>
    set((state) => ({
      transactions: state.transactions.map((txn) =>
        txn.id === id ? { ...txn, ...patch } : txn,
      ),
    })),
  removeTransaction: (id) =>
    set((state) => ({
      transactions: state.transactions.filter((txn) => txn.id !== id),
    })),
  setRules: (rules) => set({ rules }),
  addRule: (rule) =>
    set((state) => ({ rules: [...state.rules, rule] })),
  upsertRule: (rule) =>
    set((state) => ({
      rules: state.rules.some((r) => r.id === rule.id)
        ? state.rules.map((r) => (r.id === rule.id ? rule : r))
        : [...state.rules, rule],
    })),
  removeRule: (id) =>
    set((state) => ({ rules: state.rules.filter((rule) => rule.id !== id) })),
  reset: () => set({ transactions: [], rules: [] }),
}));
