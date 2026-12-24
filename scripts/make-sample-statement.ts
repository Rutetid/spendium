/**
 * Builds public/sample-statement.pdf: a made-up two-month statement people
 * can try Spendium with instead of uploading their own.
 *
 * Every detail is invented: the bank ("Kestrel Bank"), the account holder,
 * the account and reference numbers, the payees and every amount. Only the
 * table layout follows a real Indian bank statement (SI, Date, Particulars,
 * Chq Num, Withdrawal, Deposit, Balance with two-line narrations), so the
 * parser treats it like the real thing. A seeded generator keeps the output
 * identical from run to run.
 *
 * The page is laid out as HTML and printed to PDF by headless Firefox over
 * WebDriver BiDi, so the PDF has real text, like a bank-generated one.
 *
 *   node --import tsx scripts/make-sample-statement.ts
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const OUT = fileURLToPath(new URL('../public/sample-statement.pdf', import.meta.url));

/* ── Seeded randomness ────────────────────────────────────────────────── */

let seed = 0x5eed2026;
function rand() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
const digits = (n: number) => Array.from({ length: n }, (_, i) => (i === 0 ? 1 + Math.floor(rand() * 9) : Math.floor(rand() * 10))).join('');
/** Whole rupees, or paise when `paise`. */
const amount = (lo: number, hi: number, paise = false) =>
  paise ? Math.round(between(lo, hi) * 100) / 100 : Math.round(between(lo, hi));

/* ── Transactions ─────────────────────────────────────────────────────── */

interface Txn {
  /** Day index from 1 Sep 2026. */
  day: number;
  narration: string;
  debit?: number;
  credit?: number;
}

const upiDr = (payee: string, bank: string, vpa: string) => `UPIAB/${digits(12)}/DR/${payee}/${bank}/${vpa}`;
const upiCr = (payee: string, bank: string, vpa: string) => `UPIAR/${digits(12)}/CR/${payee}/${bank}/${vpa}`;

/** Everyday spends: [weight, make]. */
const EVERYDAY: [number, () => Omit<Txn, 'day'>][] = [
  [9, () => ({ narration: upiDr('Swiggy', 'YESB', 'swiggy.food@ybl'), debit: amount(160, 640) })],
  [7, () => ({ narration: upiDr('Zomato', 'HDFC', 'zomato.order@hdfcbank'), debit: amount(180, 720) })],
  [7, () => ({ narration: upiDr('Blinkit', 'HDFC', 'blinkit.pay@hdfcbank'), debit: amount(90, 880) })],
  [4, () => ({ narration: upiDr('Zepto', 'ICIC', 'zepto.mart@icici'), debit: amount(110, 640) })],
  [6, () => ({ narration: upiDr('Uber India', 'AXIS', 'uber.rides@axisbank'), debit: amount(96, 430, true) })],
  [5, () => ({ narration: upiDr('Rapido', 'YESB', 'rapido.bike@ybl'), debit: amount(42, 168) })],
  [8, () => ({ narration: upiDr('Sri Sai Tea Stall', 'YESB', `Q${digits(9)}@ybl`), debit: pick([10, 15, 20, 25, 30, 40, 50]) })],
  [6, () => ({ narration: upiDr('Annapurna Kirana', 'PYTM', `paytmqr${digits(8)}@paytm`), debit: amount(24, 260) })],
  [2, () => ({ narration: upiDr('Apollo Pharmacy', 'ICIC', 'apollopharmacy@icici'), debit: amount(140, 920, true) })],
  [3, () => ({ narration: upiDr('Amazon Pay', 'YESB', 'amazon.pay@ybl'), debit: amount(249, 2400) })],
  [2, () => ({ narration: upiDr('Flipkart', 'YESB', 'flipkart.pay@ybl'), debit: amount(299, 3100) })],
  [1, () => ({ narration: upiDr('Myntra', 'HDFC', 'myntra.pay@hdfcbank'), debit: amount(499, 2600) })],
];
const everyday = () => {
  const total = EVERYDAY.reduce((n, [w]) => n + w, 0);
  let r = rand() * total;
  for (const [w, make] of EVERYDAY) if ((r -= w) < 0) return make();
  return EVERYDAY[0][1]();
};

function buildTransactions(): Txn[] {
  const txns: Txn[] = [];
  const add = (day: number, t: Omit<Txn, 'day'>) => txns.push({ day, ...t });

  for (const [m, start, label] of [
    [0, 0, 'SEP'],
    [1, 30, 'OCT'],
  ] as const) {
    const neft = `N${start + 244}26${digits(6)}`;
    add(start + 0, { narration: `NEFT/${neft}/NORTHBEAM TECH/SALARY ${label}`, credit: 86_420 });
    add(start + 1, { narration: upiDr('Ramesh Kumar', 'SBIN', 'rameshkumar.rent@oksbi'), debit: 24_000 });
    add(start + 2, { narration: upiDr('GROWW', 'HDFC', 'groww.brk@validhdfc'), debit: 5_000 });
    add(start + 4, { narration: upiDr('Sunita Devi', 'BARB', 'sunitadevi84@okbizaxis'), debit: 4_500 });
    add(start + 7, { narration: upiDr('Airtel Postpaid', 'AIRP', 'airtelpostpaid@airtel'), debit: 599 });
    add(start + 11, { narration: upiDr('BESCOM', 'HDFC', 'bescom.billdesk@hdfcbank'), debit: amount(980, 1480, true) });
    add(start + 14, { narration: upiDr('Netflix', 'ICIC', 'netflix.in@icici'), debit: 199 });
    add(start + 19, { narration: upiDr('Spotify', 'ICIC', 'spotify.in@icici'), debit: 119 });
    add(start + 22 + m, { narration: upiDr('Jio Prepaid', 'YESB', 'jio.recharge@ybl'), debit: 349 });
  }

  // Weekly groceries, fuel every ten days or so.
  for (let d = 5; d < 61; d += 7) add(d, { narration: upiDr('DMart Avenue Supermarts', 'HDFC', 'dmart.hsr@hdfcbank'), debit: amount(1_180, 3_260, true) });
  for (let d = 3; d < 61; d += pick([9, 10, 11])) add(d, { narration: upiDr('Indian Oil HSR Fuel', 'ICIC', `ioc${digits(6)}@icici`), debit: pick([500, 700, 1_000, 1_200]) });

  // Things that give Review something to ask: a shared dinner paid back, a
  // friend's money passed through, a refund, a trip, cash.
  add(12, { narration: upiDr('The Copper Pot', 'HDFC', 'copperpot.blr@hdfcbank'), debit: 3_480 });
  add(13, { narration: upiCr('Priya Sharma', 'ICIC', 'priyasharma.92@okicici'), credit: 1_160 });
  add(13, { narration: upiCr('Karan Iyer', 'HDFC', 'karaniyer@okhdfcbank'), credit: 1_160 });
  add(20, { narration: upiCr('Vikram Nair', 'SBIN', 'vikramnair@oksbi'), credit: 6_000 });
  add(21, { narration: upiDr('Vikram Nair', 'SBIN', 'vikramnair@oksbi'), debit: 6_000 });
  add(26, { narration: upiDr('IRCTC', 'SBIN', 'irctc.uts@sbi'), debit: 1_845.6 });
  add(33, { narration: upiCr('Myntra', 'HDFC', 'myntra.refund@hdfcbank'), credit: 1_299 });
  add(38, { narration: upiDr('BookMyShow', 'ICIC', 'bookmyshow@icici'), debit: 640 });
  add(41, { narration: `ATW/${digits(6)}/KESTREL BANK ATM HSR LAYOUT/BENGALURU`, debit: 2_000 });
  add(47, { narration: upiDr('Priya Sharma', 'ICIC', 'priyasharma.92@okicici'), debit: 750 });
  add(52, { narration: upiDr('Cult Fitness', 'YESB', 'cultfit@ybl'), debit: 1_499 });
  add(29, { narration: 'SB INT:01-07-2026 TO 30-09-2026', credit: 318 });
  add(29, { narration: 'SMS ALERT CHGS JUL-SEP 2026', debit: 17.7 });

  // One to three everyday spends a day, fewer on some days.
  for (let d = 0; d < 61; d++) {
    const n = pick([0, 1, 1, 1, 2, 2, 2, 3]);
    for (let i = 0; i < n; i++) add(d, everyday());
  }

  // Stable sort keeps same-day order as added, with credits first on salary day.
  return txns.map((t, i) => ({ t, i })).sort((a, b) => a.t.day - b.t.day || a.i - b.i).map(({ t }) => t);
}

/* ── Layout ───────────────────────────────────────────────────────────── */

const OPENING = 38_214.55;
const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateOf = (day: number) => {
  const d = new Date(Date.UTC(2026, 8, 1 + day));
  return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The narration column wraps every 26 characters, mid-word, as the bank's
 * does, and stops after two lines. Readers join the lines with no space, so
 * a break is never put next to a space: if it would be, it moves back to
 * just after the last "/".
 */
const WRAP = 26;
function wrap(s: string): string[] {
  const lines: string[] = [];
  let rest = s;
  while (rest.length > WRAP) {
    let cut = WRAP;
    const head = rest.slice(0, cut);
    const slash = head.lastIndexOf('/');
    if ((head.slice(slash + 1).includes(' ') || rest[cut] === ' ') && slash > 0) cut = slash + 1;
    lines.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  lines.push(rest);
  // Like the bank, keep two lines and drop the rest of a long narration.
  return lines.slice(0, 2);
}

interface Row {
  si: number;
  date: string;
  lines: string[];
  debit: string;
  credit: string;
  balance: string;
}

function rows(txns: Txn[]) {
  let balance = OPENING;
  const out: Row[] = [{ si: 1, date: '', lines: ['Opening Balance'], debit: '', credit: '', balance: `${money(balance)} Cr` }];
  let totalDr = 0;
  let totalCr = 0;
  for (const t of txns) {
    balance = Math.round((balance - (t.debit ?? 0) + (t.credit ?? 0)) * 100) / 100;
    if (balance < 0) throw new Error(`balance went negative on day ${t.day}`);
    totalDr += t.debit ?? 0;
    totalCr += t.credit ?? 0;
    out.push({
      si: out.length + 1,
      date: dateOf(t.day),
      lines: wrap(t.narration),
      debit: t.debit ? money(t.debit) : '',
      credit: t.credit ? money(t.credit) : '',
      balance: `${money(balance)} Cr`,
    });
  }
  return { rows: out, closing: balance, totalDr, totalCr };
}

const LOGO = `
<div class="logo">
  <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
    <circle cx="15" cy="15" r="14" fill="#0f5c63"/>
    <path d="M6 18 C 11 9, 18 7, 25 9 C 20 11, 17 14, 15 20 C 13 17, 10 16, 6 18 Z" fill="#f2b33d"/>
  </svg>
  <div><div class="logo-name">Kestrel Bank</div><div class="logo-tag">Banking that keeps pace</div></div>
</div>`;

const DETAILS: [string, string, string, string, string, string][] = [
  ['Name &amp; Address :', '', 'Customer ID :', '7348261905', 'Branch :', 'BENGALURU-HSR LAYOUT'],
  ['ARJUN MEHRA', '', 'Account Number :', '4417XXXXXX0938', 'IFSC :', 'KSTL0002417'],
  ['FLAT 302 PALM GROVE APTS', '', 'Account Open', '14-06-2019', 'MICR :', '560921047'],
  ['14TH CROSS RD HSR LAYOUT', '', 'Account Type :', 'SBA', '', ''],
  ['BENGALURU', '', 'Nomination', 'Y', '', ''],
  ['KARNATAKA', '', 'Re KYC Due Date :', '11-03-2031', 'Phone :', '98XXXXXX47'],
  ['560102', 'INDIA', 'Generated Date :', '01-11-2026', 'E-Mail :', 'ar****@example.com'],
];

/**
 * All rows go into one hidden list; a small script in the page moves them
 * onto A4 pages until each is full, then numbers the pages. The browser
 * measures, so no row ever runs past a page's footer.
 */
function html(): string {
  const { rows: all, closing, totalDr, totalCr } = rows(buildTransactions());

  const head = `<thead><tr><th class="si">SI</th><th class="date">Date</th><th class="part">Particulars</th><th class="chq">Chq Num</th><th class="amt">Withdrawal</th><th class="amt">Deposit</th><th class="bal">Balance</th></tr></thead>`;
  const rowHtml = all
    .map(
      (r) =>
        `<tr><td class="c">${r.si}</td><td class="c">${r.date}</td><td class="part">${r.lines.map(esc).join('<br>')}</td><td></td><td class="r">${r.debit}</td><td class="r">${r.credit}</td><td class="r">${r.balance}</td></tr>`,
    )
    .join('');
  const foot = `<div class="foot"><span>Sample statement made for the Spendium demo. Kestrel Bank and this account are fictional.</span><span class="num"></span></div>`;
  const details = `<table class="details">${DETAILS.map((r) => `<tr>${r.map((c, i) => `<td class="${i === 2 || i === 4 ? 'k' : ''}">${c}</td>`).join('')}</tr>`).join('')}</table>`;

  const summary = `
<div class="summary">
  <h2>STATEMENT SUMMARY</h2>
  <table class="grid"><tr><th>Opening Balance</th><th>Total Withdrawals</th><th>Total Deposits</th><th>Closing Balance</th></tr>
  <tr><td>${money(OPENING)} Cr</td><td>${money(totalDr)}</td><td>${money(totalCr)}</td><td>${money(closing)} Cr</td></tr></table>
  <h2>OTHER DIGITAL PRODUCTS</h2>
  <table class="grid"><tr><th>Facility</th><th>SMS Alert</th><th>Debit Card</th><th>Internet Banking</th></tr><tr><td>Linked or not</td><td>Y</td><td>Y</td><td>Y</td></tr></table>
  <div class="note">This is a system generated statement and does not require signature.<br>
  Request to our customers for notifying immediately, if there is any discrepancy in the statement.<br>
  <b>This is a sample for demonstration. Kestrel Bank, the account holder and every transaction are invented.</b></div>
</div>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: 'Liberation Sans', Arial, sans-serif; color: #111; }
.page { width: 210mm; height: 297mm; padding: 12mm 8mm 0; position: relative; page-break-after: always; overflow: hidden; }
.page:last-of-type { page-break-after: auto; }
.logo { display: flex; align-items: center; justify-content: center; gap: 7px; margin-bottom: 9mm; }
.logo-name { font-size: 17pt; font-weight: 700; color: #0f5c63; letter-spacing: -0.2pt; line-height: 1; }
.logo-tag { font-size: 6.5pt; color: #55707a; margin-top: 2px; }
h1 { font-size: 9.5pt; text-align: center; margin: 0 0 6pt; font-weight: 700; }
h2 { font-size: 9.5pt; text-align: center; margin: 4mm 0 5pt; font-weight: 700; }
.details + h2 { margin-top: 20mm; }
.summary { margin-top: 8mm; }
table { border-collapse: collapse; width: 100%; font-size: 7.4pt; }
td, th { border: 0.6pt solid #333; }
.details td { height: 20pt; padding: 0 5pt; white-space: nowrap; }
.details td:nth-child(1) { width: 23%; } .details td:nth-child(2) { width: 9%; }
.details td:nth-child(3) { width: 17%; } .details td:nth-child(4) { width: 17%; }
.details td:nth-child(5) { width: 11%; } .details td:nth-child(6) { width: 23%; }
.details td.k { font-style: italic; text-align: right; }
.txn th { background: #cfe3f7; font-style: italic; font-weight: 400; height: 18pt; }
.txn td { height: 22pt; padding: 1pt 4pt; line-height: 9.4pt; vertical-align: middle; }
.txn .si { width: 5%; } .txn .date { width: 11%; } .txn .part { width: 30%; } .txn .chq { width: 11%; }
.txn td.part { white-space: nowrap; }
.txn .amt { width: 13%; } .txn .bal { width: 17%; }
td.c { text-align: center; } td.r { text-align: right; }
.grid th { background: #cfe3f7; font-style: italic; font-weight: 400; height: 16pt; }
.grid td { text-align: center; height: 18pt; }
.note { border: 0.6pt solid #333; margin-top: 10mm; padding: 14pt; text-align: center; font-size: 8pt; line-height: 13pt; }
.foot { position: absolute; left: 8mm; right: 8mm; bottom: 8mm; display: flex; justify-content: space-between; font-size: 6pt; color: #444; }
#source { display: none; }
</style></head><body>
<table id="source"><tbody>${rowHtml}</tbody></table>
<template id="logo">${LOGO}</template>
<template id="foot">${foot}</template>
<div id="pages"></div>
<template id="summary">${summary}</template>
<script>
  const pages = document.getElementById('pages');
  const tpl = (id) => document.getElementById(id).content.cloneNode(true);
  function newPage(first, table = true) {
    const page = document.createElement('section');
    page.className = 'page';
    page.append(tpl('logo'));
    if (first) {
      page.insertAdjacentHTML('beforeend', '<h1>DETAILS OF STATEMENT</h1>' + ${JSON.stringify(details)} +
        '<h2>STATEMENT OF ACCOUNT FOR THE PERIOD FROM 01-09-2026 TO 31-10-2026</h2>');
    }
    if (table) page.insertAdjacentHTML('beforeend', '<table class="txn">' + ${JSON.stringify(head)} + '<tbody></tbody></table>');
    page.append(tpl('foot'));
    pages.append(page);
    return page;
  }
  let page = newPage(true);
  for (const row of [...document.querySelectorAll('#source tr')]) {
    page.querySelector('.txn tbody').append(row);
    const limit = page.querySelector('.foot').getBoundingClientRect().top - 8;
    if (row.getBoundingClientRect().bottom > limit) {
      page = newPage(false);
      page.querySelector('.txn tbody').append(row);
    }
  }
  // The summary follows the last row, on the same page when it fits.
  const limitOf = (p) => p.querySelector('.foot').getBoundingClientRect().top - 8;
  page.insertBefore(tpl('summary'), page.querySelector('.foot'));
  if (page.querySelector('.summary').getBoundingClientRect().bottom > limitOf(page)) {
    const moved = page.querySelector('.summary');
    page = newPage(false, false);
    page.insertBefore(moved, page.querySelector('.foot'));
  }
  const all = document.querySelectorAll('.page');
  all.forEach((p, i) => { p.querySelector('.num').textContent = (i + 1) + ' of ' + all.length; });
  document.body.dataset.ready = 'yes';
</script>
</body></html>`;
}

/* ── Print with headless Firefox (WebDriver BiDi) ─────────────────────── */

async function printToPdf(htmlPath: string): Promise<Buffer> {
  const profile = mkdtempSync(path.join(tmpdir(), 'sample-ff-'));
  const port = 9341;
  const ff = spawn('firefox', ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', String(port)], {
    stdio: 'ignore',
  });
  try {
    let ws: WebSocket | undefined;
    for (let i = 0; i < 60 && !ws; i++) {
      await new Promise((r) => setTimeout(r, 500));
      ws = await new Promise<WebSocket | undefined>((resolve) => {
        const s = new WebSocket(`ws://127.0.0.1:${port}/session`);
        s.onopen = () => resolve(s);
        s.onerror = () => resolve(undefined);
      });
    }
    if (!ws) throw new Error('Firefox did not open its BiDi port.');

    let id = 0;
    const pending = new Map<number, (msg: { result?: unknown; error?: string; message?: string }) => void>();
    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data));
      pending.get(msg.id)?.(msg);
    };
    const send = <T>(method: string, params: object) =>
      new Promise<T>((resolve, reject) => {
        const n = ++id;
        pending.set(n, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error} ${msg.message}`)) : resolve(msg.result as T)));
        ws!.send(JSON.stringify({ id: n, method, params }));
      });

    await send('session.new', { capabilities: {} });
    const { context } = await send<{ context: string }>('browsingContext.create', { type: 'tab' });
    await send('browsingContext.navigate', { context, url: pathToFileURL(htmlPath).href, wait: 'complete' });
    const { data } = await send<{ data: string }>('browsingContext.print', {
      context,
      background: true,
      margin: { top: 0, bottom: 0, left: 0, right: 0 },
      page: { width: 21, height: 29.7 },
      shrinkToFit: false,
    });
    ws.close();
    return Buffer.from(data, 'base64');
  } finally {
    ff.kill();
    rmSync(profile, { recursive: true, force: true });
  }
}

async function main() {
  const dir = mkdtempSync(path.join(tmpdir(), 'sample-statement-'));
  const htmlPath = path.join(dir, 'statement.html');
  writeFileSync(htmlPath, html());
  try {
    const pdf = await printToPdf(htmlPath);
    writeFileSync(OUT, pdf);
    console.log(`wrote ${path.relative(process.cwd(), OUT)} (${Math.round(pdf.length / 1024)} KB)`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
