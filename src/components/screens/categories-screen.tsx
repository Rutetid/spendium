'use client';

import { CategoryLabel } from '@/components/category-label';
import { CATEGORY_GROUPS, CATEGORY_HINTS } from '@/lib/categories';
import { useAppStore } from '@/store/use-app-store';
import { RulesCategoriesSwitch } from './rules-categories-switch';
import { Skeleton } from './screen-states';
import { YourCategories } from './your-categories';

/**
 * The one home for categories: the user's own (make, edit, delete) and the
 * built-in set, each with what belongs in it, so it's clear what to make.
 */
export function CategoriesScreen() {
  const hydrated = useAppStore((s) => s.hydrated);
  if (!hydrated) return <Skeleton className="h-80" />;
  return (
    <div className="mx-auto max-w-3xl">
      <RulesCategoriesSwitch />
      <YourCategories />
      <section>
        <header className="mb-2 px-1">
          <h2 className="text-[13px] font-medium">Built in</h2>
          <p className="text-[12px] text-muted-foreground">
            What each one holds. Make your own above when none of these fits.
          </p>
        </header>
        <div className="overflow-hidden rounded-lg border border-border bg-surface">
          {CATEGORY_GROUPS.filter((g) => g.label !== 'Not sorted').map((group) => (
            <div key={group.label} className="border-b border-border last:border-b-0">
              <h3 className="px-4 pt-3 pb-1 text-[11px] font-medium tracking-wide text-subtle uppercase">
                {group.label}
              </h3>
              <ul>
                {group.categories.map((category) => (
                  <li
                    key={category}
                    className="grid gap-x-4 gap-y-0.5 px-4 py-2 sm:grid-cols-[12rem_1fr] sm:items-baseline"
                  >
                    <CategoryLabel category={category} icon className="text-[14px]" />
                    <span className="text-[12px] text-muted-foreground">{CATEGORY_HINTS[category]}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
