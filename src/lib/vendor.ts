/**
 * Vendor names from raw bank narrations. Display names are NEVER stored and
 * never sent anywhere: the raw `particulars` stay the source of truth and
 * are always one click away in the UI. The untidied name doubles as the
 * parser's in-memory counterparty.
 *
 *   UPIAR/626…/DR/Kanishka/SBIN/ 912…@ib     → Kanishka
 *   UPIAB/104…/CR/GROWW IN/HDFC/groww.bal…   → Groww In
 *   NEFT:GR0WW INVEST TECH PVTLTD - DSCN…    → Gr0ww Invest Tech Pvtltd
 *   IMPSAB/123…/GrowwInvest Tech P/456…      → GrowwInvest Tech P
 *   POS:FLIPKARTPAYMEN/GURGAON/123…          → Flipkartpaymen
 *   UPI/RAVI KUMAR/UBIN/4786…/Payment from   → Ravi Kumar
 *   Recd:IMPS/6305…/PRIYA S/KKBK/…           → Priya S
 *   PCI/6318/EXAMPLESHOP.COM/…               → Exampleshop
 *   NACH-MUT-DR-ACME INVEST TECH PR-9EHQ…    → Acme Invest Tech
 *   Sms Charges For Sept Qtr ,2026           → (unchanged)
 */
const UPI = /^UPI[A-Z]{0,3}\/(.*)$/i;
const NEFT_IMPS_RTGS = /^(?:NEFT|RTGS|IMPS)[A-Z]*[:/-]\s*([^-/]+)/i;
const IMPS_SLASH = /^IMPS[A-Z]*\/\d+\/([^/]+)/i;
/** Card spends: POS:SHOP/… or PCI/6318/SHOP.COM/… (channel, optional card digits, merchant). */
const CARD = /^(?:POS|PCI|PCD)[:/]\s*(?:\d{4}\/)?([^/]+)/i;
/** Mandates: NACH-MUT-DR-ACME INVEST TECH PR-9EHQ49KJ5OFQIB → the payee before the mandate ref. */
const MANDATE = /^(?:NACH|ACH|ECS)(?:[-/:][A-Z]{2,4})*?[-/:](?:DR|CR)[-/:]([^/]+)/i;
/** "Recd:" / "Sent:" style prefixes some banks put before the channel. */
const DIRECTION_PREFIX = /^[A-Za-z]{2,5}:\s*(?=(?:UPI|IMPS|NEFT|RTGS)\b)/i;

/**
 * UPI narrations put the name in different places: UPIAR/ref/DR/name/…,
 * UPI/DR/ref/name/…, UPI/name/bank/ref/…. With a DR/CR marker the name
 * follows it (past a long reference number); without one, it follows any
 * leading reference numbers.
 */
function upiName(rest: string): string | undefined {
  const segments = rest.split('/').map((s) => s.trim());
  const marker = segments.slice(0, 3).findIndex((s) => /^(?:DR|CR)$/i.test(s));
  let i = marker + 1;
  if (marker >= 0) {
    if (/^\d{6,}$/.test(segments[i] ?? '')) i++;
  } else {
    while (i < segments.length && /^\d+$/.test(segments[i])) i++;
  }
  return segments[i];
}

/** Drops a trailing mandate / reference token (long, with digits) from a payee. */
function withoutTrailingRef(name: string): string {
  return name.replace(/\s+\S*\d\S*$/, (tail) => (tail.trim().length >= 8 ? '' : tail));
}

function tidy(name: string): string {
  let out = name.replace(/\s+/g, ' ').trim();
  out = out.replace(/^www\.?/i, '').replace(/\.(?:com|in|co\.in|net|org)$/i, '');
  // Re-case only when the bank shouted or whispered; keep mixed case as is.
  if (out === out.toUpperCase() || out === out.toLowerCase()) {
    out = out
      .toLowerCase()
      .replace(/(^|[\s&.(])([a-z])/g, (_, pre: string, ch: string) => pre + ch.toUpperCase());
  } else {
    // Mixed, like "Mr RAMESH RATH": re-case only the shouted words.
    out = out.replace(/\b[A-Z]{3,}\b/g, (w) => w[0] + w.slice(1).toLowerCase());
  }
  return out;
}

/**
 * The payee or payer as the bank printed it (not re-cased), or null when the
 * narration has no recognisable name. The parser keeps this as a row's
 * counterparty; prettyVendor tidies it for display.
 */
export function vendorName(particulars: string): string | null {
  const text = particulars.trim().replace(DIRECTION_PREFIX, '');
  const upi = text.match(UPI);
  const mandate = text.match(MANDATE);
  const name = upi
    ? upiName(upi[1])
    : mandate
      ? withoutTrailingRef(mandate[1].trim())
      : (text.match(IMPS_SLASH) ?? text.match(NEFT_IMPS_RTGS) ?? text.match(CARD))?.[1]?.trim();
  return name && /[a-z]/i.test(name) ? name.trim() : null;
}

/**
 * Narrations the bank writes itself (interest, deposits, ATM, charges,
 * branch transfers) carry no payee, and printing them raw shows account and
 * reference numbers. Each gets a plain label for display and a `key`: a
 * piece of the raw narration (normalised) that every row of that kind
 * contains, so rules and vendor grouping still match by substring.
 */
interface BankEvent {
  label: string;
  key: string;
}

const KEY = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

const BANK_EVENTS: [RegExp, (m: RegExpMatchArray, text: string) => BankEvent][] = [
  // 520191053415260:Int.Pd:16-09-2026 to 15-12-2026
  [/\bInt\.?\s?Pd\b/i, () => ({ label: 'Interest paid', key: 'intpd' })],
  [/^CREDIT INTEREST\b/i, () => ({ label: 'Interest credited', key: 'creditinterest' })],
  // TAX FOR TD…/INT FOR TD…/…/TRANSFER FROM…TDR …CLOSURE ON 15/10/2026
  [
    /^TAX FOR TD/i,
    (_, text) =>
      // Maturity pays principal and interest together, so "interest" alone
      // would mislabel a large credit.
      /CLOSURE/i.test(text)
        ? { label: 'Fixed deposit closed', key: 'taxfortd' }
        : { label: 'Fixed deposit', key: 'taxfortd' },
  ],
  [/\bATM\s*WDL\b/i, () => ({ label: 'ATM withdrawal', key: 'atmwdl' })],
  // BRANCH : X/MERCHNT:00359443 INDRAPRASTHA CANCERSO NORTH D IN POS TXNSEQ NO …
  [
    /MERCHNT:\s*\S+\s+(.+?)\s+(?:IN\s+)?POS\b/i,
    (m) => {
      const words = m[1].trim().split(/\s+/);
      // "RGCIRC DELHIIN": a city glued to the country code ends some names.
      if (words.length > 1 && /^[A-Z]{3,}IN$/.test(words[words.length - 1])) words.pop();
      const name = words.join(' ');
      return { label: tidy(name), key: KEY(name) };
    },
  ],
  // …/RTGS/SBIN/IDIBR5202…/PANKAJ K/Fund Tra/…
  [
    /\/(?:RTGS|NEFT|IMPS)\/[A-Z]{4}\/[A-Z0-9]+\/([^/]*[A-Za-z][^/]*)/i,
    (m) => ({ label: tidy(m[1]), key: KEY(m[1]) }),
  ],
  [/^PENSION\b/i, () => ({ label: 'Pension', key: 'pension' })],
  [/^REFUND\b/i, () => ({ label: 'Refund', key: 'refund' })],
  [/DECLINE FEE/i, () => ({ label: 'Card decline fee', key: 'declinefee' })],
  [/^SMS CHARGES\b/i, () => ({ label: 'SMS charges', key: 'smscharges' })],
  // No payee and nothing stable to group by: a key for this row alone, since
  // a bare 'upi' rule would catch every UPI payment.
  [/^UPI\s+\d+/i, (_, text) => ({ label: 'UPI payment', key: KEY(text) })],
  // TRTR/0APY45773612/24-12-2026 14:42:00/GBM: Atal Pension Yojana instalment
  [/\/\d*APY\d/i, () => ({ label: 'Atal Pension Yojana', key: 'apy' })],
];

/** A segment that is only bookkeeping: references, dates, branch, amounts. */
const NOISE =
  /^(?:BRANCH\b|Txn Amt|Charges|Chq No|TRANSFER (?:FROM|TO)\b|Value Date)|\d{6,}|^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|^(?:UPI[A-Z]{0,3}|DR|CR|[A-Z]{4})$/i;

function bankEvent(text: string): BankEvent | null {
  for (const [pattern, make] of BANK_EVENTS) {
    const m = text.match(pattern);
    if (m) return make(m, text);
  }
  // Otherwise, the first segment that reads like a name (often a person
  // on a branch transfer), else the branch itself.
  const segment = text
    .split('/')
    .map((s) => s.trim())
    .find((s) => /[a-z]{2}/i.test(s) && !NOISE.test(s));
  if (segment) return { label: tidy(segment), key: KEY(segment) };
  if (/^BRANCH\b/i.test(text)) return { label: 'Branch transaction', key: KEY(text) };
  return null;
}

/** Long numbers (account, card, reference) cut to their last four. */
function maskNumbers(text: string): string {
  return text.replace(/\d{8,}/g, (n) => `••${n.slice(-4)}`);
}

export function prettyVendor(particulars: string): string {
  const name = vendorName(particulars);
  if (name) return tidy(name);
  const text = particulars.trim();
  return bankEvent(text)?.label ?? maskNumbers(text);
}

/**
 * The normalised key a vendor-wide rule or review group is built from. It's
 * always a substring of `normalizeMatchKey(particulars)` (rules match that
 * way), which a friendly label like "Interest paid" would not be.
 */
export function vendorMatchKey(particulars: string): string {
  const name = vendorName(particulars);
  if (name) return KEY(tidy(name));
  const event = bankEvent(particulars.trim());
  return event ? event.key : KEY(particulars);
}
