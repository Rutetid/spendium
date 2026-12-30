import { BookCheck, Inbox, LayoutGrid, Rows3, Shapes, type LucideIcon } from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Page title shown in the top bar. */
  title: string;
  /** Phones: reached through another tab (its page shows a switch), not the tab bar. */
  mobileUnder?: string;
}

export const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Overview', title: 'Overview', icon: LayoutGrid },
  {
    href: '/dashboard/transactions',
    label: 'Transactions',
    title: 'Transactions',
    icon: Rows3,
  },
  { href: '/dashboard/review', label: 'Review', title: 'Review', icon: Inbox },
  { href: '/dashboard/rules', label: 'Rules', title: 'Rules', icon: BookCheck },
  {
    href: '/dashboard/categories',
    label: 'Categories',
    title: 'Categories',
    icon: Shapes,
    mobileUnder: '/dashboard/rules',
  },
];

/** The phone tab bar: items without a home under another tab. */
export const MOBILE_NAV = NAV.filter((item) => !item.mobileUnder);

/** Which phone tab is lit: a page reached through another tab lights that one. */
export function activeMobileIndex(pathname: string): number {
  const item = NAV[activeNavIndex(pathname)];
  const href = item?.mobileUnder ?? item?.href;
  return MOBILE_NAV.findIndex((m) => m.href === href);
}

/** Exact match for Overview (it's the prefix of every other route). */
export function activeNavIndex(pathname: string): number {
  return NAV.findIndex((item) =>
    item.href === '/dashboard'
      ? pathname === '/dashboard'
      : pathname.startsWith(item.href),
  );
}
