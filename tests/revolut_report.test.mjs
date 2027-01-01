// Node 22.18+ can run the Edge Function's TypeScript parser directly.
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('annual Revolut CSV uses each account’s currency and the original purchase value', {
  skip: !process.features.typescript && 'requires Node with TypeScript support',
}, async () => {
  const { parseRevolutReport } = await import('../supabase/functions/_shared/revolut_report.ts');
  const report = parseRevolutReport(`"Current Accounts Summaries",,,,
"Personal Account (USD)"
"Average balance Q2 2026",€10,$11,"Closing balance",€18,$20
"Flexible Cash Funds Summaries"
"Flexible Cash Funds  (GBP)"
"Fund ISIN",IE0002RUHW32
"Average balance Q2 2026",£10,€12,"Closing balance",£15,€18
"Commodity Transaction Statements"
"on Purchase date","Description & symbol","Units purchased","Unit price","Unit price","Purchase value","Purchase value"
2026-01-02T12:00:00Z,XAU,0.1,-€3000,,-€300,
2026-01-03T12:00:00Z,XAU,0.1,-$3500,-€3100,-$350,-€310`);
  assert.equal(report.accounts[0].closing, 20);
  assert.equal(report.fundClosing[0].closing, 15);
  assert.deepEqual(report.metals.map(m => [m.value, m.currency]), [[-300, 'EUR'], [-350, 'USD']]);
});

test('fund coverage includes zero-return days only for reported funds', {
  skip: !process.features.typescript && 'requires Node with TypeScript support',
}, async () => {
  const {parseRevolutReport} = await import('../supabase/functions/_shared/revolut_report.ts');
  const rep = parseRevolutReport(`Current Accounts Summaries,,,,
Flexible Cash Funds Summaries
Flexible Cash Funds (EUR)
Fund ISIN,IE000AZVL3K0
Flexible Cash Funds (GBP)
Fund ISIN,IE0002RUHW32
Flexible Cash Funds Transaction Statements
Flexible Cash Funds (EUR)
Date,Description,Net return,Tax withheld,Other taxes,Service fees
"Dec 14, 2026",Interest,€0.02,€0,€0,€0`);
  assert.deepEqual(rep.fundCoverage,['IE000AZVL3K0']);
  assert.equal(rep.funds.length,1);
});

test('a report stops estimates through its last day even without a distribution', {
  skip: !process.features.typescript && 'requires Node with TypeScript support',
}, async () => {
  const {readFileSync} = await import('node:fs');
  const {stripTypeScriptTypes} = await import('node:module');
  const src = readFileSync('supabase/functions/sync-openbanking/index.ts', 'utf8');
  const helpers = ['const addDays = .*', 'async function reportFundDays[^]*?\n}', 'function fundReturnRows[^]*?\n}']
    .map(pattern => src.match(new RegExp('^'+pattern,'m'))[0]).join('\n');
  const {reportFundDays, fundReturnRows} = new Function('OPENBANKING_TRADE_SOURCE',stripTypeScriptTypes(helpers)
    .replace('new Date().toISOString()', "new Date('2027-01-01').toISOString()")+';return {reportFundDays, fundReturnRows}')({fund:'test'});
  const db = {from(table) {
    return {data:table === 'trades' ? [] : [{ticker:'A',from_day:'2026-12-01',to_day:'2026-12-31'}],
      select(){return this}, eq(){return this}, like(){return this}};
  }};
  const days = await reportFundDays(db,'id');
  assert.equal(days.size,31);
  assert(!days.has('B|2026-12-15'));
  const rows = [{ticker:'A',trade_date:'2026-11-01',side:'buy',quantity:200},
    {ticker:'A',trade_date:'2026-12-14',side:'dividend',quantity:0.015,note:'Return PAID'}];
  const forecast = moves => fundReturnRows('id','2026-12-14',rows,new Map([['EUR','A']]),moves,days);
  assert.deepEqual(forecast([]).map(x=>x.trade_date),['2027-01-01']);
  assert.deepEqual(forecast([{ticker:'A',trade_date:'2026-12-31',side:'sell',quantity:199.95}]),[]);
});
