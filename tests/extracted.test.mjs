// Checks the pure functions taken out of the tabs' big renders: a deal's
// yield (mpIrr, the Bonds & deposits tab), the day arithmetic (mpDayShift,
// mpWorkDays), the expected salary's pay days and the bars' periods (the
// Expenses tab).
// Run: node tests/extracted.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

let failed = 0;
const check = (name, f) => {
  try { f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); }
};
// the named top-level declarations of a page script, alone (not the code it runs on load)
const pick = (file, names) => {
  const src = readFileSync(new URL(`../js/app/${file}`, import.meta.url), 'utf8');
  return names.map(n => {
    const m = src.match(new RegExp(`^(?:async )?function ${n}\\([^]*?\\n}\\n|^const ${n} = .*\\n`, 'm'));
    if (!m) throw new Error(`${n} not in ${file}`);
    return m[0];
  }).join('\n');
};
const ctx = { Date, Math, Number, String, Map, Set, Array, Object, Infinity, mpExpRollingDays: new Map() };
vm.createContext(ctx);
vm.runInContext([
  pick('common.js', ['mpDayShift']),
  pick('maturities.js', ['mpIrr', 'mpBondScore', 'mpBondPick']),
  pick('expenses-render.js', ['mpMonthEnd', 'mpNextMonth', 'mpWorkDays', 'mpExpExpectedPays', 'mpExpBarBuckets']),
].join('\n') + '\n;Object.assign(globalThis, { mpDayShift, mpIrr, mpBondScore, mpBondPick, mpMonthEnd, mpNextMonth, mpWorkDays, mpExpExpectedPays, mpExpBarBuckets });', ctx);
const plain = v => JSON.parse(JSON.stringify(v));

check('mpBondPick: between the roubles and the share short', () => {
  const big = { target: 16000, short: 4000, price: 800 }, small = { target: 3400, short: 1800, price: 544 };
  // 4000 * 25% = 1000 against 1800 * 53% = 953; then 3200 * 20% = 640
  assert.equal(ctx.mpBondPick([big, small], 5000), 0);
  assert.equal(ctx.mpBondPick([{ ...big, short: 3200 }, small], 5000), 1);
});
check('mpBondPick: the change not into a cheaper bond well behind', () => {
  // the plan of 30.11.2026: 662 roubles left, 2034 at 821 out of reach
  const y2034 = { target: 17156, short: 4021, price: 821 }, y2041 = { target: 3439, short: 1265, price: 544 };
  assert.equal(ctx.mpBondPick([y2034, y2041], 662), -1);
  assert.equal(ctx.mpBondPick([y2034, y2041], 900), 0);
  // within one bond of the one out of reach: taken
  assert.equal(ctx.mpBondPick([y2034, { ...y2041, short: 1800 }], 662), 1);
  // a yuan bond out of reach doesn't hold the rouble ones
  assert.equal(ctx.mpBondPick([{ target: 90000, short: 60000, price: 12700, cny: true }, y2041], 662), 1);
  assert.equal(ctx.mpBondPick([y2034, y2041], 100), -1);
});

check('mpDayShift: forward, back, over a month and a year', () => {
  assert.equal(ctx.mpDayShift('2026-11-21', 1), '2026-11-22');
  assert.equal(ctx.mpDayShift('2026-03-01', -1), '2026-02-28');
  assert.equal(ctx.mpDayShift('2026-12-31', 1), '2027-01-01');
  assert.equal(ctx.mpDayShift('2026-11-21', 0), '2026-11-21');
});
check('mpIrr: one year +10% is 10%; no sign change is null', () => {
  assert.ok(Math.abs(ctx.mpIrr([[0, -100], [1, 110]]) - 10) < 1e-6);
  assert.ok(Math.abs(ctx.mpIrr([[0, -1000], [0.5, 60], [1, 1060]]) - 12.36) < 0.01);
  assert.equal(ctx.mpIrr([[0, 100], [1, 110]]), null);
});
check('mpWorkDays: Mon-Fri only', () => {
  assert.equal(ctx.mpWorkDays('2026-11-16', '2026-11-22'), 5);   // Mon..Sun
  assert.equal(ctx.mpWorkDays('2026-10-01', '2026-10-31'), 22);
  assert.equal(ctx.mpWorkDays('2026-10-20', '2026-10-31'), 9);
});
check('mpExpExpectedPays: a job from 20.10: 9/22 of October with November, then a month a month', () => {
  const pays = plain(ctx.mpExpExpectedPays({ from_day: '2026-10-20', to_day: null }, '2026-12-31'));
  assert.deepEqual(pays, [['2026-11-30', 9 / 22], ['2026-11-30', 1], ['2026-12-31', 1]]);
  assert.deepEqual(plain(ctx.mpExpExpectedPays({ from_day: '2026-01-01', to_day: '2026-02-15' }, '2026-12-31')),
    [['2026-01-31', 1], ['2026-02-28', 10 / 20]]);
});
check('mpExpBarBuckets: by month, 12 months with this one', () => {
  const b = ctx.mpExpBarBuckets(false, 'month', '12', '2026-11-21', '2024-01-01');
  assert.equal(b.buckets.length, 12);
  assert.equal(b.buckets[0], '2025-12'); assert.equal(b.buckets[11], '2026-11');
  assert.equal(b.startDay, '2025-12-01');
  assert.equal(b.bucket('2026-02-14'), '2026-02');
});
check('mpExpBarBuckets: by quarter and year', () => {
  const q = ctx.mpExpBarBuckets(false, 'quarter', '12', '2026-11-21', '2024-01-01');
  assert.deepEqual(plain(q.buckets), ['2025 Q4', '2026 Q1', '2026 Q2', '2026 Q3', '2026 Q4']);
  assert.equal(q.bucket('2026-05-03'), '2026 Q2');
  const y = ctx.mpExpBarBuckets(false, 'year', 'all', '2026-11-21', '2024-03-05');
  assert.deepEqual(plain(y.buckets), ['2024', '2025', '2026']);
  assert.equal(y.startDay, '2024-03-01');
});
check('mpExpBarBuckets: rolling months end today, stop at the first day', () => {
  ctx.mpExpRollingDays.clear();
  const r = ctx.mpExpBarBuckets(true, 'month_td', '12', '2026-11-21', '2026-08-10');
  assert.deepEqual(plain(r.buckets), ['-3 months', '-2 months', '-1 month', 'this month']);
  assert.deepEqual(plain(ctx.mpExpRollingDays.get('this month')), ['2026-10-22', '2026-11-21']);
  assert.equal(r.startDay, '2026-07-22');
  assert.equal(r.bucket('2026-10-21'), '-1 month');
  assert.equal(r.bucket('2026-10-22'), 'this month');
});
check('the daily spending of a past salary: what was spent till the next one, nothing left on its eve', () => {
  const c = vm.createContext({});
  vm.runInContext(pick('capital.js', ['mpSpentBudgets']) + '\nglobalThis.f = mpSpentBudgets;', c);
  const d = (day, daily, housing = 0) => ({ day, daily, housing });
  const at = c.f(['2026-07-30', '2026-08-28'], [d('2026-07-30', 7), d('2026-08-01', 100, 900), d('2026-08-10', 50), d('2026-08-12', -20), d('2026-08-27', 30), d('2026-08-28', 40)]);
  const usd = day => at(day).usd;
  assert.deepEqual(['2026-07-30', '2026-07-31', '2026-08-01', '2026-08-10', '2026-08-12', '2026-08-26', '2026-08-27'].map(usd), [1060, 1060, 60, 10, 30, 30, 0]);
  assert.equal(at('2026-08-28'), null);   // the budget still running: the forecast
});
check('the emergency fund by day: the banks\' money before Turkey, none till the first salary on Cyprus, the queue after', () => {
  const c = vm.createContext({ mpSpending: {} });
  vm.runInContext([pick('portfolio-tables.js', ['MP_CUSHION_USD', 'mpWithCushion']),
    readFileSync(new URL('../js/app/portfolio-tables.js', import.meta.url), 'utf8').match(/^const mpCushionMatch = [^]*?;\n/m)[0],
    "const mpCushionSources = [{ account: 'Wise', instrument_type: 'cash', currency: '' }, { account: 'Revolut', instrument_type: 'cash', currency: '' }];",
    pick('capital.js', ['MP_FUND_BEFORE_TBC', 'MP_FUND_TURKEY_FROM', 'MP_FUND_SALARY_FROM', 'MP_FUND_REVOLUT', 'MP_FUND_RAIFFEISEN_TILL', 'MP_FUND_NOT_BANKS', 'mpFundOn', 'mpTakeReserves'])].join('\n') + '\nglobalThis.take = mpTakeReserves;', c);
  const cash = (account, value_usd) => ({ account, instrument_type: 'cash', currency: 'RUB', value_usd });
  const on = (day, rows, boxes) => {
    const all = rows.reduce((n, r) => n + r.value_usd, 0);
    const b = c.take({ cash: all, liquid: 0 }, { day, rows, pots: [{ ccy: '', usd: 1000, sources: [{ account: 'T-Bank', instrument_type: 'cash', currency: '' }] }] }, boxes);
    assert.equal(b.cash + b.cushion + b.spending, all);
    return [b.cushion, b.spending];
  };
  const both = { cushion: true, spending: true };
  const ru = [cash('T-Bank', 9000), cash('Sber', 4000), cash('cash', 500), cash('Binance', 100)];
  assert.deepEqual(on('2022-03-03', ru, { ...both, beforeTurkey: true }), [12000, 1000]);
  assert.deepEqual(on('2022-03-03', ru, { cushion: true, spending: false, beforeTurkey: true }), [12000, 0]);
  assert.deepEqual(on('2022-03-03', ru, { cushion: false, spending: true, beforeTurkey: true }), [0, 1000]);
  // its own box not ticked: no fund before Turkey
  assert.deepEqual(on('2022-03-03', ru, both), [0, 1000]);
  assert.deepEqual(on('2022-03-03', ru, { cushion: false, spending: true }), [0, 1000]);
  assert.deepEqual(on('2022-03-04', ru, both), [0, 1000]);
  const cy = [cash('Bank of Cyprus', 3000), cash('Wise', 9000), cash('T-Bank', 2000)];
  assert.deepEqual(on('2025-07-16', cy, both), [0, 1000]);
  assert.deepEqual(on('2025-07-17', cy, both), [10000, 1000]);
  const rev = [cash('Wise', 2000), cash('Revolut', 5000), cash('T-Bank', 2000)];
  for (const [day, fund] of [['2026-05-24', 2000], ['2026-05-25', 7000], ['2026-05-27', 7000], ['2026-05-28', 2000]]) assert.deepEqual(on(day, rev, both), [fund, 1000]);
  assert.deepEqual(on('2026-10-04', rev, both), [2000, 1000]);
  assert.deepEqual(on('2026-10-05', rev, both), [7000, 1000]);
  // the wallet's dollars and euros (not dinars), Raiffeisen's euros while its card worked
  const of = (account, currency, value_usd) => ({ account, instrument_type: 'cash', currency, value_usd });
  const hand = [cash('Wise', 2000), cash('T-Bank', 1000), of('cash', 'USD', 400), of('cash', 'EUR', 90), of('cash', 'RSD', 30), of('Raiffeisen', 'EUR', 140)];
  assert.deepEqual(on('2026-03-31', hand, both), [2630, 1000]);
  assert.deepEqual(on('2026-04-01', hand, both), [2490, 1000]);
});
check('mpExpBarBuckets: a month too short takes its last day (31.03 back one month: 28.02)', () => {
  ctx.mpExpRollingDays.clear();
  ctx.mpExpBarBuckets(true, 'month_td', '12', '2026-03-31', '2026-01-01');
  assert.deepEqual(plain(ctx.mpExpRollingDays.get('-1 month')), ['2026-02-01', '2026-02-28']);
});

console.log(failed ? `\n${failed} failed` : '\nall ok');
process.exit(failed ? 1 : 0);
