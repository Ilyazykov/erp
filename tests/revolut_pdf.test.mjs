// Checks the page's reading of Revolut's combined report as a PDF (js/app/portfolio-import.js:
// mpIsRevolutPdf, mpRevolutPdfParse, mpRevolutReportCsv) on made-up rows shaped like the real one's
// (02.12.2026): the period, the current accounts' rows (two amounts pdf.js put in one piece, a description
// wrapped onto the next line, a foreign account's own-currency line under the euro one, a day's rows listed
// out of the order they moved the balance, the fee column), the commodity purchases, and the CSV the server's
// _shared/revolut_report.ts reads.
// Run: node tests/revolut_pdf.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

let failed = 0;
const check = (name, f) => {
  try { f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); }
};
const pick = names => {
  const src = readFileSync(new URL('../js/app/portfolio-import.js', import.meta.url), 'utf8');
  return names.map(n => {
    const m = src.match(new RegExp(`^(?:async )?function ${n}\\([^]*?\\n}\\n`, 'm'));
    if (!m) throw new Error(`${n} not in portfolio-import.js`);
    return m[0];
  }).join('\n');
};
const ctx = { Date, Math, Number, String, Map, Set, Array, Object, JSON, RegExp };
vm.createContext(ctx);
vm.runInContext(`${pick(['mpIsRevolutPdf', 'mpRevolutPdfParse', 'mpRevolutReportCsv'])}
;Object.assign(globalThis, { mpIsRevolutPdf, mpRevolutPdfParse, mpRevolutReportCsv });`, ctx);
const plain = v => JSON.parse(JSON.stringify(v));

// pdf.js's rows: each line its pieces left to right ("a | b" -> two cells)
const rows = lines => lines.map(l => ({ cells: l.split(' | ').map(s => ({ s })) }));
const HEAD = ['Custom Statement', 'Oct 1, 2026 - Dec 2, 2026', 'Generated on the Dec 2, 2026'];
const report = (current, commodity = [], funds = []) => rows([
  ...HEAD,
  'Flexible Cash Funds Summaries',
  'Flexible Cash Funds (EUR)', 'Fund ISIN | IE000AZVL3K0', 'Deposit value', 'Opening balance | €6,955.37', 'Closing balance | €1,114.84',
  'Flexible Cash Funds (GBP)', 'Fund ISIN | IE0002RUHW32', 'Deposit value', 'Opening balance | £2,315.20', 'Closing balance | £2,301.59',
  // another product's closing (in euros) after the funds' isn't a fund's
  'Crypto Summaries', 'Closing balance | €1.10',
  'Current Accounts Summaries',
  'Personal Account (EUR)',
  'Purpose of account | Personal | Days owned (in selected period) | 63',
  'Financial institution name | Revolut Bank UAB | Registration number | LT100011706713',
  ...HEAD,
  'Current Accounts Transaction Statements',
  ...current,
  'Information about Current Accounts statement',
  ...HEAD,
  ...(funds.length ? ['Flexible Cash Funds Transaction Statements', ...funds, 'Information about Flexible Cash Funds statement'] : []),
  'Commodity Transaction Statements',
  'on Purchase date | Description & symbol | Units purchased | Unit price | Purchase value | Fees | Transaction type',
  ...commodity,
]);
const COLS = ['Money in | Tax | Other', 'Date | Description | Category | Balance | Fees', '/out | withheld | taxes'];
const EUR = [
  'Personal Account (EUR)', 'Transaction statement', ...COLS,
  // listed out of order: the 30.00 out comes first though the 100.00 in came before it
  'Nov 20, 2026 | Bolt | Merchant | -€30.00 | €70.00 | €0.00 | €0.00 | €0.00',
  'Nov 20, 2026 | From EUR Flexible Cash Funds | Others | €100.00 | €100.00 | €0.00 | €0.00 | €0.00',
  // a long name wrapped onto the next line
  'Nov 21, 2026 | Transfer to NATASHA | Others | -€20.00 | €50.00 | €0.00 | €0.00 | €0.00',
  'TSIARESHCHANKA',
  // two amounts close together read as one piece; the fee in the last column, the balance moved by the amount
  'Nov 21, 2026 | Premium plan fee | Merchant | -€50.00 €0.00 | €0.00 | €0.00 | €50.00',
  ...HEAD,
  ...COLS,
  'Nov 27, 2026 | From EUR Flexible Cash Funds | Others | €300.80 | €300.80 | €0.00 | €0.00 | €0.00',
  'Nov 27, 2026 | Revolut Ltd | Exchange | -€300.80 | €0.00 | €0.00 | €0.00 | €0.00',
  'Total | €350.80 | €0.00 | €0.00 | €50.00',
];
const USD = [
  'Personal Account (USD)', 'Transaction statement', ...COLS,
  // a foreign account: its euros, then its own currency on the line under
  'Nov 30, 2026 | From USD Flexible Cash Funds | Others | €388.01 | €388.01 | €0.00 | €0.00 | €0.00',
  '$450.00 | $450.00 | $0.00 | $0.00 | $0.00',
  'Dec 1, 2026 | Cash withdrawal at Bog Atm Tbilisi | ATM | -€351.10 | €0.00 | €0.00 | €0.00 | €6.21',
  '-$450.00 | $0.00 | $0.00 | $0.00 | $7.20',
  'Total | €0.00 | €0.00 | €0.00 | €6.21',
  '$0.00 | $0.00 | $0.00 | $7.20',
  // an empty account: its totals only
  'Personal Account (AED)', 'Transaction statement', ...COLS, 'Total | €0.00 | €0.00 | €0.00 | €0.00', '0.00 AED | 0.00 AED | 0.00 AED | 0.00 AED',
];
const FCOLS = ['Transaction statement (only returns)', 'Date | Description | Net return Tax withheld Other taxes Service fees | Net return distributed and withdrawn'];
const FUNDS = [
  'Flexible Cash Funds (EUR)', ...FCOLS,
  'Nov 27, 2026 | Interest earned - Flexible Cash Funds | €0.42 | €0.00 | €0.00 | €0.05 | €0.37',
  // the day and the description in one piece
  'Nov 28, 2026 Interest earned - Flexible Cash Funds | €0.42 | €0.00 | €0.00 | €0.05 | €0.37',
  'Total | €0.84 | €0.00 | €0.00 | €0.10 | €0.74',
  // a foreign fund: its own currency, its euros under
  'Flexible Cash Funds (GBP)', ...FCOLS,
  'Nov 27, 2026 | Interest earned - Flexible Cash Funds | £0.27 | £0.00 | £0.00 | £0.03 | £0.24',
  '€0.31 | €0.00 | €0.00 | €0.04 | €0.27',
  'Total | £0.27 | £0.00 | £0.00 | £0.03 | £0.24',
  '€0.31 | €0.00 | €0.00 | €0.04 | €0.27',
];
const GOLD = ['2026-11-27T18:41:35.444Z | XAU | 0.088597 | -€3,395.15 | -€300.80 | 0.000435 XAU | EXCHANGE', '€1.47'];

check('a Revolut report PDF is told from others', () => {
  assert.equal(ctx.mpIsRevolutPdf(report(EUR)), true);
  assert.equal(ctx.mpIsRevolutPdf(rows(['Справка о движении средств', 'АКЦИОНЕРНОЕ ОБЩЕСТВО «ТБАНК»'])), false);
  // a Revolut PDF without the current accounts' transactions (a receipt) is not one
  assert.equal(ctx.mpIsRevolutPdf(rows([...HEAD, 'Revolut Bank UAB'])), false);
});

check('the period, the days owned and every account read', () => {
  const p = plain(ctx.mpRevolutPdfParse({ rows: report([...EUR, ...USD], GOLD) }));
  assert.deepEqual(p.problems, []);
  assert.equal(p.from, '2026-10-01');
  assert.equal(p.to, '2026-12-02');
  assert.equal(p.daysOwned, 63);
  assert.deepEqual(p.accounts.map(a => [a.currency, a.rows.length, a.closing]), [['EUR', 6, 0], ['USD', 2, 0]]);
});

check("a day's rows put in the order they moved the balance", () => {
  const eur = plain(ctx.mpRevolutPdfParse({ rows: report(EUR) })).accounts[0].rows;
  assert.deepEqual(eur.slice(0, 2).map(x => [x.amount, x.balance]), [[100, 100], [-30, 70]]);
});

check('a wrapped description joined, split amounts read, the fee kept apart', () => {
  const eur = plain(ctx.mpRevolutPdfParse({ rows: report(EUR) })).accounts[0].rows;
  assert.equal(eur[2].desc, 'Transfer to NATASHA TSIARESHCHANKA');
  assert.deepEqual([eur[3].desc, eur[3].amount, eur[3].balance, eur[3].fee], ['Premium plan fee', -50, 0, 50]);
});

check("a foreign account in its own currency, not the euros", () => {
  const usd = plain(ctx.mpRevolutPdfParse({ rows: report([...EUR, ...USD]) })).accounts.find(a => a.currency === 'USD').rows;
  assert.deepEqual(usd.map(x => [x.day, x.amount, x.balance, x.fee]), [['2026-11-30', 450, 450, 0], ['2026-12-01', -450, 0, 7.2]]);
});

check('a metal purchase to the millisecond, its value in euros', () => {
  const m = plain(ctx.mpRevolutPdfParse({ rows: report(EUR, GOLD) })).metals;
  assert.deepEqual(m.map(x => [x.at, x.metal, x.units, x.value, x.currency, x.fee]),
    [['2026-11-27T18:41:35.444Z', 'XAU', '0.088597', -300.8, 'EUR', '0.000435 XAU']]);
});

check("the funds' daily returns, in each fund's own currency, with its ISIN", () => {
  const p = plain(ctx.mpRevolutPdfParse({ rows: report(EUR, [], FUNDS) }));
  assert.deepEqual(p.problems, []);
  assert.deepEqual(p.funds.map(f => [f.currency, f.isin, f.day, f.gross, f.tax, f.fee, f.net]), [
    ['EUR', 'IE000AZVL3K0', '2026-11-27', 0.42, 0, 0.05, 0.37], ['EUR', 'IE000AZVL3K0', '2026-11-28', 0.42, 0, 0.05, 0.37],
    ['GBP', 'IE0002RUHW32', '2026-11-27', 0.27, 0, 0.03, 0.24]]);
});

check("each fund's closing balance, in its own currency", () => {
  const p = plain(ctx.mpRevolutPdfParse({ rows: report(EUR, [], FUNDS) }));
  assert.deepEqual(p.fundClosing, [{ currency: 'EUR', isin: 'IE000AZVL3K0', closing: 1114.84 }, { currency: 'GBP', isin: 'IE0002RUHW32', closing: 2301.59 }]);
  const lines = ctx.mpRevolutReportCsv(ctx.mpRevolutPdfParse({ rows: report(EUR, [], FUNDS) })).split('\n');
  assert.ok(lines.includes('"","","Closing balance","2301.59 GBP"'), 'in the CSV under the fund');
});

check("a fund's days not adding up to its total: not loaded", () => {
  const p = plain(ctx.mpRevolutPdfParse({ rows: report(EUR, [], FUNDS.map(l => l.replace('Total | €0.84', 'Total | €0.90'))) }));
  assert.ok(p.problems.some(x => /fund EUR: the days don't add up/.test(x)), JSON.stringify(p.problems));
});

check("rows that don't add up to their balances: not loaded", () => {
  const bad = EUR.map(l => l.replace('| -€20.00 | €50.00 |', '| -€25.00 | €50.00 |'));
  const p = plain(ctx.mpRevolutPdfParse({ rows: report(bad) }));
  assert.ok(p.problems.some(x => /EUR 2026-11-21: the rows don't add up/.test(x)), JSON.stringify(p.problems));
});

check("a foreign account's row without its own-currency line: not loaded", () => {
  const p = plain(ctx.mpRevolutPdfParse({ rows: report(USD.filter(l => !l.startsWith('-$450.00'))) }));
  assert.ok(p.problems.some(x => /no USD amount/.test(x)), JSON.stringify(p.problems));
});

check("the CSV is the report's: its sections, rows and purchases", () => {
  const csv = ctx.mpRevolutReportCsv(ctx.mpRevolutPdfParse({ rows: report([...EUR, ...USD], GOLD, FUNDS) }));
  const lines = csv.trim().split('\n');
  // _shared/revolut_report.ts: isRevolutReport
  assert.match(csv, /^"Current Accounts Summaries",/);
  assert.ok(lines.includes('"Current Accounts Transaction Statements"'));
  assert.ok(lines.includes('"Generated on","Dec 2, 2026"'));
  assert.ok(lines.includes('"","","Closing balance","0.00 USD"'));
  assert.ok(lines.includes('"","","Days owned (in selected period)","63"'));
  assert.ok(lines.includes('"Date","Description","Category","Money in/out","Balance","Fees"'));
  assert.ok(lines.includes('"Nov 21, 2026","Premium plan fee","Merchant","-50.00 EUR","0.00 EUR","50.00 EUR"'));
  assert.ok(lines.includes('"Dec 1, 2026","Cash withdrawal at Bog Atm Tbilisi","ATM","-450.00 USD","0.00 USD","7.20 USD"'));
  assert.ok(lines.includes('"2026-11-27T18:41:35.444Z","XAU","0.088597","-3395.15 EUR","-300.80 EUR","0.000435 XAU","EXCHANGE"'));
  // the funds as the report's CSV has them (_shared/revolut_report.ts reads them by these names)
  assert.ok(lines.includes('"Flexible Cash Funds Summaries"') && lines.includes('"Fund ISIN","IE0002RUHW32"'));
  assert.ok(lines.includes('"Flexible Cash Funds Transaction Statements"') && lines.includes('"Flexible Cash Funds  (GBP)"'));
  assert.ok(lines.includes('"Date","Description","Net return","Tax withheld","Other taxes","Service fees","Net return distributed and withdrawn"'));
  assert.ok(lines.includes('"Nov 27, 2026","Interest earned - Flexible Cash Funds","0.27 GBP","0.00 GBP","0.00 GBP","0.03 GBP","0.24 GBP"'));
});

check('annual PDF: merged description and category, quarterly fund summary', () => {
  const data = report(['Personal Account (EUR)', ...COLS,
    'Nov 5, 2026 | Gift Card ABC Reward or interest | €5.00 | €15.00 | €0.00 | €0.00 | €0.00',
    'Nov 6, 2026 | Transfer from Example Others | €7.00 | €22.00 | €0.00 | €0.00 | €0.00',
  ]);
  const close = data.find(r => r.cells[1]?.s === '£2,301.59');
  close.cells.unshift({ s: 'Average balance Q2 2026' }, { s: '£150.00' });
  const p = ctx.mpRevolutPdfParse({ rows: data });
  assert.deepEqual(plain(p.problems), []);
  assert.deepEqual(plain(p.accounts[0].rows.map(x => [x.desc, x.category])),
    [['Gift Card ABC', 'Reward or interest'], ['Transfer from Example', 'Others']]);
  assert.equal(p.fundClosing.find(x => x.currency === 'GBP').closing, 2301.59);
});

vm.runInContext(pick(['mpDetectCsvKind', 'mpRevolutReportsLast']), ctx);
const account = new File(['Type,Product,Started Date,Completed Date,Description'], 'abc.csv');
const combined = new File(['"Current Accounts Summaries",,,,,'], 'def.csv');
const pdfCsv = new File([ctx.mpRevolutReportCsv(ctx.mpRevolutPdfParse({ rows: report(EUR) }))], 'converted.csv');
const batch = [combined, pdfCsv, account];
const reports = await ctx.mpRevolutReportsLast(batch);
assert.equal(ctx.mpDetectCsvKind(await account.text(), ''), 'revolut_account');
assert.deepEqual(batch.map(f => f.name), ['abc.csv', 'def.csv', 'converted.csv']);
assert.equal(reports.size, 2);

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
