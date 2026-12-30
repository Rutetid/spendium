/** Skipping rows already imported, and spotting a missing statement. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	balanceGaps,
	balanceGapText,
	type StatementSpan,
} from "../src/lib/continuity";
import {
	dedupeKeys,
	existingKeys,
	freshIndexes,
	type KeyableRow,
} from "../src/lib/dedupe";

const r = (
	date: string,
	amount: number,
	particulars: string,
	type: "debit" | "credit" = "debit",
): KeyableRow => ({
	date,
	amount,
	type,
	particulars,
});

const NOV = [
	r("2026-11-28", 450, "UPI/DR/111/ZOMATO"),
	r("2026-11-29", 10, "UPI/DR/TEA STALL"),
	r("2026-11-29", 10, "UPI/DR/TEA STALL"),
	r("2026-11-30", 45000, "NEFT/SALARY", "credit"),
];

// --- dedupe -----------------------------------------------------------------------

test("the same statement uploaded again adds nothing", () => {
	const existing = existingKeys(
		dedupeKeys(NOV).map((k, i) => ({
			...NOV[i],
			statementId: "s1",
			dedupeKey: k,
		})),
	);
	assert.deepEqual(freshIndexes(dedupeKeys(NOV), existing), []);
});

test("two identical payments on one day are two rows, not a duplicate", () => {
	const keys = dedupeKeys(NOV);
	assert.equal(new Set(keys).size, 4);
	assert.notEqual(keys[1], keys[2]);
});

test("an overlapping statement adds only the new days", () => {
	const existing = existingKeys(
		dedupeKeys(NOV).map((k, i) => ({
			...NOV[i],
			statementId: "s1",
			dedupeKey: k,
		})),
	);
	const next = [
		r("2026-11-29", 10, "UPI/DR/TEA STALL"),
		r("2026-11-29", 10, "UPI/DR/TEA STALL"),
		r("2026-11-30", 45000, "NEFT/SALARY", "credit"),
		r("2026-12-01", 312, "UPI/DR/222/UBER"),
		r("2026-12-01", 10, "UPI/DR/TEA STALL"),
	];
	assert.deepEqual(freshIndexes(dedupeKeys(next), existing), [3, 4]);
});

test("a third identical payment on a day already imported with two is new", () => {
	const existing = existingKeys(
		dedupeKeys(NOV).map((k, i) => ({
			...NOV[i],
			statementId: "s1",
			dedupeKey: k,
		})),
	);
	const tea = r("2026-11-29", 10, "UPI/DR/TEA STALL");
	assert.deepEqual(freshIndexes(dedupeKeys([tea, tea, tea]), existing), [2]);
});

test("narration wrapped differently is still the same row", () => {
	const [a] = dedupeKeys([
		r("2026-11-28", 450, "UPI/DR/111/ZOMATO/zomato@hdfc"),
	]);
	const [b] = dedupeKeys([
		r("2026-11-28", 450, "UPI/DR/111/ZOMATO/ zomato@ hdfc"),
	]);
	assert.equal(a, b);
});

test("different amount, direction or reference is a different row", () => {
	const [base, amount, type, ref] = dedupeKeys([
		r("2026-11-28", 450, "UPI/DR/111/ZOMATO"),
		r("2026-11-28", 451, "UPI/DR/111/ZOMATO"),
		r("2026-11-28", 450, "UPI/DR/111/ZOMATO", "credit"),
		r("2026-11-28", 450, "UPI/DR/112/ZOMATO"),
	]);
	assert.equal(new Set([base, amount, type, ref]).size, 4);
});

test("rows saved before keys existed are keyed per statement on the fly", () => {
	const stored = [
		...NOV.map((row) => ({ ...row, statementId: "old", dedupeKey: null })),
		// A second old upload of the same statement: same keys, not extra ones.
		...NOV.map((row) => ({
			...row,
			statementId: "old-again",
			dedupeKey: null,
		})),
	];
	const existing = existingKeys(stored);
	assert.equal(existing.size, 4);
	assert.deepEqual(freshIndexes(dedupeKeys(NOV), existing), []);
});

// --- continuity -------------------------------------------------------------------

const span = (
	id: string,
	start: string,
	end: string,
	opening: number | null,
	closing: number | null,
): StatementSpan => ({
	id,
	periodStart: start,
	periodEnd: end,
	openingBalance: opening,
	closingBalance: closing,
});

test("consecutive statements whose balances follow on: no gap", () => {
	const oct = span("oct", "2026-10-01", "2026-10-31", 5000, 8000);
	const nov = span("nov", "2026-11-01", "2026-11-30", 8000, 9500);
	assert.deepEqual(balanceGaps(nov, [oct]), []);
});

test("a skipped month shows as a jump, both before and after the new statement", () => {
	const sep = span("sep", "2026-09-01", "2026-09-30", 1000, 5000);
	const nov = span("nov", "2026-11-01", "2026-11-30", 8000, 9500);
	const jan = span("jan", "2027-01-01", "2027-01-31", 12000, 13000);
	const gaps = balanceGaps(nov, [sep, jan]);
	assert.deepEqual(gaps, [
		{ from: "2026-09-30", to: "2026-11-01", closing: 5000, opening: 8000 },
		{ from: "2026-11-30", to: "2027-01-01", closing: 9500, opening: 12000 },
	]);
	assert.equal(
		balanceGapText(gaps[0]),
		"The balance jumps from ₹5,000.00 on 30 Sep 2026 to ₹8,000.00 on 1 Nov 2026, so a statement in between may be missing.",
	);
});

test("only the nearest neighbour counts, overlapping ones are ignored, unknown balances say nothing", () => {
	const aug = span("aug", "2026-08-01", "2026-08-31", 0, 1);
	const oct = span("oct", "2026-10-01", "2026-10-31", 5000, 8000);
	const overlap = span("mid", "2026-10-15", "2026-11-15", 1, 2);
	const nov = span("nov", "2026-11-01", "2026-11-30", 8000, 9500);
	assert.deepEqual(balanceGaps(nov, [aug, oct, overlap]), []);
	assert.deepEqual(
		balanceGaps(span("x", "2026-11-01", "2026-11-30", null, null), [oct]),
		[],
	);
});
