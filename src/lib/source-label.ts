/**
 * Where a transaction came from, in words: the same wording in the table,
 * the row's details and anywhere else that names a row's source. Pure.
 */
import { accountLabel, type AccountSummary } from './accounts';
import { formatDay, formatFullDay, localIsoDate } from './format';

/** What the source label needs to know about an upload. */
export interface UploadInfo {
  id: string;
  uploadedAt: string;
  fileName: string | null;
  firstDate: string | null;
  lastDate: string | null;
}

interface SourceRow {
  accountId: string;
  statementId: string;
  sourcePage: number | null;
}

export interface SourceParts {
  /** "HDFC Savings ••4411", or "Unknown account" if it's gone from the list. */
  account: string;
  /** "Statement 1 Nov – 30 Nov 2026 (nov.pdf), uploaded 3 Dec", or null before uploads load. */
  statement: string | null;
  /** "page 2", or null when the page wasn't recorded. */
  page: string | null;
}

export function accountName(accountId: string, accounts: readonly AccountSummary[]): string {
  const account = accounts.find((a) => a.id === accountId);
  return account ? accountLabel(account) : 'Unknown account';
}

function span(first: string | null, last: string | null): string | null {
  if (!first || !last) return null;
  if (first === last) return formatFullDay(first);
  const sameYear = first.slice(0, 4) === last.slice(0, 4);
  return `${sameYear ? formatDay(first) : formatFullDay(first)} – ${formatFullDay(last)}`;
}

export function sourceParts(
  row: SourceRow,
  accounts: readonly AccountSummary[],
  uploads: readonly UploadInfo[] | undefined,
): SourceParts {
  const upload = uploads?.find((u) => u.id === row.statementId);
  let statement: string | null = null;
  if (upload) {
    const covered = span(upload.firstDate, upload.lastDate);
    statement = [
      covered ? `Statement ${covered}` : 'Statement',
      upload.fileName ? ` (${upload.fileName})` : '',
      `, uploaded ${formatDay(localIsoDate(new Date(upload.uploadedAt)))}`,
    ].join('');
  }
  return {
    account: accountName(row.accountId, accounts),
    statement,
    page: row.sourcePage ? `page ${row.sourcePage}` : null,
  };
}

/** "HDFC Savings ••4411 · Statement … · page 2" on one line. */
export function sourceLabel(
  row: SourceRow,
  accounts: readonly AccountSummary[],
  uploads: readonly UploadInfo[] | undefined,
): string {
  const parts = sourceParts(row, accounts, uploads);
  return [parts.account, parts.statement, parts.page].filter(Boolean).join(' · ');
}

/** "Moved to SBI ••2203 on 4 Dec" / "Moved in from HDFC ••4411 on 3 Dec". */
export function transferLine(
  row: { type: 'debit' | 'credit' },
  partner: { accountId: string; date: string },
  accounts: readonly AccountSummary[],
): string {
  const where = accountName(partner.accountId, accounts);
  return row.type === 'debit'
    ? `Moved to ${where} on ${formatDay(partner.date)}`
    : `Moved in from ${where} on ${formatDay(partner.date)}`;
}
