/**
 * Which account an upload goes into. Pure: the upload route feeds it the
 * user's accounts, what the statement says about itself, and what the user
 * chose (if anything), and acts on the answer.
 */
import { bankName, defaultAccountName, type DetectedAccount } from './statement-account';

/** What the client knows about an account. */
export interface AccountSummary {
  id: string;
  name: string;
  bankCode: string | null;
  last4: string | null;
}

/** What the user picked in the upload flow. */
export interface AccountChoice {
  /** Upload into this existing account. */
  accountId?: string;
  /** Create a new account with this name (bank and last 4 come from the statement). */
  newAccountName?: string;
  /** Upload into `accountId` even though the statement names another account. */
  force?: boolean;
}

/** The detected account as the confirm sheet shows it. */
export interface DetectedSummary {
  bankCode: string | null;
  bankName: string | null;
  last4: string | null;
  suggestedName: string;
}

export type AccountResolution =
  /** `learn`: fill in the account's missing bank / last 4 from this statement. */
  | { kind: 'use'; accountId: string; learn: Partial<Pick<AccountSummary, 'bankCode' | 'last4'>> | null }
  | { kind: 'create'; name: string; bankCode: string | null; last4: string | null }
  /** Nothing chosen and no single account matches: ask the user. */
  | { kind: 'unconfirmed'; detected: DetectedSummary }
  /** The chosen account says one thing, the statement another. */
  | { kind: 'mismatch'; account: AccountSummary; detected: DetectedSummary }
  /** The chosen account isn't one of the user's. */
  | { kind: 'not-found' };

export const MAX_ACCOUNT_NAME_LENGTH = 60;

export function summarizeDetected(detected: DetectedAccount): DetectedSummary {
  return {
    bankCode: detected.bankCode,
    bankName: bankName(detected.bankCode),
    last4: detected.last4,
    suggestedName: defaultAccountName(detected),
  };
}

/** A user-typed account name, trimmed and capped; null when blank. */
export function cleanAccountName(raw: string): string | null {
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_ACCOUNT_NAME_LENGTH);
  return name || null;
}

/** Both known and different. */
const conflicts = (a: string | null, b: string | null) => a !== null && b !== null && a !== b;

/** The statement could be this account: nothing known about either contradicts. */
function compatible(account: AccountSummary, detected: DetectedAccount): boolean {
  return !conflicts(account.last4, detected.last4) && !conflicts(account.bankCode, detected.bankCode);
}

/** Detected facts the account doesn't have yet. */
function learnable(account: AccountSummary, detected: DetectedAccount): AccountResolution & { kind: 'use' } {
  const learn: Partial<Pick<AccountSummary, 'bankCode' | 'last4'>> = {};
  if (account.bankCode === null && detected.bankCode !== null) learn.bankCode = detected.bankCode;
  if (account.last4 === null && detected.last4 !== null) learn.last4 = detected.last4;
  return { kind: 'use', accountId: account.id, learn: Object.keys(learn).length > 0 ? learn : null };
}

/**
 * The account an existing one matches exactly on the facts a statement gives:
 * same last 4 and, where both know it, the same bank.
 */
export function matchingAccount(
  accounts: readonly AccountSummary[],
  detected: DetectedAccount,
): AccountSummary | null {
  if (detected.last4 === null) return null;
  const hits = accounts.filter((a) => a.last4 === detected.last4 && !conflicts(a.bankCode, detected.bankCode));
  return hits.length === 1 ? hits[0] : null;
}

export function resolveAccount(
  accounts: readonly AccountSummary[],
  detected: DetectedAccount,
  choice: AccountChoice,
): AccountResolution {
  const summary = summarizeDetected(detected);

  if (choice.accountId) {
    const account = accounts.find((a) => a.id === choice.accountId);
    if (!account) return { kind: 'not-found' };
    if (!compatible(account, detected)) {
      // Forced into the wrong-looking account: keep what the account already says.
      return choice.force ? { kind: 'use', accountId: account.id, learn: null } : { kind: 'mismatch', account, detected: summary };
    }
    return learnable(account, detected);
  }

  // The statement is one we already know: never make a second account for it.
  const known = matchingAccount(accounts, detected);
  if (known) return learnable(known, detected);

  const name = choice.newAccountName ? cleanAccountName(choice.newAccountName) : null;
  if (name) return { kind: 'create', name, bankCode: detected.bankCode, last4: detected.last4 };

  return { kind: 'unconfirmed', detected: summary };
}

/** "SBI ••7890", or the name alone when it already says it. */
export function accountLabel(account: Pick<AccountSummary, 'name' | 'last4'>): string {
  if (!account.last4 || account.name.includes(account.last4)) return account.name;
  return `${account.name} ••${account.last4}`;
}

/** Rows in the chosen accounts; every row when none is chosen. */
export function inAccounts<T extends { accountId: string }>(rows: readonly T[], accountIds: readonly string[]): T[] {
  if (accountIds.length === 0) return [...rows];
  const keep = new Set(accountIds);
  return rows.filter((row) => keep.has(row.accountId));
}

/**
 * One colour per account, by the order accounts were added, so an account
 * keeps its colour. Muted tones that sit beside the category colours without
 * competing with them.
 */
export const ACCOUNT_COLORS = ['#7fa7c9', '#c9a27a', '#9bbf8a', '#b99ad6', '#d98f8f', '#8fc4c0'] as const;

export function accountColor(accountId: string, accounts: readonly Pick<AccountSummary, 'id'>[]): string {
  const i = accounts.findIndex((a) => a.id === accountId);
  return ACCOUNT_COLORS[(i < 0 ? 0 : i) % ACCOUNT_COLORS.length];
}
