/**
 * Recognising rows already imported into an account, so uploading a
 * statement twice, or one that overlaps the last, adds only what is new.
 *
 * A row's key is its date, amount, direction and narration (lowercased,
 * letters and digits only, so wrapping differences don't matter) plus `n`:
 * the how-many-th row with exactly those values in its statement. Two
 * identical ₹10 tea payments on one day are keys …|0 and …|1, so both stay;
 * an overlapping statement has the same two and adds neither.
 *
 * Keys are only ever compared within one account.
 */
import { normalizeMatchKey } from "./parse-statement";

export interface KeyableRow {
	date: string;
	amount: number;
	type: "debit" | "credit";
	particulars: string;
}

function baseKey(row: KeyableRow): string {
	return `${row.date}|${row.amount.toFixed(2)}|${row.type}|${normalizeMatchKey(row.particulars)}`;
}

/** Keys for one statement's rows, in the same order. */
export function dedupeKeys(rows: readonly KeyableRow[]): string[] {
	const seen = new Map<string, number>();
	return rows.map((row) => {
		const base = baseKey(row);
		const n = seen.get(base) ?? 0;
		seen.set(base, n + 1);
		return `${base}|${n}`;
	});
}

export interface StoredRow extends KeyableRow {
	statementId: string;
	dedupeKey: string | null;
}

/**
 * Keys of rows already in the account. Rows saved before keys existed have
 * none stored; theirs are worked out per statement the same way.
 */
export function existingKeys(rows: readonly StoredRow[]): Set<string> {
	const keys = new Set<string>();
	const unkeyed = new Map<string, StoredRow[]>();
	for (const row of rows) {
		if (row.dedupeKey) keys.add(row.dedupeKey);
		else
			unkeyed.set(row.statementId, [
				...(unkeyed.get(row.statementId) ?? []),
				row,
			]);
	}
	for (const group of unkeyed.values())
		for (const key of dedupeKeys(group)) keys.add(key);
	return keys;
}

/** Indexes of `keys` not already in `existing`. */
export function freshIndexes(
	keys: readonly string[],
	existing: ReadonlySet<string>,
): number[] {
	const out: number[] = [];
	keys.forEach((key, i) => {
		if (!existing.has(key)) out.push(i);
	});
	return out;
}
