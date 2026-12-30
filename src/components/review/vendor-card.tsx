'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { cn } from 'cn';
import { CategoryLabel } from '@/components/category-label';
import { CategoryPicker } from '@/components/category-picker';
import { Money } from '@/components/money';
import { buttonVariants } from '@/components/ui/button';
import { undoRuleWrite, useSaveRule, type RuleWrite } from '@/hooks/use-rules';
import { notify } from '@/lib/toast';
import type { CategoryName } from '@/lib/categories';
import { formatDay, formatInr } from '@/lib/format';
import { EASE } from '@/lib/motion';
import type { VendorGroup } from '@/lib/review-queue';

export interface Answer {
  category: CategoryName;
  changed: number;
  /** The vendor had been sorted differently before: new payments will ask. */
  varies: boolean;
}

/** Payments to and from a person (a UPI handle, not a shop) can be anything:
 * offer "it varies" and "it's my own account" beside the categories. */
function looksLikePerson(group: VendorGroup): boolean {
  return group.guess === null || group.guess === 'Peer Transfers' || group.guess === 'Other Income';
}

/**
 * One question: "what is this vendor?" Answer once, it becomes a rule and
 * every payment to the vendor (here and in future statements) follows it.
 * A confident guess gets a one-tap confirm; otherwise the picker leads.
 */
export function VendorCard({
  group,
  answer,
  onAnswered,
  onSkip,
  onVaries,
}: {
  group: VendorGroup;
  answer: Answer | null;
  onAnswered: (group: VendorGroup, answer: Answer) => void;
  onSkip: (group: VendorGroup) => void;
  /** "It varies": sort these one by one in Transactions. */
  onVaries: (group: VendorGroup) => void;
}) {
  const save = useSaveRule();
  const [open, setOpen] = useState(false);

  const choose = (category: CategoryName) => {
    if (category === 'Unknown' || save.isPending) return;
    save.mutate(
      {
        vendorPattern: group.pattern,
        category,
        direction: group.direction,
        rowIds: group.rows.map((row) => row.id),
      },
      {
        onSuccess: (data) => {
          onAnswered(group, { category, changed: data.transactions.length, varies: data.varies ?? false });
          offerUndo(group, category, data);
        },
      },
    );
  };

  const span =
    group.firstDate === group.lastDate
      ? formatDay(group.firstDate)
      : `${formatDay(group.firstDate)} – ${formatDay(group.lastDate)}`;

  return (
    <article
      className={cn(
        'rounded-lg border bg-surface px-4 py-4 transition-colors duration-[var(--duration-slow)] lg:px-5',
        answer ? 'border-series/40' : 'border-border',
      )}
    >
      <div className="flex flex-col gap-4">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-medium">{group.vendor}</h3>
          <p className="mt-0.5 text-[12px] text-muted-foreground tabular-nums">
            {group.count} {group.count === 1 ? 'payment' : 'payments'}{' '}
            {group.direction === 'credit' ? 'from them' : 'to them'} · {formatInr(group.total)} · {span}
          </p>
          <p className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px]">
            <Reason group={group} />
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AnimatePresence mode="wait" initial={false}>
            {answer ? (
              <motion.p
                key="saved"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: EASE }}
                className="flex items-center gap-2 text-[13px]"
              >
                <motion.span
                  initial={{ scale: 0.5 }}
                  animate={{ scale: 1 }}
                  transition={{ duration: 0.25, ease: [0.34, 1.36, 0.64, 1] }}
                  className="grid size-5 place-items-center rounded-full bg-series/20 text-series"
                >
                  <Check className="size-3" strokeWidth={3} />
                </motion.span>
                Saved as <CategoryLabel category={answer.category} />
              </motion.p>
            ) : (
              <motion.div
                key="ask"
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                className="flex w-full flex-wrap items-center gap-2"
              >
                {group.guess ? (
                  <>
                    <button
                      type="button"
                      disabled={save.isPending}
                      onClick={() => choose(group.guess!)}
                      className={cn(buttonVariants({ variant: 'secondary' }), 'pressable border border-border-strong max-sm:w-full')}
                    >
                      <Check className="size-3.5 text-series" strokeWidth={2.4} />
                      Yes, {group.guess}
                    </button>
                    <CategoryPicker
                      value={null}
                      onSelect={choose}
                      triggerLabel={`Choose a different category for ${group.vendor}`}
                      triggerClassName={cn(buttonVariants({ variant: 'ghost' }), 'pressable')}
                      align="start"
                    >
                      Something else
                    </CategoryPicker>
                  </>
                ) : (
                  <CategoryPicker
                    value={null}
                    onSelect={choose}
                    triggerLabel={`Choose a category for ${group.vendor}`}
                    triggerClassName={cn(buttonVariants({ variant: 'secondary' }), 'pressable border border-border-strong max-sm:flex-1')}
                    align="start"
                  >
                    Choose category
                    <ChevronDown className="size-3.5" />
                  </CategoryPicker>
                )}
                {looksLikePerson(group) && (
                  <>
                    <span aria-hidden className="mx-1 h-4 w-px bg-border max-sm:hidden" />
                    <button
                      type="button"
                      disabled={save.isPending}
                      onClick={() => choose('Own Transfers')}
                      title="Your own account at another bank: moves between your accounts count as neither spending nor income"
                      className={cn(buttonVariants({ variant: 'ghost' }), 'pressable text-muted-foreground')}
                    >
                      It&rsquo;s my own account
                    </button>
                    <button
                      type="button"
                      onClick={() => onVaries(group)}
                      title="Sometimes a settlement, sometimes income, sometimes groceries: sort each payment on its own"
                      className={cn(buttonVariants({ variant: 'ghost' }), 'pressable text-muted-foreground')}
                    >
                      It varies
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onSkip(group)}
                  className={cn(buttonVariants({ variant: 'ghost' }), 'pressable ml-auto text-muted-foreground')}
                >
                  Skip
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {answer ? (
        <p className="mt-3 text-[12px] text-muted-foreground">
          {answer.changed} {answer.changed === 1 ? 'payment' : 'payments'} updated.{' '}
          {answer.varies
            ? `${group.vendor} has been sorted differently before, so new payments will come here to ask.`
            : `Future statements will sort ${group.vendor} the same way.`}
        </p>
      ) : (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground"
          >
            <ChevronDown
              className={cn('size-3.5 transition-transform duration-[var(--duration-quick)]', open && 'rotate-180')}
            />
            {open ? 'Hide' : 'Show'} the bank text
          </button>
          {open && (
            <ul className="mt-2 divide-y divide-border rounded-md border border-border bg-background/50">
              {group.rows.slice(0, 6).map((row) => (
                <li key={row.id} className="grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-baseline gap-3 px-3 py-2">
                  <span className="text-[12px] text-muted-foreground tabular-nums">{formatDay(row.date)}</span>
                  <span className="truncate font-mono text-[11px] text-subtle" title={row.particulars}>
                    {row.particulars}
                  </span>
                  <Money amount={row.amount} type={row.type} className="text-[12px]" />
                </li>
              ))}
              {group.rows.length > 6 && (
                <li className="px-3 py-2 text-[12px] text-subtle">and {group.rows.length - 6} more</li>
              )}
            </ul>
          )}
        </div>
      )}
    </article>
  );
}

/** Every Review answer can be taken back: the rule changes and the rows. */
function offerUndo(group: VendorGroup, category: CategoryName, write: RuleWrite) {
  const n = write.transactions.length;
  notify(`${group.vendor} is ${category}`, {
    description: write.varies
      ? `Sorted differently before, so ${n === 1 ? 'this payment' : `these ${n}`} changed and new ones will ask.`
      : `${n} ${n === 1 ? 'payment' : 'payments'} updated, and future ones will follow.`,
    undo: () =>
      undoRuleWrite(write)
        .then(() => notify(`Undone: ${group.vendor} is back in Review`))
        .catch((error: Error) => notify('Couldn’t undo', { description: error.message, tone: 'error' })),
  });
}

function Reason({ group }: { group: VendorGroup }) {
  if (group.state === 'conflict') {
    return (
      <>
        <span className="text-accent">Your answers disagree:</span>
        {group.conflicting.map((cat, i) => (
          <span key={cat} className="inline-flex items-center gap-1.5">
            {i > 0 && <span className="text-muted-foreground">or</span>}
            <CategoryLabel category={cat} />
          </span>
        ))}
      </>
    );
  }
  if (group.state === 'suggested' && group.guess) {
    return (
      <>
        <span className="text-muted-foreground">Looks like</span>
        <CategoryLabel category={group.guess} />
      </>
    );
  }
  if (group.state === 'suggested') {
    return <span className="text-muted-foreground">The categoriser wasn&rsquo;t consistent about this one.</span>;
  }
  return <span className="text-muted-foreground">The bank text doesn&rsquo;t say what this is.</span>;
}
