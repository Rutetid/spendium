/**
 * Reading the account (bank + last 4 digits) from a statement's top section,
 * and the page each row came from.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseStatement } from '../src/lib/parse-statement';
import { bankName, defaultAccountName, detectAccount } from '../src/lib/statement-account';
import { buildStatement, type ColumnSpec } from './helpers/statement-builder';

// --- detectAccount on plain lines ------------------------------------------------

test('full account number and IFSC on separate lines', () => {
  assert.deepEqual(
    detectAccount(['UNION BANK OF INDIA', 'Account Number : 520101234567890', 'IFSC : UBIN0812345 Customer ID : 998877665']),
    { bankCode: 'UBIN', last4: '7890' },
  );
});

test('masked numbers: XXXXXX7890, ****7890, XXXX XXXX 7890', () => {
  assert.equal(detectAccount(['A/c No. : XXXXXX7890']).last4, '7890');
  assert.equal(detectAccount(['Acct # ****4411']).last4, '4411');
  assert.equal(detectAccount(['Account No: XXXX XXXX 2203']).last4, '2203');
  assert.equal(detectAccount(['ARJUN MEHRA Account Number : 4417XXXXXX0938 IFSC : KSTL0002417']).last4, '0938');
});

test('label alone on its line, number on the next', () => {
  assert.equal(detectAccount(['Account Number', '50100123456789', 'Branch : MG ROAD']).last4, '6789');
});

test('label variants: "Savings Account No", "A/C Number", "Account" + number', () => {
  assert.equal(detectAccount(['Savings Account No 123456789012']).last4, '9012');
  assert.equal(detectAccount(['A/C Number: 001234567891']).last4, '7891');
  assert.equal(detectAccount(['Account 31234567890 Branch Lucknow']).last4, '7890');
});

test('things that are not an account number are ignored', () => {
  assert.equal(detectAccount(['Account Type : SAVINGS', 'Account Statement for 01/09/2026 to 30/09/2026']).last4, null);
  // A customer ID or phone number without an account label is not taken.
  assert.equal(detectAccount(['Customer ID : 998877665', 'Mobile : 9876543210']).last4, null);
  // Too short to be an account number.
  assert.equal(detectAccount(['Account No : 1234']).last4, null);
});

test('the first account label with a number wins', () => {
  assert.equal(detectAccount(['Account Type : SAVINGS', 'Account No : 520101234567890', 'Linked Account : 999988887777']).last4, '7890');
});

test('bank from the IFSC, else from the printed bank name', () => {
  assert.equal(detectAccount(['IFSC Code: hdfc0001234']).bankCode, 'HDFC');
  assert.equal(detectAccount(['STATE BANK OF INDIA', 'Branch : Hazratganj']).bankCode, 'SBIN');
  // "Union Bank of India" contains "Bank of India": the longer name wins.
  assert.equal(detectAccount(['Union Bank of India']).bankCode, 'UBIN');
  assert.equal(detectAccount(['Bank of India, Lucknow']).bankCode, 'BKID');
  assert.equal(detectAccount(['Some Co-operative Bank']).bankCode, null);
});

test('display names', () => {
  assert.equal(bankName('SBIN'), 'SBI');
  assert.equal(bankName('ZZZZ'), 'ZZZZ');
  assert.equal(defaultAccountName({ bankCode: 'HDFC', last4: '4411' }), 'HDFC Bank ••4411');
  assert.equal(defaultAccountName({ bankCode: null, last4: '4411' }), 'Account ••4411');
  assert.equal(defaultAccountName({ bankCode: 'SBIN', last4: null }), 'SBI');
  assert.equal(defaultAccountName({ bankCode: null, last4: null }), 'My account');
});

// --- through parseStatement -------------------------------------------------------

const COLUMNS: ColumnSpec[] = [
  { key: 'date', header: ['Date'], x: 30, width: 48 },
  { key: 'remarks', header: ['Remarks'], x: 82, width: 200 },
  { key: 'debit', header: ['Debit'], x: 290, width: 60, align: 'right' },
  { key: 'credit', header: ['Credit'], x: 356, width: 60, align: 'right' },
  { key: 'balance', header: ['Balance'], x: 422, width: 70, align: 'right' },
];

const ROWS = [
  { date: '01/09/2026', remarks: 'UPI/ZOMATO', debit: '450.00', credit: '', balance: '9,550.00' },
  { date: '02/09/2026', remarks: 'UPI/RAVI', debit: '', credit: '2,000.00', balance: '11,550.00' },
  { date: '03/09/2026', remarks: 'ATM WDL', debit: '5,000.00', credit: '', balance: '6,550.00' },
  { date: '04/09/2026', remarks: 'SMS CHARGES', debit: '17.70', credit: '', balance: '6,532.30' },
];

test('parseStatement reads the account from the cut-away top, and keeps nothing else of it', () => {
  const result = parseStatement(
    buildStatement({
      columns: COLUMNS,
      rows: ROWS,
      preamble: ['Customer Name : RAHUL TESTNAME', 'Account Number : 520101234567890', 'IFSC : UBIN0812345'],
      footer: ['Linked Account : 999988887777 IFSC SBIN0001111'],
    }),
  );
  assert.deepEqual(result.account, { bankCode: 'UBIN', last4: '7890' });
  assert.ok(!result.text.includes('520101234567890'));
  assert.ok(!result.text.includes('RAHUL'));
});

test('no top section: account unknown, statement still read', () => {
  const result = parseStatement(buildStatement({ columns: COLUMNS, rows: ROWS }));
  assert.deepEqual(result.account, { bankCode: null, last4: null });
  assert.equal(result.transactions.length, 4);
});

test('each row knows the PDF page it was read from', () => {
  const result = parseStatement(buildStatement({ columns: COLUMNS, rows: ROWS, rowsPerPage: 3 }));
  assert.deepEqual(
    result.transactions.map((t) => t.page),
    [1, 1, 1, 2],
  );
});
