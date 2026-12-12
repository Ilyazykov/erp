// Checks the page's reading of Revolut's Invest statement as a PDF (js/app/portfolio-import.js:
// mpIsRevolutInvestPdf, mpRevolutInvestPdfParse, mpRevolutInvestCsv) on made-up rows shaped like the real
// one's (13.12.2026), and the server's telling one deal from the PDF and the CSV (_shared/invest_rows.js).
// Run: node tests/revolut_invest_pdf.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { matchInvestRows } from '../supabase/functions/_shared/invest_rows.js';

let failed = 0;
const check = (name, f) => {
  try { f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); }
};
const src = readFileSync(new URL('../js/app/portfolio-import.js', import.meta.url), 'utf8');
const names = ['mpIsRevolutInvestPdf', 'mpRevolutInvestPdfParse', 'mpRevolutInvestCsv', 'mpDetectCsvKind', 'mpIsRevolutPdf'];
const ctx = {};
vm.createContext(ctx);
vm.runInContext(names.map(n => src.match(new RegExp(`^function ${n}\\([^]*?\\n}\\n`, 'm'))[0]).join('\n')
  + `;Object.assign(globalThis, { ${names.join(', ')} });`, ctx);
const rows = lines => lines.map(l => ({ cells: l.split(' | ').map(s => ({ s })) }));
const HEAD = ['Account Statement', 'Generated on the 12 Dec 2026', 'Some street 1 | Period | 01 Nov 2026 - 13 Dec 2026'];
const part = (ccy, sym, start, end, positions, moves) => [...HEAD,
  `${ccy} Account summary`, 'Starting | Ending', `Positions Value | ${sym}0 | ${sym}0`, `Cash value* | ${sym}${start} | ${sym}${end}`,
  `${ccy} Portfolio breakdown`, 'Symbol | Company | ISIN | Quantity | Price | Value | % of Portfolio', ...positions, `Cash value | ${sym}${end} | 0%`,
  `${ccy} Transactions`, 'Date | Symbol | Type | Quantity | Price | Side | Value | Fees | Commission', ...moves,
  'Account Statement', 'Generated on the 12 Dec 2026', 'Glossary', 'Transactions',
  'This statement is provided by Revolut Securities Europe UAB'];
const MOVES = [
  '20 Nov 2026 17:12:46 GMT | Cash top-up | €1,000 | €0 | €0',
  '20 Nov 2026 17:12:47 GMT | VWCE | Trade - Market | 6.28140703 | €159.20 | Buy | €1,000 | €0 | €0'];
const doc = (moves = MOVES, start = '0', end = '0') => ({ rows: rows([...part('USD', 'US$', '0', '0', [], []),
  ...part('EUR', '€', start, end, ['VWCE | Vanguard FTSE All-World Acc UCITS ETF | IE00BK5BQT80 | 29.28637625 | €163.81 | €4,797.40 | 100%'], moves)]) });
const parse = (...a) => JSON.parse(JSON.stringify(ctx.mpRevolutInvestPdfParse(doc(...a))));

check('told from the combined report and from other PDFs', () => {
  assert.equal(ctx.mpIsRevolutInvestPdf(doc().rows), true);
  assert.equal(ctx.mpIsRevolutPdf(doc().rows), false);
  assert.equal(ctx.mpIsRevolutInvestPdf(rows(['Custom Statement', 'Revolut Securities Europe UAB'])), false);
});
check('the period to the day it was made, the moves, the positions', () => {
  const p = parse();
  assert.deepEqual(p.problems, []);
  assert.deepEqual([p.from, p.to], ['2026-11-01', '2026-12-12']);
  const eur = p.accounts.find(a => a.currency === 'EUR');
  assert.deepEqual(eur.positions, { VWCE: 29.28637625 });
  assert.deepEqual(eur.moves.map(m => [m.time, m.type, m.cash, m.after]),
    [['2026-11-20T17:12:46Z', 'CASH TOP-UP', 1000, 1000], ['2026-11-20T17:12:47Z', 'BUY - MARKET', -1000, 0]]);
});
check("the CSV is the Invest statement's", () => {
  const csv = ctx.mpRevolutInvestCsv(parse());
  assert.equal(ctx.mpDetectCsvKind(csv.split('\n')[0], csv), 'revolut_invest');
  assert.equal(csv.split('\n')[2], '2026-11-20T17:12:47Z,VWCE,BUY - MARKET,6.28140703,EUR 159.2,EUR 1000,EUR,,0');
});
check('a sale, a withdrawal, cash left at the start', () => {
  const p = parse(['21 Nov 2026 10:00:00 GMT | VWCE | Trade - Limit | 1 | €160.00 | Sell | €160.00 | €0 | €0',
    '22 Nov 2026 10:00:00 GMT | Cash withdrawal | -€100 | €0 | €0'], '5', '65');
  assert.deepEqual(p.problems, []);
  assert.deepEqual(p.accounts[1].moves.map(m => [m.type, m.after]), [['SELL - LIMIT', 165], ['CASH WITHDRAWAL', 65]]);
});
check('moves going on over a page break', () => {
  const p = parse([...MOVES, ...HEAD.slice(0, 2), 'Date | Symbol | Type | Quantity | Price | Side | Value | Fees | Commission', ...MOVES.map(l => l.replace('20 Nov', '21 Nov'))]);
  assert.deepEqual(p.problems, []);
  assert.equal(p.accounts[1].moves.length, 4);
});
check("cash that doesn't add up, an unknown move, a wrong quantity: not loaded", () => {
  assert.ok(parse([MOVES[0]]).problems.some(x => /ends with 0.00/.test(x)));
  assert.ok(parse([...MOVES, '22 Nov 2026 10:00:00 GMT | VWCE | Stock split | €0 | €0 | €0']).problems.some(x => /not known/.test(x)));
  assert.ok(parse([MOVES[0], MOVES[1].replace('6.28', '7.28')]).problems.some(x => /quantity by price/.test(x)));
});
const ids = (...a) => a.map(external_id => ({ external_id }));
const PDF = '2026-11-20T17:12:47Z:BUY - MARKET:VWCE:1000', CSV = '2026-11-20T17:12:47.818Z:BUY - MARKET:VWCE:1000';
check('one deal from the PDF and the CSV is one row, whichever came first', () => {
  assert.deepEqual([...matchInvestRows(ids(PDF), ids(CSV)).keep], [[PDF, CSV]]);
  assert.deepEqual([...matchInvestRows(ids(CSV), ids(PDF)).rename], [[PDF, CSV]]);
  const same = matchInvestRows(ids(PDF), ids(PDF));
  assert.equal(same.keep.size + same.rename.size, 0);
});
check('another amount or another second is another deal', () => {
  for (const other of [CSV.replace(':1000', ':999'), CSV.replace(':47.818', ':49.818')]) {
    const r = matchInvestRows(ids(PDF), ids(other));
    assert.equal(r.keep.size + r.rename.size, 0, other);
  }
});

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
