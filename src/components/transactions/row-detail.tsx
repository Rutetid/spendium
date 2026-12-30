'use client';

import { ChevronDown, ChevronUp, Handshake, MessageSquareText, Split, Trash, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from 'cn';
import { AccountDot } from '@/components/accounts/account-chip';
import { Money } from '@/components/money';
import { Button } from '@/components/ui/button';
import { Sheet, SheetClose, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { DESKTOP_QUERY, useMediaQuery } from '@/hooks/use-media-query';
import { useTransactionEdits } from '@/hooks/use-transaction-edits';
import { useUploads } from '@/hooks/use-uploads';
import { askAboutRowPrompt } from '@/lib/copilot-prompts';
import { deleteWithUndo } from '@/lib/delete-with-undo';
import { formatDay, formatInr } from '@/lib/format';
import { sourceParts } from '@/lib/source-label';
import type { TableRow } from '@/lib/table-filters';
import { useAppStore } from '@/store/use-app-store';
import { useChatStore } from '@/store/use-chat-store';
import { useSidePanelStore } from '@/store/use-side-panel-store';
import { useTableStore } from '@/store/use-table-store';
import { SettleWith } from './settle-with';
import { OwedDetail, SettlementDetail, SettleStatusChip } from './settlement-bits';
import { TransferStrip } from './source-detail';

type Panel = 'owe' | 'settle' | null;

/**
 * One transaction. On desktop it's a tab in the right-hand panel, beside
 * the copilot's tab (portalled into the shell's slot), so the two never
 * stack and the ledger never shifts. On phones it's a bottom sheet. Clicking
 * another row swaps what it shows; ↑/↓ step through the list; Esc closes.
 */
export function TransactionDrawer({
  rows,
  renderCategory,
}: {
  rows: readonly TableRow[];
  /** The ledger's own category picker, so both behave the same. */
  renderCategory: (row: TableRow) => ReactNode;
}) {
  const openId = useTableStore((s) => s.expandedId);
  const setOpenId = useTableStore((s) => s.setExpanded);
  const isDesktop = useMediaQuery(DESKTOP_QUERY, true);
  const slot = useSidePanelStore((s) => s.slot);
  const tab = useSidePanelStore((s) => s.tab);
  const setLabel = useSidePanelStore((s) => s.setLabel);
  const index = openId ? rows.findIndex((r) => r.id === openId) : -1;
  const row = index >= 0 ? rows[index] : undefined;
  // Keep the last row on screen while the sheet slides out.
  const [shown, setShown] = useState<TableRow | undefined>(row);
  if (row && row !== shown) setShown(row);

  // The panel's tab is named after the open transaction.
  useEffect(() => setLabel(row?.vendor ?? null), [row?.vendor, setLabel]);
  // Leaving the ledger closes the transaction (and its tab).
  useEffect(() => () => setOpenId(null), [setOpenId]);

  const step = (by: number) => {
    const next = rows[index + by];
    if (!next) return;
    setOpenId(next.id);
    document.querySelector(`[data-row-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
  };

  const keysLive = !!row && (!isDesktop || tab === 'transaction');
  useEffect(() => {
    if (!keysLive) return;
    const onKey = (event: KeyboardEvent) => {
      const el = event.target as HTMLElement;
      if (el.closest('input,textarea,[role=listbox],[role=menu],[role=dialog]:not([data-slot=sheet-content])')) return;
      if (event.key === 'ArrowDown' || event.key === 'j') step(1);
      else if (event.key === 'ArrowUp' || event.key === 'k') step(-1);
      else if (event.key === 'Escape' && isDesktop) setOpenId(null);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const body = (inDock: boolean) =>
    shown && (
      <DrawerBody
        key={shown.id}
        row={shown}
        inDock={inDock}
        category={renderCategory(shown)}
        onPrev={index > 0 ? () => step(-1) : undefined}
        onNext={index >= 0 && index < rows.length - 1 ? () => step(1) : undefined}
      />
    );

  if (isDesktop) return row && slot ? createPortal(body(true), slot) : null;

  return (
    <Sheet open={!!row} onOpenChange={(open) => !open && setOpenId(null)}>
      <SheetContent>{body(false)}</SheetContent>
    </Sheet>
  );
}

function DrawerBody({
  row,
  inDock,
  category,
  onPrev,
  onNext,
}: {
  row: TableRow;
  /** In the desktop panel (whose tab closes it) rather than a sheet. */
  inDock: boolean;
  category: ReactNode;
  onPrev?: () => void;
  onNext?: () => void;
}) {
  const setPendingPrompt = useChatStore((s) => s.setPendingPrompt);
  const closeDrawer = useTableStore((s) => s.setExpanded);
  const setTab = useSidePanelStore((s) => s.setTab);
  const [panel, setPanel] = useState<Panel>(null);
  const toggle = (next: Exclude<Panel, null>) => setPanel((p) => (p === next ? null : next));

  const canSettle = !row.settlementId && !row.transferId;
  const canOwe = row.type === 'debit' && !(row.owedAmount ?? 0) && !row.settlementId && !row.transferId;
  const showCategory = !(row.settlementId && !row.owedAmount);

  return (
    <>
      <div className={cn('relative shrink-0 border-b border-border px-5 pr-24', inDock ? 'py-3.5' : 'pt-4 pb-4 lg:pt-5')}>
        {inDock ? (
          <h2 className="truncate font-heading text-[17px] leading-tight font-medium">{row.vendor}</h2>
        ) : (
          <SheetTitle className="truncate text-[19px]">{row.vendor}</SheetTitle>
        )}
        <p className="mt-1 flex items-center gap-2 text-[13px] text-muted-foreground">
          <span className="tabular-nums">{formatDay(row.date)}</span>
          <span aria-hidden>·</span>
          <span>{row.type === 'debit' ? 'Money out' : 'Money in'}</span>
        </p>
        <div className={cn('absolute right-3 flex', inDock ? 'top-3.5' : 'top-3 right-12 lg:top-4')}>
          <Button variant="ghost" size="icon-sm" aria-label="Previous transaction" title="Previous (↑)" disabled={!onPrev} onClick={onPrev} className="text-muted-foreground">
            <ChevronUp strokeWidth={1.6} />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Next transaction" title="Next (↓)" disabled={!onNext} onClick={onNext} className="text-muted-foreground">
            <ChevronDown strokeWidth={1.6} />
          </Button>
        </div>
        {!inDock && <SheetClose />}
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="space-y-6 px-5 py-5">
          <div className="flex items-end justify-between gap-3">
            <Money amount={row.amount} type={row.type} className="figure text-[34px] leading-none" />
            <SettleStatusChip row={row} />
          </div>

          {showCategory && (
            <Section title="Category">
              <div className="rounded-md border border-border bg-background [&>button]:h-auto [&>button]:min-h-10 [&>button]:py-1.5">
                {category}
              </div>
            </Section>
          )}

          <Section title="Split or settle">
            <div className="space-y-2">
              <OwedDetail
                txn={row}
                open={panel === 'owe'}
                onOpenChange={(open) => setPanel(open ? 'owe' : null)}
                onLinkRepayment={() => setPanel('settle')}
              />
              <SettlementDetail txn={row} />
              <TransferStrip txn={row} />
              {(canOwe || canSettle) && (
                <div className="grid grid-cols-2 gap-2">
                  {canOwe && (
                    <Choice
                      icon={<Split />}
                      title="Split it"
                      hint="Someone owes you part of this"
                      active={panel === 'owe'}
                      onClick={() => toggle('owe')}
                    />
                  )}
                  {canSettle && (
                    <Choice
                      icon={<Handshake />}
                      title={row.type === 'debit' ? 'Paid back by…' : 'Paid for…'}
                      hint={row.type === 'debit' ? 'Link the money that came in' : 'Link the payments it covered'}
                      active={panel === 'settle'}
                      onClick={() => toggle('settle')}
                    />
                  )}
                </div>
              )}
              {panel === 'settle' && <SettleWith txn={row} onDone={() => setPanel(null)} />}
              {!canOwe && !canSettle && !row.settlementId && !row.transferId && !row.owedAmount && (
                <p className="text-[12.5px] text-muted-foreground">Nothing to split or settle here.</p>
              )}
            </div>
          </Section>

          <NoteAndTags row={row} />

          <Section title="Details">
            <Details row={row} />
          </Section>
        </div>
      </div>

      <footer className="flex shrink-0 items-center gap-2 border-t border-border px-5 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <Button variant="outline" size="sm" className="border-border bg-surface" onClick={() => {
            // Desktop: flip the panel to its Copilot tab (this one stays a
            // click away). Phones: both are bottom sheets, so step aside.
            if (inDock) setTab('copilot');
            else closeDrawer(null);
            setPendingPrompt(askAboutRowPrompt(row));
          }}
        >
          <MessageSquareText strokeWidth={1.6} />
          Ask the copilot
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto text-muted-foreground hover:text-negative"
          onClick={() => deleteWithUndo({ ids: [row.id], title: `${formatInr(row.amount)} transaction deleted` })}
        >
          <Trash strokeWidth={1.6} />
          Delete
        </Button>
      </footer>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[12px] font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Choice({
  icon,
  title,
  hint,
  active,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={active}
      onClick={onClick}
      className={cn(
        'pressable flex flex-col items-start gap-1 rounded-md border border-border bg-background/50 px-3 py-2.5 text-left transition-colors hover:border-border-strong hover:bg-raised/60 [&_svg]:size-4 [&_svg]:stroke-[1.6]',
        active && 'border-border-strong bg-raised',
      )}
    >
      <span className="flex items-center gap-2 text-[13px] font-medium">
        <span className="text-muted-foreground">{icon}</span>
        {title}
      </span>
      <span className="text-[12px] leading-snug text-muted-foreground">{hint}</span>
    </button>
  );
}

function NoteAndTags({ row }: { row: TableRow }) {
  const edit = useTransactionEdits();
  const [note, setNote] = useState(row.userNotes ?? '');
  const [tagDraft, setTagDraft] = useState('');

  const saveNote = () => {
    const next = note.trim();
    if (next === (row.userNotes ?? '')) return;
    edit.mutate({
      body: { ids: [row.id], userNotes: next === '' ? null : next },
      message: next === '' ? 'Note removed' : 'Note saved',
      undoable: false,
    });
  };
  const setTags = (tags: string[]) => edit.mutate({ body: { ids: [row.id], tags }, message: '', undoable: false });
  const addTag = () => {
    const tag = tagDraft.trim().replace(/,$/, '').trim();
    setTagDraft('');
    const exists = row.tags.some((t) => t.toLowerCase() === tag.toLowerCase());
    if (!tag || exists || row.tags.length >= 12) return;
    setTags([...row.tags, tag]);
  };

  return (
    <>
      <Section title="Note">
        <textarea
          aria-label="Note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          onBlur={saveNote}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          maxLength={500}
          rows={1}
          placeholder="Add a note, e.g. “split with Riya”"
          className="field-sizing-content min-h-9 w-full resize-none rounded-md border border-border bg-background px-3 py-2 text-[13px] outline-none placeholder:text-subtle focus:border-border-strong"
        />
      </Section>
      <Section title="Tags">
        <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-border bg-background px-1.5 py-1.5 focus-within:border-border-strong">
          {row.tags.map((tag) => (
            <span key={tag} className="inline-flex h-6 items-center gap-1 rounded-full bg-raised pr-1 pl-2.5 text-[12px]">
              {tag}
              <button
                type="button"
                aria-label={`Remove tag ${tag}`}
                onClick={() => setTags(row.tags.filter((t) => t !== tag))}
                className="grid size-4 place-items-center rounded-full text-muted-foreground hover:bg-border-strong hover:text-foreground"
              >
                <X className="size-3" strokeWidth={2} />
              </button>
            </span>
          ))}
          <input
            aria-label="Add a tag"
            value={tagDraft}
            onChange={(event) => setTagDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ',') {
                event.preventDefault();
                addTag();
              } else if (event.key === 'Backspace' && tagDraft === '' && row.tags.length > 0) {
                setTags(row.tags.slice(0, -1));
              }
            }}
            onBlur={addTag}
            maxLength={32}
            placeholder={row.tags.length === 0 ? 'trip, college…' : 'Add tag'}
            className="h-6 min-w-20 flex-1 bg-transparent px-1 text-[13px] outline-none placeholder:text-subtle"
          />
        </div>
      </Section>
    </>
  );
}

/** Where it came from, so it can be checked against the PDF. */
function Details({ row }: { row: TableRow }) {
  const accounts = useAppStore((s) => s.accounts);
  const uploads = useUploads();
  const parts = useMemo(() => sourceParts(row, accounts, uploads.data), [row, accounts, uploads.data]);
  return (
    <dl className="divide-y divide-border/70 rounded-md border border-border text-[13px]">
      <DetailRow label="Account">
        <span className="inline-flex items-center gap-2">
          <AccountDot accountId={row.accountId} className="size-2" />
          {parts.account}
        </span>
      </DetailRow>
      {parts.statement && <DetailRow label="Statement">{parts.statement.replace(/^Statement /, '')}</DetailRow>}
      {parts.page && <DetailRow label="Page">{parts.page.replace(/^page /, '')}</DetailRow>}
      <DetailRow label="Narration" stacked>
        <span className="font-mono text-[12px] break-all text-foreground/85 select-text">{row.particulars}</span>
      </DetailRow>
    </dl>
  );
}

function DetailRow({ label, stacked, children }: { label: string; stacked?: boolean; children: ReactNode }) {
  return (
    <div className={cn('px-3 py-2.5', stacked ? 'space-y-1' : 'flex items-center justify-between gap-4')}>
      <dt className="shrink-0 text-[12px] text-muted-foreground">{label}</dt>
      <dd className={cn('min-w-0', !stacked && 'text-right')}>{children}</dd>
    </div>
  );
}
