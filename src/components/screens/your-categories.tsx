'use client';

import { ChevronRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { CategoryTile } from '@/components/category-label';
import { CustomCategoryDialog } from '@/components/custom-category-dialog';
import { buttonVariants } from '@/components/ui/button';
import { useCustomCategories } from '@/hooks/use-custom-categories';
import { CUSTOM_CATEGORY_LIMIT, type CustomCategory } from '@/lib/categories';
import { cn } from 'cn';
import { useAppStore } from '@/store/use-app-store';

/** The user's own categories, on the Categories page: make, edit, delete. */
export function YourCategories() {
  const { list } = useCustomCategories();
  const transactions = useAppStore((s) => s.transactions);
  const [dialog, setDialog] = useState<{ editing?: CustomCategory } | null>(null);
  const full = list.length >= CUSTOM_CATEGORY_LIMIT;

  const usedBy = (name: string) => transactions.filter((t) => t.category === name).length;

  return (
    <section className="mb-8">
      <header className="mb-2 flex items-end justify-between gap-3 px-1">
        <div>
          <h2 className="text-[13px] font-medium">Your categories</h2>
          <p className="text-[12px] text-muted-foreground">
            {list.length === 0
              ? 'Add up to 5 of your own, like Pets or Hostel mess.'
              : `${list.length} of ${CUSTOM_CATEGORY_LIMIT}.`}
          </p>
        </div>
        <button
          type="button"
          disabled={full}
          title={full ? `You have ${CUSTOM_CATEGORY_LIMIT}, the most for now` : undefined}
          onClick={() => setDialog({})}
          className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'shrink-0')}
        >
          <Plus strokeWidth={1.8} />
          New category
        </button>
      </header>

      {list.length > 0 && (
        <ul className="overflow-hidden rounded-lg border border-border bg-surface">
          {list.map((category) => {
            const count = usedBy(category.name);
            return (
              <li key={category.id} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  onClick={() => setDialog({ editing: category })}
                  aria-label={`Edit ${category.name}`}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-raised focus-visible:bg-raised active:bg-raised"
                >
                  <CategoryTile category={category.name} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-[14px] text-foreground">{category.name}</span>
                      {count > 0 && (
                        <span className="shrink-0 text-[12px] text-subtle tabular-nums">
                          {count} {count === 1 ? 'payment' : 'payments'}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
                      Treated as {category.base}
                      {' · '}
                      {category.description ?? <span className="text-subtle">only sorted by hand</span>}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-subtle" strokeWidth={1.6} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <CustomCategoryDialog
        open={dialog !== null}
        onOpenChange={(open) => !open && setDialog(null)}
        editing={dialog?.editing}
      />
    </section>
  );
}
