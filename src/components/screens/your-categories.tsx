'use client';

import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { CategoryLabel } from '@/components/category-label';
import { CustomCategoryDialog } from '@/components/custom-category-dialog';
import { buttonVariants } from '@/components/ui/button';
import { useCustomCategories } from '@/hooks/use-custom-categories';
import { CUSTOM_CATEGORY_LIMIT, type CustomCategory } from '@/lib/categories';
import { cn } from 'cn';
import { useAppStore } from '@/store/use-app-store';

/** The user's own categories, on the Rules page: make, edit, delete. */
export function YourCategories() {
  const { list, remove } = useCustomCategories();
  const transactions = useAppStore((s) => s.transactions);
  const [dialog, setDialog] = useState<{ editing?: CustomCategory } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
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
              <li
                key={category.id}
                className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 text-[14px]">
                    <CategoryLabel category={category.name} icon />
                    <span className="text-[12px] text-subtle">treated as {category.base}</span>
                  </div>
                  <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                    {category.description ?? 'Only by hand: add what goes here to let the AI use it.'}
                    {count > 0 && <span className="text-subtle"> · {count} payments</span>}
                  </p>
                </div>
                {confirming === category.id ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="hidden text-[12px] text-muted-foreground sm:inline">
                      Move its payments to {category.base}?
                    </span>
                    <button
                      type="button"
                      className={buttonVariants({ variant: 'destructive', size: 'sm' })}
                      onClick={async () => {
                        await remove(category);
                        setConfirming(null);
                      }}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      className={buttonVariants({ variant: 'ghost', size: 'sm' })}
                      onClick={() => setConfirming(null)}
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      aria-label={`Edit ${category.name}`}
                      className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
                      onClick={() => setDialog({ editing: category })}
                    >
                      <Pencil strokeWidth={1.6} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${category.name}`}
                      className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
                      onClick={() => setConfirming(category.id)}
                    >
                      <Trash2 strokeWidth={1.6} />
                    </button>
                  </div>
                )}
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
