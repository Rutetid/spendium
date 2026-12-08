/**
 * Display-only vendor names from raw bank narrations. NEVER stored, never
 * sent anywhere: the raw `particulars` stay the source of truth and are
 * always one click away in the UI.
 *
 *   UPIAR/626…/DR/Kanishka/SBIN/ 912…@ib     → Kanishka
 *   UPIAB/104…/CR/GROWW IN/HDFC/groww.bal…   → Groww In
 *   NEFT:GR0WW INVEST TECH PVTLTD - DSCN…    → Gr0ww Invest Tech Pvtltd
 *   IMPSAB/123…/GrowwInvest Tech P/456…      → GrowwInvest Tech P
 *   POS:FLIPKARTPAYMEN/GURGAON/123…          → Flipkartpaymen
 *   Sms Charges For Sept Qtr ,2026           → (unchanged)
 */
const UPI = /^UPI[A-Z]{0,3}\/[^/]*\/(?:DR|CR)\/([^/]+)/i;
const NEFT_IMPS_RTGS = /^(?:NEFT|RTGS|IMPS)[A-Z]*[:/-]\s*([^-/]+)/i;
const IMPS_SLASH = /^IMPS[A-Z]*\/\d+\/([^/]+)/i;
const POS = /^POS[:/]\s*([^/]+)/i;

function tidy(name: string): string {
  let out = name.replace(/\s+/g, ' ').trim();
  out = out.replace(/^www\.?/i, '');
  // Re-case only when the bank shouted or whispered; keep mixed case as is.
  if (out === out.toUpperCase() || out === out.toLowerCase()) {
    out = out
      .toLowerCase()
      .replace(/(^|[\s&.(])([a-z])/g, (_, pre: string, ch: string) => pre + ch.toUpperCase());
  }
  return out;
}

export function prettyVendor(particulars: string): string {
  const raw = particulars.trim();
  const match =
    raw.match(UPI) ?? raw.match(IMPS_SLASH) ?? raw.match(NEFT_IMPS_RTGS) ?? raw.match(POS);
  const name = match?.[1]?.trim();
  if (name && /[a-z]/i.test(name)) return tidy(name);
  return raw;
}
