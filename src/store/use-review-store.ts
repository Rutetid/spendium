import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Review-session state, not persisted: skips last until the next visit, so
 * "skip" means "not now", never "never". */
interface ReviewState {
  skipped: ReadonlySet<string>;
  /** Keyed by VendorGroup.key (vendor and direction). */
  skip: (key: string) => void;
  unskipAll: () => void;
  bannerDismissed: boolean;
  dismissBanner: () => void;
  /** Most questions seen at once this session: the "x of y answered" total,
   * so it holds still while you answer (a new upload can only raise it). */
  progressBase: number;
  noteRemaining: (remaining: number) => void;
}

export const useReviewStore = create<ReviewState>()((set) => ({
  progressBase: 0,
  noteRemaining: (remaining) =>
    set((s) => (remaining > s.progressBase ? { progressBase: remaining } : s)),
  skipped: new Set(),
  skip: (key) => set((s) => ({ skipped: new Set(s.skipped).add(key) })),
  unskipAll: () => set({ skipped: new Set() }),
  bannerDismissed: false,
  dismissBanner: () => set({ bannerDismissed: true }),
}));

/** Settlement suggestions the user said no to (by credit id). Persisted: a
 * "these aren't related" answer should not come back every visit. */
interface SettlementDismissals {
  dismissed: string[];
  dismiss: (creditId: string) => void;
}

export const useSettlementDismissals = create<SettlementDismissals>()(
  persist(
    (set) => ({
      dismissed: [],
      dismiss: (creditId) => set((s) => ({ dismissed: [...s.dismissed, creditId].slice(-500) })),
    }),
    { name: 'spendium-settlement-dismissed' },
  ),
);

/** Rows the user said "not a move between my accounts" to. Persisted, like
 * settlement dismissals. */
interface TransferDismissals {
  dismissed: string[];
  dismiss: (rowIds: string[]) => void;
}

export const useTransferDismissals = create<TransferDismissals>()(
  persist(
    (set) => ({
      dismissed: [],
      dismiss: (rowIds) => set((s) => ({ dismissed: [...s.dismissed, ...rowIds].slice(-1000) })),
    }),
    { name: 'spendium-transfer-dismissed' },
  ),
);
