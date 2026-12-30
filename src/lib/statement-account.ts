/**
 * Which account a statement belongs to, read from its top section (above
 * the table header) just before parse-statement cuts that section away.
 *
 * Only two facts ever leave this module: the bank's IFSC prefix and the last
 * four digits of the account number. Names, addresses, the full number and
 * everything else in the top section are dropped here.
 *
 * The bank list below names banks for display only. It never decides how a
 * statement is parsed.
 */

export interface DetectedAccount {
  /** 4-letter IFSC prefix (SBIN, HDFC, ...), or null when none was found. */
  bankCode: string | null;
  /** Last four digits of the account number, or null. */
  last4: string | null;
}

interface BankInfo {
  name: string;
  /** Full names as printed on statements, lowercase. Longest are tried first. */
  printed: string[];
}

const BANKS: Record<string, BankInfo> = {
  SBIN: { name: 'SBI', printed: ['state bank of india'] },
  HDFC: { name: 'HDFC Bank', printed: ['hdfc bank'] },
  ICIC: { name: 'ICICI Bank', printed: ['icici bank'] },
  UTIB: { name: 'Axis Bank', printed: ['axis bank'] },
  KKBK: { name: 'Kotak', printed: ['kotak mahindra bank'] },
  UBIN: { name: 'Union Bank', printed: ['union bank of india'] },
  PUNB: { name: 'PNB', printed: ['punjab national bank'] },
  BARB: { name: 'Bank of Baroda', printed: ['bank of baroda'] },
  CNRB: { name: 'Canara Bank', printed: ['canara bank'] },
  BKID: { name: 'Bank of India', printed: ['bank of india'] },
  MAHB: { name: 'Bank of Maharashtra', printed: ['bank of maharashtra'] },
  IDIB: { name: 'Indian Bank', printed: ['indian bank'] },
  IOBA: { name: 'Indian Overseas Bank', printed: ['indian overseas bank'] },
  UCBA: { name: 'UCO Bank', printed: ['uco bank'] },
  CBIN: { name: 'Central Bank', printed: ['central bank of india'] },
  PSIB: { name: 'Punjab & Sind Bank', printed: ['punjab & sind bank', 'punjab and sind bank'] },
  YESB: { name: 'Yes Bank', printed: ['yes bank'] },
  INDB: { name: 'IndusInd Bank', printed: ['indusind bank'] },
  IDFB: { name: 'IDFC First', printed: ['idfc first bank'] },
  FDRL: { name: 'Federal Bank', printed: ['federal bank'] },
  RATN: { name: 'RBL Bank', printed: ['rbl bank'] },
  AUBL: { name: 'AU Bank', printed: ['au small finance bank'] },
  BDBL: { name: 'Bandhan Bank', printed: ['bandhan bank'] },
  ESFB: { name: 'Equitas', printed: ['equitas small finance bank'] },
  KARB: { name: 'Karnataka Bank', printed: ['karnataka bank'] },
  KVBL: { name: 'Karur Vysya', printed: ['karur vysya bank'] },
  SIBL: { name: 'South Indian Bank', printed: ['south indian bank'] },
  CIUB: { name: 'City Union Bank', printed: ['city union bank'] },
  TMBL: { name: 'TMB', printed: ['tamilnad mercantile bank'] },
  JAKA: { name: 'J&K Bank', printed: ['jammu and kashmir bank', 'j&k bank'] },
  DLXB: { name: 'Dhanlaxmi', printed: ['dhanlaxmi bank'] },
  DBSS: { name: 'DBS', printed: ['dbs bank'] },
  HSBC: { name: 'HSBC', printed: ['hsbc'] },
  SCBL: { name: 'Standard Chartered', printed: ['standard chartered'] },
  CITI: { name: 'Citi', printed: ['citibank'] },
  PYTM: { name: 'Paytm Bank', printed: ['paytm payments bank'] },
  AIRP: { name: 'Airtel Bank', printed: ['airtel payments bank'] },
  FINO: { name: 'Fino Bank', printed: ['fino payments bank'] },
  IPOS: { name: 'India Post Bank', printed: ['india post payments bank'] },
};

const PRINTED_NAMES: { code: string; re: RegExp; length: number }[] = Object.entries(BANKS)
  .flatMap(([code, info]) =>
    info.printed.map((p) => ({
      code,
      re: new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}\\b`, 'i'),
      length: p.length,
    })),
  )
  .sort((a, b) => b.length - a.length);

/** Display name for an IFSC prefix; unknown prefixes show as themselves. */
export function bankName(code: string | null): string | null {
  if (!code) return null;
  return BANKS[code]?.name ?? code;
}

/** Default account name: "SBI ••7890", "SBI", "Account ••7890". */
export function defaultAccountName(account: DetectedAccount): string {
  const bank = bankName(account.bankCode);
  if (bank && account.last4) return `${bank} ••${account.last4}`;
  if (bank) return bank;
  if (account.last4) return `Account ••${account.last4}`;
  return 'My account';
}

const IFSC_RE = /\b([A-Z]{4})0[A-Z0-9]{6}\b/;

/**
 * "Account Number", "A/c No.", "Acct #", "Savings Account No"... "account"
 * alone counts too, but only when a number follows, so "Account Type :
 * SAVINGS" and "Account Statement" don't.
 */
const ACCOUNT_LABEL_RE =
  /\b(?:a\s*\/\s*c|acct|account)\b(?:\s*(?:no|num|number)\b)?\.?\s*[:\-#]?\s*/i;

/** A printed account number: 9–18 digits, or a masked one. */
function last4Of(token: string): string | null {
  const compact = token.replace(/[\s-]/g, '');
  if (/^\d{9,18}$/.test(compact)) return compact.slice(-4);
  // Masked: XXXXXX7890, ****7890, or with leading digits kept: 4417XXXXXX0938.
  if (/^\d{0,6}[Xx*•]{2,}\d{4,}$/.test(compact)) return compact.slice(-4);
  return null;
}

/** The run of number-like characters at the start of `text`. */
function leadingNumber(text: string): string {
  return /^[Xx*•\d][Xx*•\d\s-]*/.exec(text)?.[0].trim() ?? '';
}

function findLast4(lines: readonly string[]): string | null {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const label = new RegExp(ACCOUNT_LABEL_RE.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = label.exec(line))) {
      const rest = line.slice(m.index + m[0].length);
      const found = last4Of(leadingNumber(rest));
      if (found) return found;
      // Label alone at the end of its line, value on the next line.
      if (rest.trim() === '' && i + 1 < lines.length) {
        const next = last4Of(leadingNumber(lines[i + 1].trim()));
        if (next) return next;
      }
      if (label.lastIndex === m.index) label.lastIndex++;
    }
  }
  return null;
}

function findBankCode(lines: readonly string[]): string | null {
  for (const line of lines) {
    const m = IFSC_RE.exec(line.toUpperCase());
    if (m) return m[1];
  }
  const all = lines.join('\n');
  for (const { code, re } of PRINTED_NAMES) if (re.test(all)) return code;
  return null;
}

/** Bank and last 4 digits from the lines above the table header. */
export function detectAccount(topLines: readonly string[]): DetectedAccount {
  return { bankCode: findBankCode(topLines), last4: findLast4(topLines) };
}
