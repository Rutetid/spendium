import { create } from 'zustand';
import type { Rule, Transaction } from '@/db/schema';
import type { AccountSummary } from '@/lib/accounts';
import { setCustomCategories as setCategoryLookups, type CustomCategory } from '@/lib/categories';

/** A row taken out of the store, with where it was. */
export interface RemovedRow {
  index: number;
  row: Transaction;
}

interface AppState {
  transactions: Transaction[];
  rules: Rule[];
  /** The user's bank accounts, oldest first. */
  accounts: AccountSummary[];
  /** True once the server rows have been written in (StoreHydrator). Lets
   * screens show skeletons instead of a misleading empty state on first paint. */
  hydrated: boolean;
  /** Categories the user made, oldest first. */
  customCategories: CustomCategory[];
  setCustomCategories: (list: CustomCategory[]) => void;
  hydrate: (
    transactions: Transaction[],
    rules: Rule[],
    accounts: AccountSummary[],
    customCategories: CustomCategory[],
  ) => void;
  /** Insert or replace by id (an upload may create or update one). */
  upsertAccount: (account: AccountSummary) => void;
  /** An account and its rows leave the store (deleted). */
  removeAccount: (id: string) => void;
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
  /** Take rows out; returns them with their positions, for restoreTransactions. */
  removeTransactions: (ids: Iterable<string>) => RemovedRow[];
  /** Put removed rows back where they were (an undone delete). */
  restoreTransactions: (removed: RemovedRow[]) => void;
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
  accounts: [],
  hydrated: false,
  customCategories: [],
  // The color/base lookups in lib/categories read the same list; set them first
  // so the render this triggers already sees the new names.
  setCustomCategories: (customCategories) => {
    setCategoryLookups(customCategories);
    set({ customCategories });
  },
  hydrate: (transactions, rules, accounts, customCategories) => {
    setCategoryLookups(customCategories);
    set({ transactions, rules, accounts, customCategories, hydrated: true });
  },
  upsertAccount: (account) =>
    set((state) => ({
      accounts: state.accounts.some((a) => a.id === account.id)
        ? state.accounts.map((a) => (a.id === account.id ? account : a))
        : [...state.accounts, account],
    })),
  removeAccount: (id) =>
    set((state) => ({
      accounts: state.accounts.filter((a) => a.id !== id),
      transactions: state.transactions.filter((t) => t.accountId !== id),
    })),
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
  removeTransactions: (ids) => {
    const drop = new Set(ids);
    const removed: RemovedRow[] = [];
    set((state) => {
      const kept: Transaction[] = [];
      state.transactions.forEach((row, index) => {
        if (drop.has(row.id)) removed.push({ index, row });
        else kept.push(row);
      });
      return { transactions: kept };
    });
    return removed;
  },
  restoreTransactions: (removed) =>
    set((state) => {
      const present = new Set(state.transactions.map((t) => t.id));
      const next = [...state.transactions];
      // Ascending original index: each insert lands where it used to be.
      for (const { index, row } of [...removed].sort((a, b) => a.index - b.index)) {
        if (!present.has(row.id)) next.splice(Math.min(index, next.length), 0, row);
      }
      return { transactions: next };
    }),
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
  reset: () => {
    setCategoryLookups([]);
    set({ transactions: [], rules: [], accounts: [], customCategories: [] });
  },
}));
