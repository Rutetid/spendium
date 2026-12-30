'use client';

import { useMutation } from '@tanstack/react-query';
import type { Rule, Transaction } from '@/db/schema';
import type { CategoryType } from '@/lib/categories';
import { diffTransactions, undoRequests, type RowChange } from '@/lib/change-diff';
import { normalizeMatchKey } from '@/lib/parse-statement';
import { MIN_PATTERN_LENGTH } from '@/lib/rule-request';
import { prettyVendor } from '@/lib/vendor';
import type { RuleUndo } from '@/lib/vendor-answer-server';
import { notify } from '@/lib/toast';
import { useAppStore } from '@/store/use-app-store';

/**
 * Rule mutations from the UI (Review and Rules screens). Each writes the
 * server's answer into the store, so KPIs, charts and the table move live,
 * and keeps the before-state of every row it touched, so Undo can put it back.
 */

export interface RuleWrite {
  action: 'answer' | 'update';
  rule: Rule | null;
  /** Every rule the write touched, after it. */
  rules?: Rule[];
  /** How to take the rule changes back (vendor answers only). */
  ruleUndo?: RuleUndo[];
  /** The vendor varies: only the rows asked about changed, the rule asks. */
  varies?: boolean;
  transactions: Transaction[];
  /** Rows as they were before this write, for Undo. */
  changes: RowChange[];
}

/** One answer about a vendor, in one direction (see lib/vendor-answer). */
export interface VendorAnswerVars {
  vendorPattern: string;
  category: CategoryType;
  direction: 'debit' | 'credit';
  rowIds: string[];
  pin?: boolean;
  scope?: 'auto' | 'all';
  mode?: 'ask';
}

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? 'That didn’t save. Try again.');
  return json;
}

function withChanges(data: { transactions: Transaction[] }): RowChange[] {
  return diffTransactions(useAppStore.getState().transactions, data.transactions);
}

function landRows(data: { rule: Rule | null; rules?: Rule[]; transactions: Transaction[] }) {
  const app = useAppStore.getState();
  for (const rule of data.rules ?? []) app.upsertRule(rule);
  if (data.rule) app.upsertRule(data.rule);
  app.applyRows(data.transactions);
  app.markChanged(data.transactions.map((t) => t.id));
}

/** Put rows back the way `changes` found them. */
export async function restoreRows(changes: readonly RowChange[]) {
  const restored: Transaction[] = [];
  for (const body of undoRequests(changes)) {
    const json = await send('/api/transactions', 'PATCH', body);
    restored.push(...(json.transactions as Transaction[]));
  }
  const app = useAppStore.getState();
  app.applyRows(restored);
  app.markChanged(restored.map((t) => t.id));
}

/** Answer a vendor (POST /api/rules) and land the result in the store. */
export async function answerVendor(vars: VendorAnswerVars): Promise<RuleWrite> {
  const data = await send('/api/rules', 'POST', vars);
  const write: RuleWrite = { action: 'answer', ...data, changes: withChanges(data) };
  landRows(write);
  return write;
}

/** "This vendor is X", from a Review card. */
export function useSaveRule() {
  return useMutation({
    mutationFn: answerVendor,
    onError: (error) => notify('Not saved', { description: error.message, tone: 'error' }),
  });
}

/** Undo a vendor answer: put its rules back the way they were, then the rows. */
export async function undoRuleWrite(write: RuleWrite) {
  const app = useAppStore.getState();
  for (const step of [...(write.ruleUndo ?? [])].reverse()) {
    if (step.kind === 'delete') {
      await send(`/api/rules/${step.id}`, 'DELETE');
      app.removeRule(step.id);
    } else {
      const { rule } = await send(`/api/rules/${step.id}`, 'PATCH', { ...step.set, reapply: false });
      app.upsertRule(rule);
    }
  }
  await restoreRows(write.changes);
}

/** Change a rule's category (settles a conflict) and re-apply it. */
export function useUpdateRule() {
  return useMutation({
    mutationFn: async (vars: { id: string; category: CategoryType }): Promise<RuleWrite> => {
      const data = await send(`/api/rules/${vars.id}`, 'PATCH', { category: vars.category });
      return { action: 'update', ...data, changes: withChanges(data) };
    },
    onSuccess: landRows,
    onError: (error) => notify('Not saved', { description: error.message, tone: 'error' }),
  });
}

/** Change which way a rule applies (money in / out / both) or whether it
 * only asks. Doesn't touch existing payments. */
export function useRuleBehaviour() {
  return useMutation({
    mutationFn: async (vars: {
      id: string;
      direction?: 'any' | 'debit' | 'credit';
      mode?: 'categorize' | 'ask';
    }): Promise<{ rule: Rule }> => {
      const { id, ...body } = vars;
      return send(`/api/rules/${id}`, 'PATCH', body);
    },
    onSuccess: ({ rule }) => useAppStore.getState().upsertRule(rule),
    onError: (error) => notify('Not saved', { description: error.message, tone: 'error' }),
  });
}

export function useDeleteRule() {
  return useMutation({
    mutationFn: (id: string) => send(`/api/rules/${id}`, 'DELETE') as Promise<{ id: string }>,
    onSuccess: ({ id }) => useAppStore.getState().removeRule(id),
    onError: (error) => notify('Not removed', { description: error.message, tone: 'error' }),
  });
}

const plural = (n: number) => `${n} ${n === 1 ? 'payment' : 'payments'}`;

/**
 * A category picked for one row in Transactions. It applies to the whole
 * vendor in that direction and becomes a rule, unless the vendor has been
 * sorted differently before ("varies"): then only this row changes and new
 * payments from them come to Review. The toast offers the other way round:
 * "Just this one", or "Change all instead".
 */
export async function setCategoryFromRow(
  row: Pick<Transaction, 'id' | 'particulars' | 'type'>,
  category: CategoryType,
): Promise<void> {
  const vendor = prettyVendor(row.particulars);
  const vendorPattern = normalizeMatchKey(vendor);
  const pinOnly = () => send('/api/transactions', 'PATCH', { ids: [row.id], category });
  try {
    if (category === 'Unknown' || vendorPattern.length < MIN_PATTERN_LENGTH) {
      // Too short a name to make a rule from: this row only.
      const before = useAppStore.getState().transactions;
      const { transactions } = await pinOnly();
      const app = useAppStore.getState();
      app.applyRows(transactions);
      app.markChanged(transactions.map((t: Transaction) => t.id));
      const changes = diffTransactions(before, transactions);
      notify(`${vendor} → ${category}`, {
        undo: () => restoreRows(changes).then(() => notify('Change undone')),
      });
      return;
    }
    const base: VendorAnswerVars = { vendorPattern, category, direction: row.type, rowIds: [row.id], pin: true };
    const write = await answerVendor(base);
    const others = write.transactions.filter((t) => t.id !== row.id).length;
    const undo = (writes: RuleWrite[]) => async () => {
      try {
        for (const w of writes) await undoRuleWrite(w);
        notify('Change undone');
      } catch (error) {
        notify('Couldn’t undo', { description: (error as Error).message, tone: 'error' });
      }
    };

    if (write.varies) {
      notify(`${vendor} → ${category}`, {
        description: `${vendor} has been sorted differently before, so only this payment changed. New ones will come to Review.`,
        undo: undo([write]),
        action: {
          label: 'Change all instead',
          onClick: async () => {
            try {
              const all = await answerVendor({ ...base, scope: 'all' });
              const moved = all.transactions.filter((t) => t.id !== row.id).length;
              notify(`Every ${row.type === 'credit' ? 'payment from' : 'payment to'} ${vendor} → ${category}`, {
                description: `${plural(moved)} changed, and future ones will follow.`,
                undo: undo([all, write]),
              });
            } catch (error) {
              notify('Not saved', { description: (error as Error).message, tone: 'error' });
            }
          },
        },
      });
      return;
    }

    notify(`${vendor} → ${category}`, {
      description:
        others > 0
          ? `Also ${plural(others)} more ${row.type === 'credit' ? 'from' : 'to'} ${vendor}, and future ones.`
          : `Future payments ${row.type === 'credit' ? 'from' : 'to'} ${vendor} will follow.`,
      undo: undo([write]),
      action: {
        label: 'Just this one',
        onClick: async () => {
          try {
            await undoRuleWrite(write);
            const { transactions } = await pinOnly();
            const app = useAppStore.getState();
            app.applyRows(transactions);
            app.markChanged(transactions.map((t: Transaction) => t.id));
            notify(`Only this payment is ${category}`);
          } catch (error) {
            notify('Not saved', { description: (error as Error).message, tone: 'error' });
          }
        },
      },
    });
  } catch (error) {
    notify('Not saved', { description: (error as Error).message, tone: 'error' });
  }
}
