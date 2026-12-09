import type { Transaction } from '@/db/schema';
import type { CategoryType } from './categories';

/**
 * What a mutation actually changed, computed by comparing the store before
 * and after. Drives the copilot's "what changed" receipt, the brass row
 * highlight, and Undo. Pure; no network.
 */
export interface RowChange {
  id: string;
  before: Pick<Transaction, 'category' | 'isClarificationNeeded' | 'userNotes' | 'tags'>;
  after: Pick<Transaction, 'category' | 'isClarificationNeeded' | 'userNotes' | 'tags'>;
}

const sameTags = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((tag, i) => tag === b[i]);

export function diffTransactions(
  before: readonly Transaction[],
  after: readonly Transaction[],
): RowChange[] {
  const prev = new Map(before.map((row) => [row.id, row]));
  const changes: RowChange[] = [];
  for (const row of after) {
    const old = prev.get(row.id);
    if (!old) continue;
    if (
      old.category !== row.category ||
      old.isClarificationNeeded !== row.isClarificationNeeded ||
      (old.userNotes ?? null) !== (row.userNotes ?? null) ||
      !sameTags(old.tags, row.tags)
    ) {
      changes.push({
        id: row.id,
        before: {
          category: old.category,
          isClarificationNeeded: old.isClarificationNeeded,
          userNotes: old.userNotes ?? null,
          tags: old.tags,
        },
        after: {
          category: row.category,
          isClarificationNeeded: row.isClarificationNeeded,
          userNotes: row.userNotes ?? null,
          tags: row.tags,
        },
      });
    }
  }
  return changes;
}

export interface ChangeSummary {
  rows: number;
  /** Rows whose category moved, grouped by the category they moved to. */
  movedTo: { category: CategoryType | null; count: number }[];
  /** Rows only flagged / unflagged (category unchanged). */
  flagged: number;
  reviewed: number;
  /** Rows whose notes or tags changed (category and flag unchanged). */
  annotated: number;
}

export function summarizeChanges(changes: readonly RowChange[]): ChangeSummary {
  const moved = new Map<CategoryType | null, number>();
  let flagged = 0;
  let reviewed = 0;
  let annotated = 0;
  for (const change of changes) {
    if (change.before.category !== change.after.category) {
      moved.set(change.after.category, (moved.get(change.after.category) ?? 0) + 1);
    } else if (change.before.isClarificationNeeded !== change.after.isClarificationNeeded) {
      if (change.after.isClarificationNeeded) flagged += 1;
      else reviewed += 1;
    } else {
      annotated += 1;
    }
  }
  return {
    rows: changes.length,
    movedTo: [...moved.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count),
    flagged,
    reviewed,
    annotated,
  };
}

export interface UndoRequest {
  ids: string[];
  category?: CategoryType;
  isClarificationNeeded: boolean;
  userNotes: string | null;
  tags: string[];
}

/**
 * PATCH bodies that restore the "before" state. Rows with identical previous
 * state share one request. Rows whose previous category was null can't be
 * restored to null through the API, so their category is left as is.
 */
export function undoRequests(changes: readonly RowChange[]): UndoRequest[] {
  const groups = new Map<string, UndoRequest>();
  for (const { id, before } of changes) {
    const key = JSON.stringify([before.category, before.isClarificationNeeded, before.userNotes, before.tags]);
    const group = groups.get(key);
    if (group) {
      group.ids.push(id);
    } else {
      groups.set(key, {
        ids: [id],
        ...(before.category !== null ? { category: before.category } : {}),
        isClarificationNeeded: before.isClarificationNeeded,
        userNotes: before.userNotes ?? null,
        tags: [...before.tags],
      });
    }
  }
  return [...groups.values()];
}
