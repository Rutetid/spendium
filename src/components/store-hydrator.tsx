'use client';

import { useEffect } from 'react';
import type { Rule, Transaction } from '@/db/schema';
import { useAppStore } from '@/store/use-app-store';

/**
 * Seeds the Zustand store from the server-rendered dashboard rows (runs on
 * navigation/refresh only). Every consumer — table, KPIs, charts, review
 * view — reads the SAME store, and chat/inline mutations write back to it,
 * which is what keeps the whole dashboard live without reloads.
 */
export function StoreHydrator({
  transactions,
  rules,
}: {
  transactions: Transaction[];
  rules: Rule[];
}) {
  const setTransactions = useAppStore((state) => state.setTransactions);
  const setRules = useAppStore((state) => state.setRules);
  useEffect(() => {
    setTransactions(transactions);
    setRules(rules);
  }, [transactions, rules, setTransactions, setRules]);
  return null;
}
