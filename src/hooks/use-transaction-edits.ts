'use client';

import { useMutation } from '@tanstack/react-query';
import type { Transaction } from '@/db/schema';
import type { CategoryType } from '@/lib/categories';
import { diffTransactions, undoRequests, type UndoRequest } from '@/lib/change-diff';
import { notify } from '@/lib/toast';
import { useAppStore } from '@/store/use-app-store';

export interface EditBody {
  ids: string[];
  category?: CategoryType;
  userNotes?: string | null;
  tags?: string[];
  isClarificationNeeded?: boolean;
}

async function patch(body: EditBody | UndoRequest): Promise<Transaction[]> {
  const res = await fetch('/api/transactions', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? 'Could not save the change.');
  return (json as { transactions: Transaction[] }).transactions;
}

/** Writes server rows into the store and washes them brass. */
function land(rows: Transaction[]) {
  const store = useAppStore.getState();
  store.applyRows(rows);
  store.markChanged(rows.map((row) => row.id));
}

/** Restores rows to their state before an edit (one request per distinct
 * previous state). Exported for the copilot receipt's Undo too. */
export async function undoChanges(requests: UndoRequest[]): Promise<void> {
  const results = await Promise.all(requests.map(patch));
  land(results.flat());
}

/**
 * Table edits go through TanStack Query for loading/error and land in
 * Zustand, which every view reads. Each edit toasts what it did; category
 * and review edits offer Undo.
 */
export function useTransactionEdits() {
  return useMutation({
    mutationFn: async ({
      body,
    }: {
      body: EditBody;
      message: string;
      undoable?: boolean;
    }) => {
      const before = useAppStore.getState().transactions;
      const rows = await patch(body);
      return { before, rows };
    },
    onSuccess: ({ before, rows }, { message, undoable = true }) => {
      land(rows);
      const changes = diffTransactions(before, rows);
      if (changes.length === 0 || message === "") return;
      notify(message, {
        undo: undoable
          ? () => {
              undoChanges(undoRequests(changes)).then(
                () => notify('Change undone'),
                (error: Error) => notify(error.message, { tone: 'error' }),
              );
            }
          : undefined,
      });
    },
    onError: (error: Error) => notify(error.message, { tone: 'error' }),
  });
}

export function useDeleteTransaction() {
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch('/api/transactions', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Could not delete the transaction.');
      return id;
    },
    onSuccess: (id) => {
      useAppStore.getState().removeTransaction(id);
      notify('Transaction deleted');
    },
    onError: (error: Error) => notify(error.message, { tone: 'error' }),
  });
}
