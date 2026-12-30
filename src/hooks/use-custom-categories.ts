'use client';

import type { Rule, Transaction } from '@/db/schema';
import type { CategoryType, CustomCategory } from '@/lib/categories';
import { notify } from '@/lib/toast';
import { useAppStore } from '@/store/use-app-store';

export interface CustomCategoryInput {
  name: string;
  base: CategoryType;
  color: string;
  description: string | null;
}

async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(json.error ?? 'Something went wrong.');
  return json;
}

type Changed = { transactions: Transaction[]; rules: Rule[] };

function applyChanged({ transactions, rules }: Changed) {
  const store = useAppStore.getState();
  if (transactions.length > 0) store.applyRows(transactions);
  if (rules.length > 0) store.setRules(rules);
}

/** Create, edit and delete the user's own categories, keeping the store in step. */
export function useCustomCategories() {
  const list = useAppStore((s) => s.customCategories);

  const create = async (input: CustomCategoryInput): Promise<CustomCategory | null> => {
    try {
      const { category } = await send<{ category: CustomCategory }>('/api/custom-categories', 'POST', input);
      const store = useAppStore.getState();
      store.setCustomCategories([...store.customCategories, category]);
      return category;
    } catch (error) {
      notify((error as Error).message, { tone: 'error' });
      return null;
    }
  };

  const update = async (id: string, patch: Partial<CustomCategoryInput>): Promise<boolean> => {
    try {
      const result = await send<{ category: CustomCategory } & Changed>(
        `/api/custom-categories/${id}`,
        'PATCH',
        patch,
      );
      const store = useAppStore.getState();
      store.setCustomCategories(store.customCategories.map((c) => (c.id === id ? result.category : c)));
      applyChanged(result);
      return true;
    } catch (error) {
      notify((error as Error).message, { tone: 'error' });
      return false;
    }
  };

  const remove = async (category: CustomCategory): Promise<boolean> => {
    try {
      const result = await send<Changed>(`/api/custom-categories/${category.id}`, 'DELETE');
      const store = useAppStore.getState();
      store.setCustomCategories(store.customCategories.filter((c) => c.id !== category.id));
      applyChanged(result);
      notify(`Deleted ${category.name}`, { description: `Its payments moved to ${category.base}.` });
      return true;
    } catch (error) {
      notify((error as Error).message, { tone: 'error' });
      return false;
    }
  };

  return { list, create, update, remove };
}
