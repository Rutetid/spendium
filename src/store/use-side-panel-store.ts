import { create } from 'zustand';

/**
 * The desktop right-hand panel holds two things in one place: the copilot,
 * and the transaction open in the ledger. `slot` is the element the ledger
 * portals its transaction view into (the ledger owns the rows and pickers;
 * the shell owns the panel). `label` names the open transaction's tab.
 */
interface SidePanelState {
  tab: 'transaction' | 'copilot';
  slot: HTMLElement | null;
  label: string | null;
  setTab: (tab: SidePanelState['tab']) => void;
  setSlot: (slot: HTMLElement | null) => void;
  setLabel: (label: string | null) => void;
}

export const useSidePanelStore = create<SidePanelState>()((set) => ({
  tab: 'copilot',
  slot: null,
  label: null,
  setTab: (tab) => set({ tab }),
  setSlot: (slot) => set({ slot }),
  setLabel: (label) => set({ label }),
}));
