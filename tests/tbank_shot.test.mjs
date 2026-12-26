// Checks the page's reading of a T-Investments operations screenshot (js/app/portfolio-import.js: mpTbankShotParse,
// mpTbankShotMissing) on the lines the OCR gives. Run: node tests/tbank_shot.test.mjs
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../js/app/portfolio-import.js', import.meta.url), 'utf8');
const code = src.slice(src.indexOf('const MP_RU_MONTHS'), src.indexOf('let mpShotOcr'));
const { parse, missing } = new Function(`${code}; return { parse: mpTbankShotParse, missing: mpTbankShotMissing };`)();
let bad = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad++; };
const eq = (a, b, what) => check(JSON.stringify(a) === JSON.stringify(b), `${what}${JSON.stringify(a) === JSON.stringify(b) ? '' : `: ${JSON.stringify(a)}`}`);

const lines = ['14:34 ® „и! = сл', '< Все счета У', 'Операции Активные заявки', '24 декабря',
  'Покупка 22 лотов фонда Г —183,04 Р', 'Брокерский счёт', 'Покупка 1 акции Т-Технол‹ —272,12 Р', 'Брокерский счёт',
  'Комиссия за операцию -0,99 Р', 'Брокерский счёт', 'Продажа 9 Юань +110,35 Р', 'Брокерский счёт', '17 декабря',
  'Удержание налога по дивиде! —-28 Р', 'Брокерский счёт', 'Выплата дивидендов по ак +1 220,8 ₽', 'Брокерский счёт', 'Портфель Что купить Пульс Чат Профиль'];
const r = parse(lines, '2026-12-26');
eq(r.ops.map(o => [o.day, o.amount, o.currency]), [['2026-12-24', -183.04, 'RUB'], ['2026-12-24', -272.12, 'RUB'], ['2026-12-24', -0.99, 'RUB'],
  ['2026-12-24', 110.35, 'RUB'], ['2026-12-17', -28, 'RUB'], ['2026-12-17', 1220.8, 'RUB']], 'six operations, their days and signs');
eq(r.unread, [], 'nothing unread');
eq(parse(['Операции Активные заявки', '30 декабря', 'Купон +5 Р', 'Вчера', 'Купон +6 $', '3 мая 2024', 'Купон +7 €'], '2027-01-02').ops.map(o => [o.day, o.currency]),
  [['2026-12-30', 'RUB'], ['2027-01-01', 'USD'], ['2024-05-03', 'EUR']], 'last year\'s December in January, yesterday, a year given');
eq(parse(['Операции Активные заявки', 'Купон +5 Р', '3 мая', 'Купон 7,10 Р'], '2026-12-26'), { ops: [], unread: ['Купон +5 Р', 'Купон 7,10 Р'] }, 'no day above it, no sign: said, not guessed');
eq(parse(['Chat', 'Hello +5 P'], '2026-12-26'), null, 'another screen');

const op = (day, amount, currency = 'RUB') => ({ day, amount, currency });
eq(missing([op('2026-12-24', -5), op('2026-12-24', -5)], [op('2026-12-24', -5)]).length, 1, 'a row stands for one operation');
eq(missing([op('2026-12-24', -5), op('2026-12-24', -7), op('2026-12-24', 9)], [op('2026-12-25', -5), op('2026-12-28', -7), op('2026-12-24', 9, 'CNY')]).map(o => o.amount), [9],
  'the next day, the settlement day; not another currency');
if (bad) { console.log(`${bad} FAILED`); process.exit(1); }
console.log('ALL PASSED');
