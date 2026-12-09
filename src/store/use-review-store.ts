import { create } from 'zustand';

/** Review-session state, not persisted: skips last until the next visit, so
 * "skip" means "not now", never "never". */
interface ReviewState {
  skipped: ReadonlySet<string>;
  skip: (pattern: string) => void;
  unskipAll: () => void;
  bannerDismissed: boolean;
  dismissBanner: () => void;
}

export const useReviewStore = create<ReviewState>()((set) => ({
  skipped: new Set(),
  skip: (pattern) => set((s) => ({ skipped: new Set(s.skipped).add(pattern) })),
  unskipAll: () => set({ skipped: new Set() }),
  bannerDismissed: false,
  dismissBanner: () => set({ bannerDismissed: true }),
}));
