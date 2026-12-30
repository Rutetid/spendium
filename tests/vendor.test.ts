import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prettyVendor, vendorMatchKey } from '../src/lib/vendor';
import { normalizeMatchKey } from '../src/lib/parse-statement';

test('prettyVendor pulls the counterparty and re-cases only all-caps/all-lower names', () => {
  const cases: [string, string][] = [
    ['UPIAR/626125487845/DR/Kanishka/SBIN/ 9125923638@ib', 'Kanishka'],
    ['UPIAB/104085030998/CR/GROWW IN/HDFC/groww.balance@', 'Groww In'],
    ['UPIAR/626/DR/PATLIPUT/YESB/paytmqr6x60pe@', 'Patliput'],
    ['UPIAR/626/DR/lazypay/UTIB/lazypay.payu@a', 'Lazypay'],
    ['UPIAR/626/DR/AdityaK/SBIN/akhilesh.7131@', 'AdityaK'],
    ['UPIAR/626/DR/WWWMYNT/HDFC/myntra2.payu@h', 'Mynt'],
    ['UPIAR/626/DR/MS SNAN/YESB/ q035891465@yb', 'Ms Snan'],
    ['NEFT:GR0WW INVEST TECH PVTLTD - DSCNBA AXNH0001', 'Gr0ww Invest Tech Pvtltd'],
    ['IMPSAB/512345678/GrowwInvest Tech P/998877', 'GrowwInvest Tech P'],
    ['POS:FLIPKARTPAYMEN/GURGAON/123456', 'Flipkartpaymen'],
    ['Sms Charges For Sept Qtr ,2026', 'SMS charges'],
    // Name-first UPI, direction prefixes, card and mandate narrations (word-wrapped layouts).
    ['UPI/RAVI KUMAR/UBIN/478600000330/Payment from', 'Ravi Kumar'],
    ['UPI/Mr RAMESH RATH/UNBA/822400000913/Pay to Shop', 'Mr Ramesh Rath'],
    ['UPI/DR/624512345678/ZOMATO/zomato@hdfc', 'Zomato'],
    ['Recd:IMPS/630500000100/PRIYA S/KKBK/X1234/nov', 'Priya S'],
    ['PCI/6318/EXAMPLESHOP.COM/+1855700000126/00:30 (Value Date: 02-Nov-26)', 'Exampleshop'],
    ['NACH-MUT-DR-ACME INVEST TECH PR-9EHQ49KJ5OFQIB', 'Acme Invest Tech'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(prettyVendor(input), expected, input);
  }
});

test('prettyVendor falls back to the raw text when the name segment has no letters', () => {
  assert.equal(prettyVendor('UPIAR/1/DR/12345/SBIN/x'), 'UPIAR/1/DR/12345/SBIN/x');
});

// Bank-written narrations (synthetic numbers and names, real shapes).
const BANK_CASES: [string, string][] = [
  ['123456789012345:Int.Pd:16-09-2026 to 15-12-2026', 'Interest paid'],
  ['CREDIT INTEREST', 'Interest credited'],
  ['TAX FOR TD00000000001111 /INT FOR', 'Fixed deposit interest'],
  [
    'TAX FOR TD00000000002222 /INT FOR TD00000000033333/RIP0000000004 08 2025/ASHA VERMA/TRANSFER FROM1234567890TDR 0001234CLOSURE ON 15/10/2026/BRANCH : MG ROAD',
    'Fixed deposit closed',
  ],
  [
    'TRAN DATE -(MMDD) 0923TRAN TIME -(HHMMSS) 072000/SELF-+OPP CITY MALL DELHIIN/ATM WDL SEQ NO 626600000001 ATM IDDPCN0001 /BRANCH :MG ROAD',
    'ATM withdrawal',
  ],
  [
    'BRANCH : MG ROAD/MERCHNT:00351111 CITY CARE HOSPITAL NORTH D IN POS TXNSEQ NO 626200000001 TERMINAL-ID DL060001 /',
    'City Care Hospital North D',
  ],
  ['BRANCH : MG ROAD/MERCHNT:A0450001 MEDSTORE DELHIIN POS TXN SEQ NO 626800000001', 'Medstore'],
  [
    'TRANSFER TO 98900000001 Txn Amt.2,50,000.00 Charges..00/RTGS/SBIN/IDIBR52026110800000001/RAHUL M/Fund Tra/BRANCH : MG',
    'Rahul M',
  ],
  ['Txn Amt.1,00,000.00 Charges.44.00/RTGS/SBIN/IDIBR52026101500000002/ASHA VER/VERMA AS/BRANCH: MG ROAD/Chq No:000600001', 'Asha Ver'],
  ['0000000000005 07 2030/ASHA VERMA/TRANSFER FROM8000000001INT TRF FRM00000008000000001TO 00000020300000001/BRANCH : MG ROAD', 'Asha Verma'],
  ['PENSION SEP 26/BRANCH : MG ROAD', 'Pension'],
  ['REFUND/625000000001/6080000001', 'Refund'],
  ['CHRG-POS TXN DECLINE FEE/31-10-26/XX6318/HELP (Value Date: 01-Nov-26)', 'Card decline fee'],
  ['Sms Charges For Dec Qtr ,2026', 'SMS charges'],
  ['UPI 110600000001 DT', 'UPI payment'],
  ['TRTR/0APY45770001/24-12-2026 14:42:00/GBM', 'Atal Pension Yojana'],
  ['BRANCH : MG ROAD', 'Branch transaction'],
];

test('prettyVendor names bank-written narrations instead of printing account numbers', () => {
  for (const [input, expected] of BANK_CASES) assert.equal(prettyVendor(input), expected, input);
});

test('unrecognised narrations never show a long account or reference number', () => {
  assert.equal(prettyVendor('XYZ 123456789012 99'), 'XYZ ••9012 99');
});

test('vendorMatchKey is always part of the raw narration, so rules built from it match', () => {
  const all = [...BANK_CASES.map(([input]) => input), 'UPIAR/626/DR/WWWMYNT/HDFC/myntra2.payu@h', 'POS:FLIPKARTPAYMEN/GURGAON/123456'];
  for (const input of all) {
    const key = vendorMatchKey(input);
    assert.ok(key.length > 0 && normalizeMatchKey(input).includes(key), `${input} → ${key}`);
  }
  // Same kind of bank event, same key: one fix covers every interest credit.
  assert.equal(vendorMatchKey('111111111111111:Int.Pd:01-01-2026 to 31-03-2026'), vendorMatchKey('222:Int.Pd:x'));
});

test('a nameless UPI narration never yields a key that would catch every UPI payment', () => {
  assert.notEqual(vendorMatchKey('UPI 110600000001 DT'), 'upi');
});
