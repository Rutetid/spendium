/**
 * Does a statement follow on from the account's others? Each statement's
 * running balance is checked on its own when it is read; across statements
 * of one account, the balance one ends on should be the balance the next
 * starts from. A jump means a statement in between is probably missing.
 */
import { formatFullDay, formatInr } from "./format";

export interface StatementSpan {
	id: string;
	periodStart: string | null;
	periodEnd: string | null;
	openingBalance: number | null;
	closingBalance: number | null;
}

/** Balances are printed to the paisa; allow a rupee for rounding on summaries. */
const TOLERANCE = 1;

export interface BalanceGap {
	/** Last day of the earlier statement and first day of the later one. */
	from: string;
	to: string;
	closing: number;
	opening: number;
}

/**
 * Jumps between `current` and its nearest neighbours that don't overlap it:
 * the statement ending just before it and the one starting just after.
 * Overlapping statements are left alone (dedupe handles those).
 */
export function balanceGaps(
	current: StatementSpan,
	others: readonly StatementSpan[],
): BalanceGap[] {
	if (!current.periodStart || !current.periodEnd) return [];
	const start = current.periodStart;
	const end = current.periodEnd;
	type Dated = StatementSpan & { periodStart: string; periodEnd: string };
	const dated = others.filter(
		(s): s is Dated =>
			s.id !== current.id && s.periodStart !== null && s.periodEnd !== null,
	);
	const before = dated
		.filter((s) => s.periodEnd < start)
		.sort((a, b) => (a.periodEnd < b.periodEnd ? 1 : -1))[0];
	const after = dated
		.filter((s) => s.periodStart > end)
		.sort((a, b) => (a.periodStart > b.periodStart ? 1 : -1))[0];

	const gaps: BalanceGap[] = [];
	const check = (earlier: Dated, later: Dated) => {
		if (earlier.closingBalance === null || later.openingBalance === null)
			return;
		if (Math.abs(earlier.closingBalance - later.openingBalance) <= TOLERANCE)
			return;
		gaps.push({
			from: earlier.periodEnd,
			to: later.periodStart,
			closing: earlier.closingBalance,
			opening: later.openingBalance,
		});
	};
	const self: Dated = { ...current, periodStart: start, periodEnd: end };
	if (before) check(before, self);
	if (after) check(self, after);
	return gaps;
}

/** One sentence per gap, for the upload summary. */
export function balanceGapText(gap: BalanceGap): string {
	return (
		`The balance jumps from ${formatInr(gap.closing)} on ${formatFullDay(gap.from)} to ` +
		`${formatInr(gap.opening)} on ${formatFullDay(gap.to)}, so a statement in between may be missing.`
	);
}
