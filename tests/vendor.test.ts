import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prettyVendor } from '../src/lib/vendor';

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
    ['Sms Charges For Sept Qtr ,2026', 'Sms Charges For Sept Qtr ,2026'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(prettyVendor(input), expected, input);
  }
});

test('prettyVendor falls back to the raw text when the name segment has no letters', () => {
  assert.equal(prettyVendor('UPIAR/1/DR/12345/SBIN/x'), 'UPIAR/1/DR/12345/SBIN/x');
});
