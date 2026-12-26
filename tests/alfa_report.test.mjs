// Checks the page's reading of Alfa-Investments' broker report (js/app/portfolio-import.js: alfaXlsxReport, alfaPdfReport,
// alfaReportCsvs) on made-up numbers: the same rows from either format, the opening balance and the opening holdings
// counted, a report that doesn't add up refused. Run: node tests/alfa_report.test.mjs
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/app/portfolio-import.js', import.meta.url), 'utf8');
const code = src.slice(src.indexOf('const mpMoexIds'), src.indexOf('async function mpImportAlfaReport'));
const BOND = ['SU1', 'RU000A1000B1', '11111RMFS', 'ОФЗ 11111', 'ofz_bond', 1], FUND = ['FNDX', 'RU000A1000F2', '', 'Фонд', 'ppif', 1];
let silent = 0;   // MOEX's next answers that don't come
const moex = async u => {
  if (silent > 0) { silent--; throw new Error('timeout'); }
  const q = new URL(u).searchParams.get('q');
  return { json: async () => ({ securities: { data: [BOND, FUND].filter(r => r[1] === q || r[2] === q) } }) };
};
const F = new Function('mpMoexFetch', `${code}; return { xlsx: alfaXlsxReport, pdf: alfaPdfReport, csvs: alfaReportCsvs, period: alfaNamePeriod };`)(moex);
let bad = 0;
const eq = (a, b, what) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `: ${JSON.stringify(a)}`}`);
  if (!ok) bad++;
};

// a deal of 10.12 settled on the report's first day, a bond bought with its accrued interest, a coupon on 3 bonds
const xlsx = [
  { E: 'Отчетный период', I: '11.12.2026 - 14.12.2026' }, { F: 'Ген. соглашение', I: '№ 10000001 от 20.01.2026' }, { J: 'Отчет по сделкам и операциям (Отчет брокера)' },
  { C: 'Динамика позиций за период' }, { C: 'Инструмент', G: 'Актив ¹', M: 'кол-во, шт.', O: 'стоимость², руб.', P: 'кол-во, шт.', R: 'стоимость², руб.' },
  { C: 'Валюта', G: 'RUB', M: '1500.0000000000', O: '1500.00', P: '609.0000000000', R: '609.00' },
  { C: 'Облигации', G: 'ОФЗ 11111', M: '2.0000000000', O: '1600.00', P: '3.0000000000', R: '2400.00' }, { G: 'RU000A1000B1' },
  { C: 'Прочее', G: 'Фонд Длинное Имя', M: '0.0000000000', O: '0.00', P: '100.0000000000', R: '110.00' }, { G: 'RU000A1000F2' },
  { E: 'Завершенные сделки' },
  { E: '18000000001', H: '10.12.2026 12:00:00', K: '11.12.2026', L: 'МБ ФР', M: 'RU000A1000F2', O: 'Фонд Длинное Имя', Q: '100.0000000000', S: '1.10000000', T: '110.00', V: 'RUB', W: '0.00' },
  { E: '18000000002', H: '11.12.2026 12:00:00', K: '14.12.2026', L: 'МБ ФР', M: 'RU000A1000B1', O: 'ОФЗ 11111', Q: '1.0000000000', S: '80.00000000', T: '810.00', V: 'RUB', W: '1.00', Y: 'RUB' },
  { E: 'Незавершенные сделки' }, { E: 'За указанный период сделок нет' },
  { C: 'Движение денежных средств за период' }, { C: 'Фондовый рынок', L: 'На начало периода', O: 'Денежная позиция' }, { O: 'RUB', Q: 'денежных' }, { O: '1500.0000000000', Q: '1500.0000000000' },
  { C: 'Дата', J: 'Наименование операции', K: 'Комментарий', R: 'Стоимость на конец дня, руб.' }, { O: 'RUB', R: 'ден. позиций' },
  { C: '46367', G: '46367.02', J: 'Расчеты по сделке 18000000001', K: 'c Фонд Длинное Имя', O: '-110.0000000000', AA: '10000001-000' },
  { C: '46370', G: '46370.02', J: 'Расчеты по сделке 18000000002', K: 'c ОФЗ 11111', O: '-800.0000000000', AA: '10000001-000' },
  { G: '46370.02', J: 'НКД по сделке', K: 'c ОФЗ 11111', O: '-10.0000000000', AA: '10000001-000' },
  { G: '46370.02', J: 'Комиссия по сделке 18000000002', K: 'по сделке с ОФЗ 11111', O: '-1.0000000000', AA: '10000001-000' },
  { G: '46370.6', J: 'Перевод', K: 'погашение купона 11111RMFS (облигации Минфин России) д.ф.11.12.26', O: '30.0000000000', R: '609.0000000000', AA: '10000001-000' },
  { K: 'Итого:', O: '-891.00' }, { L: 'На конец периода', O: 'Денежная позиция' }, { O: 'RUB', Q: 'денежных' }, { O: '609.0000000000', Q: '609.0000000000' }, { L: 'В том числе', O: 'RUB' }, { L: 'Купоны', O: '30.00' },
];
const line = s => ({ cells: s.split(' | ').map(c => { const i = c.indexOf(':'); return { x: Number(c.slice(0, i)), s: c.slice(i + 1) }; }) });
const pdf = ['49:Отчетный период | 275:11.12.2026 - 14.12.2026', '49:Ген. соглашение | 259:№ 10000001 от 20.01.2026', '316:Отчет по сделкам и операциям (Отчет брокера)',
  '46:Динамика позиций за период', '46:Инструмент | 117:Актив ¹ | 470:кол-во,', '46:Валюта | 117:RUB | 478:1 500,00 | 563:1 500,00 | 654:609,00 | 739:609,00 | 824:609,00 | 855:РЦБ | 946:10000001-', '946:000',
  '46:Облигации | 117:ОФЗ 11111 | 478:2 | 563:1 600,00 | 654:3 | 739:2 400,00 | 824:3 | 855:НРД | 946:10000001-', '946:000', '117:RU000A1000B1',
  '619:М.А. Тащилина', '93:Уполномоченное лицо', '510:Страница 1 из 2', '1072:26.12.2026 17:52:17', '49:Отчетный период | 275:11.12.2026 - 14.12.2026',
  '46:Прочее | 117:Фонд Длинное | 478:0 | 563:0,00 | 654:100 | 739:110,00 | 824:100 | 855:НРД | 946:10000001-', '117:Имя', '117:RU000A1000F2', '117:Стоимость всех позиций, руб. | 548:3 100,00 | 719:3 119,00',
  '47:Завершенные сделки', '47:18000000001 | 136:10.12.2026 | 191:11.12.2026 | 251:МБ ФР | 319:RU000A1000F2 | 398:Фонд Длинное | 517:100 | 546:1,10000000 | 648:110,00 | 681:RUB | 763:0,00', '47:-2100156555', '138:12:00:00 | 194:0:38:02 | 398:Имя',
  '47:18000000002 | 136:11.12.2026 | 191:14.12.2026 | 251:МБ ФР | 319:RU000A1000B1 | 398:ОФЗ 11111 | 523:1 | 541:80,00000000 | 648:810,00 | 681:RUB | 763:1,00 RUB', '47:-2100156556', '251:⁶ Места заключения сделок',
  '47:Незавершенные сделки', '45:За указанный период сделок нет', '46:Движение денежных средств за период', '378:На начало периода | 472:Денежная позиция', '46:Фондовый рынок', '542:RUB | 630:денежных', '532:1 500,00 | 648:1 500,00',
  '609:Стоимость на конец дня, руб.', '145:Наименование', '46:Дата | 145:операции | 250:Комментарий | 541:RUB | 614:ден. позиций',
  '51:11.12.2026 | 105:00:38:02 | 145:Расчеты по сделке | 250:c Фонд Длинное Имя | 530:- 110,00 | 653:1 390,00 | 917:10000001-000', '145:18000000001',
  '51:14.12.2026 | 105:00:38:02 | 145:Расчеты по сделке | 250:c ОФЗ 11111 | 530:- 800,00 | 917:10000001-000', '145:18000000002', '105:00:38:02 | 145:НКД по сделке | 250:c ОФЗ 11111 | 530:- 10,00 | 917:10000001-000',
  '105:00:38:02 | 145:Комиссия по сделке | 250:по сделке с ОФЗ 11111 | 536:- 1,00 | 917:10000001-000', '145:18000000002',
  '105:14:51:13 | 145:Перевод | 250:погашение купона | 338:11111RMFS (облигации | 537:30,00 | 653:609,00 | 751:3 119,00 | 917:10000001-000', '250:Минфин России) д.ф.11.12.26', '437:Итого: | 525:- 891,00',
  '156:На конец периода | 245:Денежная позиция', '315:RUB | 404:денежных', '310:609,00 | 426:609,00', '46:В том числе | 315:RUB'].map(line);

const x = F.xlsx(xlsx, 'r'), p = F.pdf(pdf, 'r');
const cx = await F.csvs(x, 'r'), cp = await F.csvs(p, 'r');
eq([x.acct, x.from, x.to, x.begin.RUB, x.end.RUB], ['10000001', '2026-12-11', '2026-12-14', 1500, 609], 'the account, the period, the balances');
eq(cx.cash.split('\n').slice(1).map(l => l.split(',').slice(-2, -1)[0]), ['1390.00', '590.00', '580.00', '579.00', '609.00'], 'counted from the opening balance');
eq(cx.trades.split('\n').slice(1), [
  'Alfa,10000001,2026-12-10,buy,FNDX,Фонд Длинное Имя,100,1.1,RUB,,,-110.00,,r',
  'Alfa,10000001,2026-12-11,buy,SU1,ОФЗ 11111,1,800,RUB,10,1,-810.00,,r',
  'Alfa,10000001,2026-12-14,dividend,SU1,ОФЗ 11111 (купон),30,10,RUB,,,30.00,2026-12-11,r'], 'the deals, the bond in money, the coupon per bond held (2 from before)');
eq(cp.cash, cx.cash, 'PDF: the same cash');
eq(cp.trades, cx.trades, 'PDF: the same deals and payouts');
eq(p.positions.filter(q => q.isin), x.positions.filter(q => q.isin), 'PDF: the same holdings, a name on two lines, over a page break');
const fresh = () => new Function('mpMoexFetch', `${code}; return alfaReportCsvs;`)(moex);
silent = 2;
eq((await fresh()(x, 'r')).trades, cx.trades, 'MOEX silent twice: asked again');
silent = 4;
eq(await fresh()(x, 'r').then(() => 'loaded', e => /MOEX doesn't answer/.test(e.message)), true, 'MOEX silent: not loaded, no paper left out');
// the bond stored in the database: MOEX asked about the fund only, once
let asked = [];
const db = { from: () => ({ select: () => ({ not: async () => ({ data: [{ secid: 'SU1', isin: 'RU000A1000B1', regnumber: '11111RMFS', type: 'ofz_bond', shortname: 'ОФЗ 11111' }] }) }) }) };
const kept = new Map(), store = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
const withDb = () => new Function('mpMoexFetch', 'sb', 'localStorage', `${code}; return alfaReportCsvs;`)(u => { asked.push(new URL(u).searchParams.get('q')); return moex(u); }, db, store);
eq([(await withDb()(x, 'r')).trades === cx.trades, asked], [true, ['RU000A1000F2']], 'the bond from the database, MOEX asked about the new paper only');
asked = [];
eq([(await withDb()(x, 'r')).trades === cx.trades, asked], [true, []], 'the next time: MOEX not asked');
x.ops.pop();
eq(await F.csvs(x, 'r').then(() => 'loaded', e => /adds up to 579 RUB.*609 -- not loaded/.test(e.message)), true, 'a row lost: refused');
eq(F.period('Брокерский 10000001 (01.10.26-25.12.26).xml'), ['2026-10-01', '2026-12-25'], "the XML's period from its name");
if (bad) { console.log(`${bad} FAILED`); process.exit(1); }
console.log('ALL PASSED');
