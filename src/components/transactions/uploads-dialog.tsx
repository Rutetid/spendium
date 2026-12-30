'use client';

import { useQueryClient } from '@tanstack/react-query';
import { FileText, Files, Pencil, Trash } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { AccountDot } from '@/components/accounts/account-chip';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import type { Transaction } from '@/db/schema';
import { useUploads, type Upload } from '@/hooks/use-uploads';
import { accountLabel, MAX_ACCOUNT_NAME_LENGTH, type AccountSummary } from '@/lib/accounts';
import { countLabel, deleteWithUndo } from '@/lib/delete-with-undo';
import { formatDay, formatFullDay } from '@/lib/format';
import { notify } from '@/lib/toast';
import { useAppStore } from '@/store/use-app-store';
import { ConfirmDelete } from './confirm-delete';

/** Rows per upload from the live store, so a delete shows at once. */
function useUploadGroups() {
  const transactions = useAppStore((s) => s.transactions);
  return useMemo(() => {
    const groups = new Map<string, { ids: string[]; first: string; last: string }>();
    for (const t of transactions) {
      const g = groups.get(t.statementId);
      if (!g) groups.set(t.statementId, { ids: [t.id], first: t.date, last: t.date });
      else {
        g.ids.push(t.id);
        if (t.date < g.first) g.first = t.date;
        if (t.date > g.last) g.last = t.date;
      }
    }
    return groups;
  }, [transactions]);
}

function uploadedLabel(iso: string): string {
  const d = new Date(iso);
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return `${formatFullDay(day)}, ${time}`;
}

async function sendJson<T>(url: string, method: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? 'Something went wrong. Try again.');
  return json as T;
}

type Confirm =
  | { kind: 'upload'; id: string; ids: string[]; label: string }
  | { kind: 'account'; account: AccountSummary; ids: string[] }
  | { kind: 'all' };

/**
 * Your accounts and what was uploaded into each, newest first: rename an
 * account, move an upload filed under the wrong one, delete one statement's
 * rows (the fix for an upload done twice), a whole account, or everything.
 * Uploads stay listed only while they still have rows.
 */
export function UploadsDialog() {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const queryClient = useQueryClient();
  const groups = useUploadGroups();
  const accounts = useAppStore((s) => s.accounts);
  const transactions = useAppStore((s) => s.transactions);
  const allIds = useMemo(() => transactions.map((t) => t.id), [transactions]);
  const uploads = useUploads(open);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['uploads'] });

  const listed = (uploads.data ?? []).filter((u) => groups.has(u.id));
  const byAccount = (id: string) => listed.filter((u) => u.accountId === id);
  const rowsOf = (accountId: string) => transactions.filter((t) => t.accountId === accountId).map((t) => t.id);
  const many = accounts.length > 1;

  const move = async (upload: Upload, to: AccountSummary, from: AccountSummary | undefined) => {
    try {
      const result = await sendJson<{ transactions: Transaction[]; duplicates: number }>(
        `/api/statements/${upload.id}`,
        'PATCH',
        { accountId: to.id },
      );
      const app = useAppStore.getState();
      app.applyRows(result.transactions);
      app.markChanged(result.transactions.map((t) => t.id));
      void refresh();
      notify(`Moved to ${accountLabel(to)}`, {
        description:
          result.duplicates > 0
            ? `${countLabel(result.duplicates)} look like ones already in ${accountLabel(to)}. Delete this upload if it was uploaded twice.`
            : undefined,
        undo: from
          ? async () => {
              try {
                const back = await sendJson<{ transactions: Transaction[] }>(`/api/statements/${upload.id}`, 'PATCH', {
                  accountId: from.id,
                });
                useAppStore.getState().applyRows(back.transactions);
                void refresh();
                notify('Change undone');
              } catch (error) {
                notify((error as Error).message, { tone: 'error' });
              }
            }
          : undefined,
      });
    } catch (error) {
      notify((error as Error).message, { tone: 'error' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" className="h-8 border-border bg-surface text-muted-foreground hover:text-foreground" />
        }
      >
        <Files strokeWidth={1.6} />
        {many ? 'Accounts & uploads' : 'Uploads'}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Accounts &amp; uploads</DialogTitle>
          <DialogDescription>
            Rename an account, move an upload filed under the wrong one, or delete what you uploaded twice. Your
            rules are kept either way.
          </DialogDescription>
        </DialogHeader>

        {uploads.isPending ? (
          <p className="text-[13px] text-muted-foreground">Loading…</p>
        ) : uploads.isError ? (
          <p role="alert" className="text-[13px] text-negative">
            {uploads.error.message}
          </p>
        ) : accounts.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">No uploads with transactions.</p>
        ) : (
          <div className="-mx-1 max-h-[26rem] space-y-4 overflow-y-auto px-1">
            {accounts.map((account) => {
              const items = byAccount(account.id);
              return (
                <section key={account.id} aria-label={accountLabel(account)} className="space-y-1">
                  <AccountHeader
                    account={account}
                    onDelete={() => setConfirm({ kind: 'account', account, ids: rowsOf(account.id) })}
                  />
                  {items.length === 0 ? (
                    <p className="pl-6 text-[12px] text-subtle">No uploads with transactions.</p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {items.map((u) => {
                        const g = groups.get(u.id)!;
                        const span =
                          g.first === g.last ? formatDay(g.first) : `${formatDay(g.first)} – ${formatDay(g.last)}`;
                        return (
                          <li key={u.id} className="flex items-center gap-3 py-2.5 pl-1">
                            <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.6} />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px]" title={u.fileName ?? undefined}>
                                {span}
                                {u.fileName && <span className="text-subtle"> · {u.fileName}</span>}
                              </p>
                              <p className="text-[12px] text-subtle tabular-nums">
                                {countLabel(g.ids.length)} · uploaded {uploadedLabel(u.uploadedAt)}
                              </p>
                            </div>
                            {many && (
                              <select
                                aria-label={`Move the upload covering ${span} to another account`}
                                value=""
                                onChange={(event) => {
                                  const to = accounts.find((a) => a.id === event.target.value);
                                  if (to) void move(u, to, account);
                                }}
                                className="h-7 max-w-28 rounded-md border border-border bg-surface px-1.5 text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40"
                              >
                                <option value="">Move to…</option>
                                {accounts
                                  .filter((a) => a.id !== account.id)
                                  .map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {accountLabel(a)}
                                    </option>
                                  ))}
                              </select>
                            )}
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Delete the upload covering ${span}`}
                              className="text-muted-foreground hover:text-negative"
                              onClick={() => setConfirm({ kind: 'upload', id: u.id, ids: g.ids, label: span })}
                            >
                              <Trash strokeWidth={1.6} />
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        )}

        {allIds.length > 0 && (
          <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
            <p className="text-[12px] text-muted-foreground">Start over: delete every transaction.</p>
            <Button variant="destructive" size="sm" onClick={() => setConfirm({ kind: 'all' })}>
              Delete all
            </Button>
          </div>
        )}

        <ConfirmDelete
          open={confirm !== null}
          onOpenChange={(next) => !next && setConfirm(null)}
          title={
            confirm?.kind === 'upload'
              ? `Delete the ${confirm.label} upload?`
              : confirm?.kind === 'account'
                ? `Delete ${accountLabel(confirm.account)}?`
                : `Delete all ${countLabel(allIds.length)}?`
          }
          description={
            confirm?.kind === 'upload'
              ? `Its ${countLabel(confirm.ids.length)} are removed from every total. You can undo for a few seconds afterwards.`
              : confirm?.kind === 'account'
                ? `The account, its uploads and ${countLabel(confirm.ids.length)} are removed from every total. Transfers to your other accounts go back to Review. You can undo for a few seconds afterwards.`
                : 'Every total and chart starts from zero. Your rules stay, so a re-upload sorts itself. You can undo for a few seconds afterwards.'
          }
          confirmLabel={
            confirm?.kind === 'upload'
              ? `Delete ${countLabel(confirm.ids.length)}`
              : confirm?.kind === 'account'
                ? 'Delete account'
                : 'Delete everything'
          }
          onConfirm={() => {
            if (!confirm) return;
            if (confirm.kind === 'upload') {
              deleteWithUndo({
                ids: confirm.ids,
                statementId: confirm.id,
                title: `Upload deleted (${countLabel(confirm.ids.length)})`,
                onDeleted: refresh,
              });
            } else if (confirm.kind === 'account') {
              const { account } = confirm;
              deleteWithUndo({
                ids: confirm.ids,
                accountId: account.id,
                title: `${accountLabel(account)} deleted (${countLabel(confirm.ids.length)})`,
                onDeleted: () => {
                  useAppStore.getState().removeAccount(account.id);
                  void refresh();
                },
              });
            } else {
              deleteWithUndo({ ids: allIds, title: `All ${countLabel(allIds.length)} deleted`, onDeleted: refresh });
              setOpen(false);
            }
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** An account's name, renamed in place (Enter or leaving the field saves). */
function AccountHeader({ account, onDelete }: { account: AccountSummary; onDelete: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  // Escape unmounts the field, which blurs it: that blur mustn't save.
  const cancelled = useRef(false);

  const save = async () => {
    const name = draft?.trim() ?? '';
    setDraft(null);
    if (cancelled.current || !name || name === account.name) return;
    try {
      const { account: saved } = await sendJson<{ account: AccountSummary }>(`/api/accounts/${account.id}`, 'PATCH', {
        name,
      });
      useAppStore.getState().upsertAccount(saved);
      notify(`Renamed to ${accountLabel(saved)}`);
    } catch (error) {
      notify((error as Error).message, { tone: 'error' });
    }
  };

  return (
    <div className="flex items-center gap-2">
      <AccountDot accountId={account.id} className="size-2" />
      {draft === null ? (
        <>
          <p className="min-w-0 flex-1 truncate text-[13px] font-medium">{accountLabel(account)}</p>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Rename ${accountLabel(account)}`}
            className="text-muted-foreground"
            onClick={() => {
              cancelled.current = false;
              setDraft(account.name);
            }}
          >
            <Pencil strokeWidth={1.6} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${accountLabel(account)}`}
            className="text-muted-foreground hover:text-negative"
            onClick={onDelete}
          >
            <Trash strokeWidth={1.6} />
          </Button>
        </>
      ) : (
        <input
          autoFocus
          aria-label="Account name"
          value={draft}
          maxLength={MAX_ACCOUNT_NAME_LENGTH}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              cancelled.current = true;
              setDraft(null);
            }
          }}
          className="h-7 min-w-0 flex-1 rounded-md border border-border-strong bg-background px-2 text-[13px] outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
        />
      )}
    </div>
  );
}
