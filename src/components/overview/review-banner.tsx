'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, X } from 'lucide-react';
import Link from 'next/link';
import { EASE } from '@/lib/motion';
import { useReviewQuestions } from '@/hooks/use-review-questions';
import { useReviewStore } from '@/store/use-review-store';

/** The way back to open questions after the upload summary is gone. Quiet,
 * one line, dismissible for the session; brass because it needs you. */
export function ReviewBanner() {
  const dismissed = useReviewStore((s) => s.bannerDismissed);
  const dismiss = useReviewStore((s) => s.dismissBanner);
  const count = useReviewQuestions().open;
  const visible = count > 0 && !dismissed;

  return (
    <AnimatePresence initial={false}>
      {visible && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0, transition: { duration: 0.15 } }}
          transition={{ duration: 0.25, ease: EASE }}
          className="overflow-hidden"
        >
          <div className="mb-4 flex items-center gap-3 rounded-lg border border-accent/30 bg-accent-soft py-2 pr-2 pl-4 text-[13px]">
            <p className="min-w-0 flex-1">
              <span className="tabular-nums">{count}</span> {count === 1 ? 'question' : 'questions'} for you
              in Review.{' '}
              <span className="text-muted-foreground max-sm:hidden">Answer a vendor once and it remembers.</span>
            </p>
            <Link
              href="/dashboard/review"
              className="pressable group inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium text-accent hover:bg-accent/10"
            >
              Review
              <ArrowRight className="size-3.5 transition-transform duration-[var(--duration-quick)] group-hover:translate-x-0.5" />
            </Link>
            <button
              type="button"
              onClick={dismiss}
              aria-label="Hide for now"
              className="pressable grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent/10 hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
