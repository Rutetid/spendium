'use client';

import { MessageSquareText, PanelRightClose, ReceiptText, SquarePen, X } from 'lucide-react';
import { useEffect } from 'react';
import { cn } from 'cn';
import { ChatPanel } from '@/components/chat-panel';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useChatStore } from '@/store/use-chat-store';
import { useSidePanelStore } from '@/store/use-side-panel-store';
import { useTableStore } from '@/store/use-table-store';

export const DOCK_WIDTH = 380;

/**
 * The copilot lives in ONE element (so there is one chat instance, one
 * request in flight, one scroll position) that changes form by breakpoint:
 *
 * - desktop: a 380px dock pinned to the right edge, sliding on X
 * - mobile:  a bottom sheet at 88dvh, sliding on Y over a dimmed page
 *
 * Both are pure translate transitions on the compositor, using the drawer
 * curve: open 400ms, close 300ms (exits faster than enters). When closed the
 * panel is `inert`, so it can't be tabbed into or read out.
 */
export function CopilotPanel({
  isDesktop,
  dockOpen,
  sheetOpen,
  onCloseDock,
  onCloseSheet,
}: {
  isDesktop: boolean;
  dockOpen: boolean;
  sheetOpen: boolean;
  onCloseDock: () => void;
  onCloseSheet: () => void;
}) {
  const visible = isDesktop ? dockOpen : sheetOpen;
  // Desktop only: with a transaction open, the dock has two tabs.
  const hasTransaction = useTableStore((s) => s.expandedId !== null) && isDesktop;
  const tab = useSidePanelStore((s) => s.tab);
  const showTransaction = hasTransaction && tab === 'transaction';
  const setSlot = useSidePanelStore((s) => s.setSlot);

  // Sheet: Escape closes, and the page behind doesn't scroll.
  useEffect(() => {
    if (isDesktop || !sheetOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseSheet();
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [isDesktop, sheetOpen, onCloseSheet]);

  return (
    <>
      {/* Mobile scrim */}
      <div
        aria-hidden
        onClick={onCloseSheet}
        className={cn(
          'fixed inset-0 z-40 bg-black/50 transition-opacity duration-350 lg:hidden',
          sheetOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      />
      <aside
        aria-label="Copilot"
        inert={!visible}
        data-sheet={sheetOpen ? 'open' : 'closed'}
        data-dock={dockOpen ? 'open' : 'closed'}
        className={cn(
          'fixed z-50 flex flex-col bg-surface',
          'transition-[translate] duration-350 ease-drawer will-change-transform motion-reduce:transition-none',
          'data-[sheet=open]:duration-400 lg:data-[dock=open]:duration-400',
          // mobile: bottom sheet
          'inset-x-0 bottom-0 h-[88dvh] rounded-t-[14px] border-t border-border-strong shadow-(--shadow-float)',
          'data-[sheet=closed]:translate-y-full',
          // desktop: right dock
          'lg:inset-x-auto lg:top-0 lg:right-0 lg:h-dvh lg:w-[380px] lg:rounded-none lg:border-t-0 lg:border-l lg:border-border lg:shadow-none',
          'lg:data-[sheet=closed]:translate-y-0 lg:data-[dock=closed]:translate-x-full',
        )}
      >
        {/* Grabber (mobile only) */}
        <div className="flex justify-center pt-2 lg:hidden" aria-hidden>
          <span className="h-1 w-9 rounded-full bg-border-strong" />
        </div>

        {hasTransaction ? (
          <PanelTabs onClose={onCloseDock} />
        ) : (
          <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-4 lg:h-16">
            <div className="min-w-0 flex-1">
              <h2 className="text-[14px] font-medium leading-tight">Copilot</h2>
              <p className="truncate text-[12px] text-muted-foreground">
                Ask about your spending, or correct a category
              </p>
            </div>
            <NewChatButton />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close copilot"
              onClick={isDesktop ? onCloseDock : onCloseSheet}
              className="text-muted-foreground"
            >
              {isDesktop ? <PanelRightClose strokeWidth={1.6} /> : <X strokeWidth={1.6} />}
            </Button>
          </header>
        )}

        {/* The ledger portals the open transaction in here (desktop). The
            chat stays mounted underneath so its thread and draft survive. */}
        <div ref={setSlot} className={cn('min-h-0 flex-1 flex-col', showTransaction ? 'flex' : 'hidden')} />
        <ChatPanel className={cn('flex-1', showTransaction && 'hidden')} />
      </aside>
    </>
  );
}

/** Transaction | Copilot: one panel, two things, never stacked. */
function PanelTabs({ onClose }: { onClose: () => void }) {
  const tab = useSidePanelStore((s) => s.tab);
  const setTab = useSidePanelStore((s) => s.setTab);
  const label = useSidePanelStore((s) => s.label);
  const closeTransaction = useTableStore((s) => s.setExpanded);
  const tabClass = (active: boolean) =>
    cn(
      'pressable inline-flex h-8 min-w-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-3.5 [&_svg]:shrink-0',
      active ? 'bg-raised text-foreground' : 'text-muted-foreground hover:bg-raised/60 hover:text-foreground',
    );
  return (
    <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-3 lg:h-16">
      <div role="tablist" aria-label="Side panel" className="flex min-w-0 flex-1 items-center gap-1">
        <span className={cn(tabClass(tab === 'transaction'), 'max-w-[190px] pr-1')}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'transaction'}
            onClick={() => setTab('transaction')}
            className="inline-flex min-w-0 items-center gap-1.5 outline-none"
          >
            <ReceiptText strokeWidth={1.6} />
            <span className="truncate">{label ?? 'Transaction'}</span>
          </button>
          <button
            type="button"
            aria-label="Close transaction"
            onClick={() => closeTransaction(null)}
            className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-border-strong hover:text-foreground"
          >
            <X className="size-3" strokeWidth={2} />
          </button>
        </span>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'copilot'}
          onClick={() => setTab('copilot')}
          className={tabClass(tab === 'copilot')}
        >
          <MessageSquareText strokeWidth={1.6} />
          Copilot
        </button>
      </div>
      {tab === 'copilot' && <NewChatButton />}
      <Button variant="ghost" size="icon-sm" aria-label="Close panel" onClick={onClose} className="text-muted-foreground">
        <PanelRightClose strokeWidth={1.6} />
      </Button>
    </header>
  );
}

/** Starts a fresh conversation (clears local history and the query scope;
 * saved rules are untouched). */
function NewChatButton() {
  const hasMessages = useChatStore((s) => s.messages.length > 0);
  const clear = useChatStore((s) => s.clear);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="New conversation"
            disabled={!hasMessages}
            onClick={clear}
            className="text-muted-foreground"
          />
        }
      >
        <SquarePen strokeWidth={1.6} />
      </TooltipTrigger>
      <TooltipContent>New conversation</TooltipContent>
    </Tooltip>
  );
}
