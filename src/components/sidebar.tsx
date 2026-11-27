'use client';

import { LayoutDashboard, Wallet } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SignOutButton } from '@/components/sign-out-button';
import { cn } from 'cn';

const NAV = [{ href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }];

/** Fixed 240px sidebar: surface on background, 1px border, accent-soft +
 * accent text for the active item. Sign-out sits at the bottom. */
export function Sidebar({ email }: { email: string }) {
  const pathname = usePathname();

  return (
    <aside className="fixed inset-y-0 left-0 flex w-60 flex-col border-r border-border bg-surface">
      <div className="flex items-center gap-2 px-5 py-5">
        <Wallet width={16} height={16} strokeWidth={1.5} className="text-accent" />
        <span className="text-[16px] font-semibold">Spendium</span>
      </div>

      <nav className="flex-1 px-3">
        <ul className="space-y-1">
          {NAV.map((item) => {
            const active = pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-9 items-center gap-2.5 rounded-[6px] px-3 text-[14px] transition-colors',
                    active
                      ? 'bg-accent-soft font-medium text-accent'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <Icon width={16} height={16} strokeWidth={1.5} />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-border px-3 py-4">
        <p
          className="mb-2 truncate px-2 text-[12px] text-muted-foreground"
          title={email}
        >
          {email}
        </p>
        <SignOutButton />
      </div>
    </aside>
  );
}
