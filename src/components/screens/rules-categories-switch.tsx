'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from 'cn';

const TABS = [
  { href: '/dashboard/rules', label: 'Rules' },
  { href: '/dashboard/categories', label: 'Categories' },
];

/** Phones only: Rules and Categories share one tab in the bottom bar. */
export function RulesCategoriesSwitch() {
  const pathname = usePathname();
  return (
    <nav aria-label="Rules or categories" className="mb-5 flex rounded-lg border border-border bg-surface p-0.5 lg:hidden">
      {TABS.map((tab) => {
        const active = pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex-1 rounded-md py-1.5 text-center text-[13px] transition-colors',
              active ? 'bg-raised text-foreground' : 'text-muted-foreground',
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
