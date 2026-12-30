/** Display-only number/date formatting shared by the Phase 4 components.
 * All arithmetic lives in `lib/dashboard.ts` — these never compute.
 *
 * Numeric display convention: amounts and stats are always right-aligned
 * with tabular figures — put `NUMERIC_CLASS` on the cell/element. */

export const NUMERIC_CLASS = 'text-right tabular-nums';

export function formatNumber(value: number, decimals = 2): string {
  return value.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatInr(value: number, showSign = false): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const sign = showSign ? (value < 0 ? '−' : '+') : value < 0 ? '−' : '';
  return `${sign}₹${formatted}`;
}

/** Whole rupees, for overview figures where paise are noise (₹3,387).
 * The ledger keeps exact paise. */
export function formatInrWhole(value: number): string {
  const rounded = Math.round(Math.abs(value));
  const sign = value < 0 && rounded > 0 ? '−' : '';
  return `${sign}₹${rounded.toLocaleString('en-IN')}`;
}

/** Spendium reads Indian bank statements, so "today" on the server means
 * today in India, not in UTC (a server on UTC is 5½ hours behind). */
export const APP_TIME_ZONE = 'Asia/Kolkata';

/** YYYY-MM-DD for the calendar day `date` falls on in `timeZone` (the
 * runtime's own zone when omitted). Never `toISOString().slice(0, 10)`:
 * that is the UTC day, which is yesterday from midnight to 5:30 am IST. */
export function localIsoDate(date: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatDay(iso: string): string {
  const [, month, day] = iso.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(day)} ${months[Number(month) - 1] ?? month}`;
}

export function formatFullDay(iso: string): string {
  const [year] = iso.split('-');
  return `${formatDay(iso)} ${year}`;
}

export function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mi = Number(m) - 1;
  return `${months[mi] ?? m} ${y}`;
}

/** DD/MM/YY for compact table display (e.g. 25/09/26). */
export function formatDateShort(iso: string): string {
  const [year, month, day] = iso.split('-');
  if (!year || !month || !day) return iso;
  return `${day}/${month}/${year.slice(2)}`;
}
