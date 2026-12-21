// Checks the page's reading of Ozon Bank's «Справка о движении средств» (js/app/portfolio-import.js:
// mpIsOzonPdf, mpOzonPdfParse) on made-up rows shaped like the real ones' (10.12.2026): Russian and
// English, a document number and a description wrapped onto the next lines, the column heads again
// on the next page, the oldest first, the totals and the balances checked (the credit card's are its debt).
// Run: node tests/ozon_pdf.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

let failed = 0;
const check = (name, f) => {
  try { f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); }
};
const src = readFileSync(new URL('../js/app/portfolio-import.js', import.meta.url), 'utf8');
const pick = n => {
  const m = src.match(new RegExp(`^function ${n}\\([^]*?\\n}\\n`, 'm'));
  if (!m) throw new Error(`${n} not in portfolio-import.js`);
  return m[0];
};
const ctx = { Math, Number, String, RegExp, Array, Object, JSON };
vm.createContext(ctx);
vm.runInContext(`${pick('mpIsOzonPdf')}${pick('mpOzonPdfParse')};Object.assign(globalThis, { mpIsOzonPdf, mpOzonPdfParse });`, ctx);
const plain = v => JSON.parse(JSON.stringify(v));

// pdf.js's rows: each line its pieces as "x:text", " | " between them
const rows = lines => lines.map(l => ({ cells: l.split(' | ').map(p => { const [, x, s] = p.match(/^(\d+):(.*)$/); return { x: Number(x), s }; }) }));
const RU = (head, body, foot) => rows([
  '276:ООО «ОЗОН Банк», 123112, город Москва,',
  '50:Справка о движении средств',
  ...head,
  '50:Период выписки: 09.09.2026 – 09.12.2026',
  '409:Сумма операции',
  '55:Дата операции | 160:Документ | 225:Назначение платежа',
  '347:Российские рубли | 452:Валюта',
  ...body,
  ...foot,
  '50:С уважением,',
]);

check('a Russian current account: wrapped number and description, page break, the oldest first', () => {
  const r = RU(['50:Номер лицевого счёта: № 40817810400012899828, открыт 03.10.2025', '50:Входящий остаток: 0.00 ₽'], [
    '55:09.12.2026 22:51:25 | 160:1058436365 | 225:Перевод собственных | 383:- 35 735.30 ₽ | 488:- 35 735.30 ₽',
    '160:0 | 225:средств. Без НДС.',
    '547:1',
    '55:Дата операции | 160:Документ | 225:Назначение платежа',
    '347:Российские рубли | 452:Валюта',
    '55:09.12.2026 22:49:50 | 160:10584351235 | 225:Перевод | 383:+ 35 735.30 ₽ | 488:+ 35 735.30 ₽',
    '225:A6343194949284040G100',
    '225:70011910503 через СБП.',
  ], ['50:Итого зачислений за период: 35 735.30 ₽', '50:Итого списаний за период: 35 735.30 ₽', '50:Исходящий остаток: 0.00 ₽']);
  assert.equal(ctx.mpIsOzonPdf(r), true);
  const p = plain(ctx.mpOzonPdfParse({ rows: r }));
  assert.equal(p.account, '40817810400012899828');
  assert.deepEqual([p.from, p.to], ['2026-09-09', '2026-12-09']);
  assert.deepEqual(p.txs, [
    { date: '2026-12-09', time: '22:49:50', amount: 35735.3, doc: '10584351235', desc: 'Перевод A6343194949284040G10070011910503 через СБП.' },
    { date: '2026-12-09', time: '22:51:25', amount: -35735.3, doc: '10584363650', desc: 'Перевод собственных средств. Без НДС.' },
  ]);
});

check('the layout of 21.12.2026: the day processed under each row, a column of balances, narrow descriptions', () => {
  const r = RU(['50:Номер лицевого счёта: № 40817810900013583196, открыт 29.10.2025', '50:Входящий остаток: 100.00 ₽'], [
    '55:Дата обработки | 219:платежа | 503:операции',
    '55:20.12.2026 12:32:39 | 162:162298970 | 219:Выплата | 331:+ 79.57 ₽ | 421:+ 79.57 ₽ | 495:150 179.57 ₽',
    '55:20.12.2026 12:32:39 | 162:19 | 219:процентов',
    '219:по счету',
    '219:408178109000',
    '219:13583196 за',
    '547:1',
    '55:19.12.2026 16:41:36 | 162:1077520211 | 219:Перевод | 305:+ 150 000.00 ₽ | 395:+ 150 000.00 ₽ | 490:150 100.00 ₽',
    '55:20.12.2026 00:01:02 | 162:9 | 219:B6349132253',
    '219:332100G1010',
    '219:через СБП.',
    '219:Отправитель',
    '219:: Илья',
  ], ['50:Итого зачислений за период: 150 079.57 ₽', '50:Итого списаний за период: 0.00 ₽', '50:Исходящий остаток: 150 179.57 ₽']);
  const p = plain(ctx.mpOzonPdfParse({ rows: r }));
  assert.equal(p.error, undefined);
  assert.deepEqual(p.txs, [
    { date: '2026-12-19', time: '16:41:36', amount: 150000, doc: '10775202119', desc: 'Перевод B6349132253332100G1010 через СБП. Отправитель: Илья' },
    { date: '2026-12-20', time: '12:32:39', amount: 79.57, doc: '16229897019', desc: 'Выплата процентов по счету 40817810900013583196 за' },
  ]);
});
check('an English statement', () => {
  const r = rows([
    '276:OZON Bank LLC, 10 Presnenskaya Emb., 19th Floor, Moscow,',
    '50:Operations Statement',
    '50:Account number: № 40817810900013583196, has been opened 29.10.2025',
    '50:Statement period: 29.10.2025 – 25.09.2026',
    '50:Incoming balance: RUR 100.00',
    '55:01.06.2026 12:59:24 | 160:1088574396 | 225:Payment of interest on | 389:+ RUR 43.26 | 494:+ RUR 43.26',
    '160:9 | 225:account',
    '50:Total deposits for the period: RUR 43.26',
    '50:Total withdrawals for the period: RUR 0.00',
    '50:Outgoing balance: RUR 143.26',
  ]);
  assert.equal(ctx.mpIsOzonPdf(r), true);
  const p = plain(ctx.mpOzonPdfParse({ rows: r }));
  assert.equal(p.error, undefined);
  assert.deepEqual(p.txs, [{ date: '2026-06-01', time: '12:59:24', amount: 43.26, doc: '10885743969', desc: 'Payment of interest on account' }]);
});

check("the credit card's balances are its debt", () => {
  const r = RU(['50:Номер договора: № 2026-01-07-KK-00203707038256038702 от 07.01.2026', '50:Входящий остаток: 0.00 ₽'], [
    '55:25.09.2026 05:54:11 | 160:1370940760 | 225:Оплата товаров по | 397:- 280.00 ₽ | 502:- 280.00 ₽',
    '160:7 | 225:кредитной карте 4460',
  ], ['50:Итого зачислений за период: 0.00 ₽', '50:Итого списаний за период: 280.00 ₽', '50:Исходящий остаток: 280.00 ₽']);
  const p = plain(ctx.mpOzonPdfParse({ rows: r }));
  assert.equal(p.error, undefined);
  assert.equal(p.account, '2026-01-07-KK-00203707038256038702');
  assert.equal(p.txs[0].doc, '13709407607');
});

check('totals that the rows miss: not loaded', () => {
  const r = RU(['50:Номер лицевого счёта: № 40817810400012899828, открыт 03.10.2025', '50:Входящий остаток: 0.00 ₽'], [
    '55:06.12.2026 22:12:20 | 160:10529957185 | 225:Перевод | 383:+ 10.00 ₽ | 488:+ 10.00 ₽',
  ], ['50:Итого зачислений за период: 20.00 ₽', '50:Итого списаний за период: 0.00 ₽', '50:Исходящий остаток: 20.00 ₽']);
  assert.match(ctx.mpOzonPdfParse({ rows: r }).error, /in 10 \/ out 0 read, the statement says 20 \/ 0/);
});

check('another bank\'s statement is not Ozon\'s', () => {
  assert.equal(ctx.mpIsOzonPdf(rows(['50:АО «ТБАНК»', '50:Справка о движении средств'])), false);
});

if (failed) { console.log(`${failed} failed`); process.exit(1); }
