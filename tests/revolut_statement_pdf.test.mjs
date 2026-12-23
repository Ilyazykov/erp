// Checks the page's reading of Revolut's own account statements as PDFs (js/app/portfolio-import.js:
// mpIsRevolutStatementPdf, mpRevolutStatementParse, mpRevolutStatementsMerge) on made-up rows shaped like the
// real ones' (23.12.2026): the currencies one after another in one file, a page's title again, money out / in by
// its column, the pending rows left out, an exchange's other side under its row, the metal's own statement.
// Run: node tests/revolut_statement_pdf.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

let failed = 0;
const check = (name, f) => {
  try { f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); }
};
const src = readFileSync(new URL('../js/app/portfolio-import.js', import.meta.url), 'utf8');
const names = ['mpIsRevolutPdf', 'mpIsRevolutStatementPdf', 'mpRevolutStatementParse', 'mpRevolutStatementsMerge', 'mpRevolutReportCsv'];
const ctx = {};
vm.createContext(ctx);
vm.runInContext(names.map(n => src.match(new RegExp(`^function ${n}\\([^]*?\\n}\\n`, 'm'))[0]).join('\n'), ctx);
const plain = v => JSON.parse(JSON.stringify(v));

// "43:Date | 125:Description": each piece at its x
const rows = lines => lines.map(l => ({ cells: l.split(' | ').map(c => { const m = /^(\d+):(.*)$/.exec(c); return { x: Number(m[1]), s: m[2] }; }) }));
const top = (ccy, bank = 'Revolut Bank UAB') => [`418:${ccy} Statement`, '441:Generated on the Dec 23, 2026', `490:${bank}`];
const PERIOD = 'from December 1, 2026 to December 23, 2026';
const summary = (open, out, into, close) => ['40:Balance summary | 432:From December 1, 2026 to December 23, 2026',
  '43:Product | 253:Opening balance | 335:Money out | 417:Money in', `43:Account (Current Account) | 253:${open} | 335:${out} | 417:${into} | 535:${close}`,
  `43:Total | 253:${open} | 335:${out} | 417:${into} | 535:${close}`];
const COLS = '43:Date | 125:Description | 335:Money out | 417:Money in | 526:Balance';
const FOOT = ['85:Get help directly in app', '40:© 2026 Revolut Bank UAB | 514:Page 1 of 1'];
const GBP = [...top('GBP'), ...summary('£56.00', '£29.00', '£1,150.00', '£1,177.00'),
  `40:Pending ${PERIOD}`, '43:Start date | 125:Description | 335:Money out | 417:Money in', "43:Dec 23, 2026 | 125:Sainsbury's | 335:£4.00",
  `40:Account transactions ${PERIOD}`, COLS,
  '43:Dec 1, 2026 | 125:Cineworld | 335:£26.00 | 530:£30.00', '125:To: Cineworld, Brentford', '125:Card: 416598******6073', ...FOOT,
  ...top('GBP'), COLS,
  '43:Dec 17, 2026 | 125:From GBP Flexible Cash Funds | 417:£1,150.00 | 519:£1,180.00',
  '43:Dec 19, 2026 | 125:Iceland | 335:£3.00 | 525:£1,177.00', ...FOOT];
const HUF = [...top('HUF'), ...summary('0.00 HUF', '0.00 HUF', '0.00 HUF', '0.00 HUF'), ...FOOT];
const USD = [...top('USD'), ...summary('$0.00', '$190.00', '$190.00', '$0.00'), `40:Account transactions ${PERIOD}`, COLS,
  '43:Dec 23, 2026 | 125:From USD Flexible Cash Funds | 417:$190.00 | 526:$190.00',
  '43:Dec 23, 2026 | 125:Revolut Ltd | 335:$190.00 | 535:$0.00', '335:0.052391 XAU', ...FOOT];
const XAU = [...top('XAU', 'Revolut Ltd'), '40:Balance summary | 432:From December 1, 2026 to December 23, 2026',
  '43:Account (E-Money) | 128:€1,816.92 | 171:€2,024.42 | 214:0.548695 XAU | 299:0.000294 XAU | 385:0.052391 XAU | 503:0.600792 XAU',
  `40:Account transactions ${PERIOD}`, COLS, '43:Dec 23, 2026 | 125:Exchanged to XAU | 417:0.052097 XAU | 503:0.600792 XAU',
  '125:Fee: 0.000294 XAU | 417:0.052391 XAU', '417:$190.00', ...FOOT];
const parse = lines => ctx.mpRevolutStatementParse({ rows: rows(lines) });

check("told from the combined report, whichever account's first", () => {
  for (const s of [XAU, [...GBP, ...HUF, ...USD]]) {
    assert.equal(ctx.mpIsRevolutStatementPdf(rows(s)), true);
    assert.equal(ctx.mpIsRevolutPdf(rows(s)), false);
  }
});
check('the accounts of one file: money out and in by the column, the pending left out, an empty one skipped', () => {
  const p = plain(parse([...GBP, ...HUF, ...USD]));
  assert.deepEqual(p.problems, []);
  assert.deepEqual([p.from, p.to, p.daysOwned], ['2026-12-01', '2026-12-23', 23]);
  assert.deepEqual(p.accounts.map(a => [a.currency, a.closing, a.rows.map(x => x.amount)]), [['GBP', 1177, [-26, 1150, -3]], ['USD', 0, [190, -190]]]);
  assert.equal(p.metals, undefined);
});
check('gold bought: named so on the account, its units less the fee, at the money paid', () => {
  assert.deepEqual(plain(parse(USD)).accounts[0].rows[1], { day: '2026-12-23', desc: 'Exchanged to XAU', category: 'Exchange', amount: -190, balance: 0, fee: 0 });
  const p = plain(parse(XAU));
  assert.deepEqual(p.problems, []);
  assert.deepEqual(p.metals.map(m => [m.at, m.metal, m.units, m.value, m.currency, m.fee]), [['2026-12-23T00:00:00.000Z', 'XAU', '0.052097', -190, 'USD', '0.000294 XAU']]);
});
check('a balance that does not add up, a metal sold: not loaded', () => {
  assert.match(plain(parse(GBP.map(l => l.replace('335:£3.00', '335:£5.00')))).problems[0], /GBP 2026-12-19 Iceland/);
  const sold = XAU.map(l => l.replace('Exchanged to XAU | 417:0.052097 XAU | 503:0.600792', 'Exchanged to USD | 335:0.052097 XAU | 503:0.496598').replace('503:0.600792', '503:0.496598'));
  assert.match(plain(parse(sold)).problems[0], /not a purchase/);
});
check('the statements uploaded together are one report; the same one twice counts once', () => {
  const m = ctx.mpRevolutStatementsMerge([parse(XAU), parse([...GBP, ...USD]), parse(USD), parse(XAU)]);
  assert.equal(m.length, 1);
  assert.deepEqual([plain(m[0]).accounts.map(a => a.currency), plain(m[0]).metals.length], [['GBP', 'USD'], 1]);
  assert.ok(ctx.mpRevolutReportCsv(m[0]).includes('"2026-12-23T00:00:00.000Z","XAU","0.052097","-3647.04 USD","-190.00 USD","0.000294 XAU","EXCHANGE"'));
});
check("the metals' section only with the metal's statement; alone, that one still has its period", () => {
  assert.ok(!ctx.mpRevolutReportCsv(parse(USD)).includes('Commodity'));
  assert.ok(ctx.mpRevolutReportCsv(parse(XAU)).includes('"","","Days owned (in selected period)","23"'));
});

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
