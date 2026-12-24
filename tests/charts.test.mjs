// Checks the Charts tab's target pies (js/app/) on a synthetic portfolio:
//   1. with no salary, every target pie's targets add up to its own total;
//   2. "Russian infrastructure vs the rest": Russia's target is 5% of the total;
//   3. with a salary, the plan buys exactly the salary (plus spent excess cash),
//      sells nothing, and each target pie's targets add up to its total after it.
// Run: node tests/charts.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { pageScript } from './page_scripts.mjs';

const script = pageScript();

// A do-nothing DOM / library stand-in: any property is another stub, any call returns a stub.
const stub = () => new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k in t ? t[k] : (t[k] = stub())),
  apply: () => stub(),
  construct: () => stub(),
});
// Supabase: every query resolves to the rows given for its table (none by default).
let tables = {};
const query = table => {
  const q = new Proxy({}, {
    get: (_, k) => (k === 'then' ? (res) => res({ data: tables[table] || [], error: null }) : () => q),
  });
  return q;
};
const ctx = {
  console, Math, JSON, Date, Intl, Object, Array, Number, String, Map, Set, Promise, setTimeout, clearTimeout,
  requestAnimationFrame: () => 0,
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  localStorage: { getItem: () => null, setItem: () => {} },
  fetch: () => new Promise(() => {}),
  document: stub(),
  Plotly: stub(),
  window: { supabase: { createClient: () => ({ from: query, auth: {
    getSession: () => new Promise(() => {}), onAuthStateChange: () => {}, getUser: () => new Promise(() => {}),
  } }) } },
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(`${script}
;globalThis.__t = {
  build: (...a) => { a[3] = mpChartsRun; return mpBuildCharts(...a); }, plan: mpSalaryPlan, deltas: mpSalaryDeltas,
  setData: d => { DATA = d; }, setPie: f => { mpTargetPie = f; },
  incomeDays: mpExpIncomeDays,
};`, ctx);
const T = ctx.__t;
// the netting lives in js/lookthrough_treemap.js (the page's module script sets these globals)
{
  const net = await import('../js/lookthrough_treemap.js');
  Object.assign(ctx, { MP_RU_ACCOUNTS: net.RU_ACCOUNTS, mpIsRuInfra: net.isRuInfra, mpNetCreditIntoLiquid: net.netCreditIntoLiquid });
}

// ---- synthetic portfolio ----
const row = (account, ticker, value_usd, extra) => ({ account, ticker, value_usd, quantity: 1, price_usd: value_usd, ...extra });
const us = { asset_class: 'us_stock', instrument_type: 'stock', currency: 'USD', underlying_currency: 'USD', infra_region: 'foreign' };
const ruS = { asset_class: 'moex_share', instrument_type: 'stock', currency: 'RUB', underlying_currency: 'RUB', infra_region: 'ru' };
const data = [
  row('IBKR', 'VWRA', 20000, { ...us, asset_class: 'western_etf' }),
  row('IBKR', 'AAPL', 1500, us),
  row('Freedom24', 'VWCE', 4000, { ...us, asset_class: 'western_etf', currency: 'EUR', underlying_currency: 'EUR' }),
  row('T-Bank', 'SBER', 600, ruS),
  row('Sber', 'SU26', 1100, { ...ruS, asset_class: 'moex_bond', instrument_type: 'bond' }),
  row('Sber', 'SBBY', 1000, { ...ruS, asset_class: 'moex_bond_etf', instrument_type: 'bond', underlying_currency: 'CNY' }),
  row('T-Bank', 'DEPOSIT:T-Bank RUB 16%', 1080, { ...ruS, asset_class: 'deposit', instrument_type: 'deposit' }),
  row('Yandex Bank', 'SAVINGS:Yandex Bank RUB', 2300, { ...ruS, asset_class: 'savings_account', instrument_type: 'liquid' }),
  row('Revolut', 'FUND', 10000, { ...us, asset_class: 'money_market_fund', instrument_type: 'liquid' }),
  row('Revolut', 'BOND', 1000, { ...us, asset_class: 'bond', instrument_type: 'bond' }),
  row('Revolut', 'XAU', 3100, { ...us, asset_class: 'gold', instrument_type: 'gold' }),
  row('Bybit', 'BTC', 3300, { ...us, asset_class: 'crypto', instrument_type: 'crypto' }),
  row('Bybit', 'ETH', 900, { ...us, asset_class: 'crypto', instrument_type: 'crypto' }),
];
const cashRows = [
  { account: 'Revolut', currency: 'USD', instrument_type: 'cash', value_usd: 11200 },
  { account: 'Sber', currency: 'RUB', instrument_type: 'cash', value_usd: 8 },
  { account: 'T-Bank', currency: 'RUB', instrument_type: 'credit', value_usd: -2130 },
];
const base = { data, cashRows, realEstateRows: [], fxByCurrency: { USD: 1, EUR: 1.1, RUB: 0.012, CNY: 0.14 } };
// The other tabs' targets as the page hands them to the charts; the checks
// below read their expected values from here.
const INPUT = {
  currentWCny: 0.257, ruAllocTargetRaw: { target: { Stocks: 21.9, Bonds: 78.1 } }, usAllocTargetRaw: { Stocks: 77.6, Bonds: 22.4 },
  usTargetWeightsRaw: [{ ticker: 'AAPL', target: 50, z: 0 }, { ticker: 'MSFT', target: 50, z: 0 }],
  ruTargetWeightsRaw: [{ ticker: 'SBER', target: 100, z: 0 }],
};
T.setData(INPUT);

// Capture every target pie drawn.
let pies = [];
T.setPie((el, title, items, note, targetTotal, shareOfTarget, before, money, bought) => {
  const total = items.reduce((a, it) => a + Math.max(0, it.usd), 0);
  const whole = shareOfTarget && targetTotal ? targetTotal : total;
  const targetSum = items.reduce((a, it) => a + it.target / 100 * whole, 0);
  // `whole`: the total the targets are shares of -- the chart's own total, or
  // the target total it was given (s2 for "Russian infrastructure without stocks").
  pies.push({ title, items, total, whole, targetSum, before });
});

let failures = 0;
const check = (ok, msg) => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
const near = (a, b, tol = 0.5) => Math.abs(a - b) <= tol;

function targetChecks(pies, tag) {
  const vs = pies.find(p => /vs the rest/.test(p.title));
  const ru = vs && vs.items.find(it => /Russia/.test(it.label));
  checkT(tag, ru && near(ru.target, 5, 1e-9), `Russia vs the rest: Russia target ${ru && ru.target}% = 5%`);
  // 7. Chart 12: yuan bonds' target = the USD/RUB -> CNY Weight target (no yuan deposits here).
  const noStocks = pies.find(p => /without stocks/.test(p.title));
  const cny = noStocks && noStocks.items.find(it => it.label === 'bonds 🏛️ 🇨🇳');
  const wCny = INPUT.currentWCny * 100;
  checkT(tag, cny && near(cny.target, wCny, 0.005), `Russia without stocks: yuan bonds target ${cny && cny.target.toFixed(3)}% = w_CNY ${wCny}%`);
  // 8. Chart 8: Russian stocks' target = the ERP & Stocks/Bonds Allocation stocks target.
  const ruInfra = pies.find(p => /^8\. Russian infrastructure/.test(p.title));
  const ruStock = ruInfra && ruInfra.items.find(it => it.label === 'stock 📈 🇷🇺');
  const ruA = INPUT.ruAllocTargetRaw.target;
  const stocksPct = ruA.Stocks / (ruA.Stocks + ruA.Bonds) * 100;
  checkT(tag, ruStock && near(ruStock.target, stocksPct, 0.005), `Russian infrastructure: stocks target ${ruStock && ruStock.target.toFixed(3)}% = ${stocksPct}%`);
  // 9, 10. Chart 3: gold and crypto 5% each.
  const types3 = pies.find(p => /^3\. Asset types/.test(p.title));
  for (const [label, name] of [['gold 🥇', 'gold'], ['crypto ₿', 'crypto']]) {
    const it = types3 && types3.items.find(x => x.label === label);
    checkT(tag, it && near(it.target, 5, 0.005), `Asset types: ${name} target ${it && it.target.toFixed(3)}% = 5%`);
  }
  // 11. Chart 5: US single stocks 5%.
  const c5 = pies.find(p => /US single stocks apart/.test(p.title));
  const singles = c5 && c5.items.find(x => /^US single stocks/.test(x.label));
  checkT(tag, singles && near(singles.target, 5, 0.005), `Stocks by country: US single stocks target ${singles && singles.target.toFixed(3)}% = 5%`);
  // 12. Chart 9: stocks at the US ERP target.
  const c9 = pies.find(p => /^9\. Stocks, bonds/.test(p.title));
  const st9 = c9 && c9.items.find(x => x.label === 'stock 📈');
  const usA = INPUT.usAllocTargetRaw;
  const usPct = usA.Stocks / (usA.Stocks + usA.Bonds) * 100;
  checkT(tag, st9 && near(st9.target, usPct, 0.005), `Stocks, bonds, deposits, liquid: stocks target ${st9 && st9.target.toFixed(3)}% = US ERP ${usPct}%`);
  // 13-17. Chart 12's dollar targets = chart 8's, slice by slice.
  const usdTarget = (p, label) => { const it = p && p.items.find(x => x.label === label); return it ? it.target / 100 * p.whole : 0; };
  for (const label of ['bonds 🏛️ 🇨🇳', 'bonds 🏛️ 🇷🇺', 'deposit 🏦 🇷🇺', 'liquid assets 💧 🇷🇺']) {
    const a = usdTarget(noStocks, label), b = usdTarget(ruInfra, label);
    checkT(tag, near(a, b, 0.5), `Russia without stocks vs Russian infrastructure: ${label} target $${a.toFixed(2)} = $${b.toFixed(2)}`);
  }
  // 18-21. Chart 9's dollar targets = chart 3's, slice by slice.
  for (const label of ['stock 📈', 'bond 🏛️', 'deposit 🏦', 'liquid assets 💧']) {
    const a = usdTarget(c9, label), b = usdTarget(types3, label);
    checkT(tag, near(a, b, 0.5), `Stocks, bonds, deposits, liquid vs Asset types: ${label} target $${a.toFixed(2)} = $${b.toFixed(2)}`);
  }
  // 23. Chart 5's target total = chart 3's stock target, or today's stocks
  // when those are more (nothing is sold).
  const stock3 = usdTarget(types3, 'stock 📈');
  const want5 = c5 ? Math.max(stock3, c5.total) : NaN;
  checkT(tag, c5 && near(c5.whole, want5, 0.5), `Stocks by country: target total $${c5 && c5.whole.toFixed(2)} = max(Asset types stock target $${stock3.toFixed(2)}, stocks now $${c5 && c5.total.toFixed(2)})`);
  // 24. Chart 5's Russia target = chart 8's Russian stock target.
  const ru5 = usdTarget(c5, 'Russia 🇷🇺'), ru8 = usdTarget(ruInfra, 'stock 📈 🇷🇺');
  checkT(tag, near(ru5, ru8, 0.5), `Stocks by country: Russia target $${ru5.toFixed(2)} = Russian infrastructure stock target $${ru8.toFixed(2)}`);
  // 22. Chart 9's target total = chart 3's total less its emergency fund and its cash, gold and crypto targets.
  const cushion = vm.runInContext('MP_CUSHION_USD', ctx);
  const rest3 = types3 ? types3.whole - cushion - ['cash 💵', 'gold 🥇', 'crypto ₿'].reduce((a, l) => a + usdTarget(types3, l), 0) : NaN;
  checkT(tag, c9 && near(c9.whole, rest3, 0.5), `Stocks, bonds, deposits, liquid: target total $${c9 && c9.whole.toFixed(2)} = Asset types total less cash / gold / crypto targets $${rest3.toFixed(2)}`);

}
const checkT = (tag, ok, msg) => check(ok, `${tag} — ${msg}`);

async function scenario(name, base, SALARY) {
  console.log(`\n== ${name}`);
  // 1 + 2: no salary
  pies = [];
  await T.build(base, [], true, 1, 0, null, null);
  check(pies.length >= 7, `target pies drawn without a salary: ${pies.length}`);
  // (a chart's total is `whole`: its own total, or the target total it was
  // given -- s2 = s1 - x1 for "Russian infrastructure without stocks")
  for (const p of pies) check(near(p.targetSum, p.whole), `no salary — ${p.title}: targets ${p.targetSum.toFixed(2)} = total ${p.whole.toFixed(2)}`);
  targetChecks(pies, 'no salary');

  // 3: with a salary

  const ctxM = await T.build(base, [], false, 2, 0, null, null);
  // The page's defaults: every salary option off. In this sandbox the checkboxes
  // read as checked, so the plan would otherwise sell with all of them on.
  const OPTIONS_OFF = { liquid: false, ruLiquid: false, ruCash: false, sellYuan: false, sellStocks: false };
  const plan = T.plan(ctxM, SALARY, OPTIONS_OFF);
  const deltas = T.deltas(ctxM, plan);
  const spent = SALARY + plan.parts.cashFree;
  const bought = deltas.reduce((a, r) => a + r.value_usd, 0);
  check(near(bought, SALARY, 1), `salary plan adds ${bought.toFixed(2)} = salary ${SALARY}`);
  pies = [];
  await T.build(base, deltas, true, 3, SALARY, ctxM.before, plan);
  targetChecks(pies, 'salary');
  for (const p of pies) {
    check(near(p.targetSum, p.whole, 1), `salary — ${p.title}: targets ${p.targetSum.toFixed(2)} = total after ${p.whole.toFixed(2)}`);
    if (/vs the rest/.test(p.title)) continue;   // Russia is only ever not topped up there
    for (const it of p.items) {
      const was = (p.before || {})[it.label] || 0;
      if (it.label !== 'cash 💵' && !/liquid|bonds 🏛️ 🇨🇳|^bond /.test(it.label)) check(it.usd >= was - 0.01, `salary — ${p.title} / ${it.label}: nothing sold (${was.toFixed(2)} → ${it.usd.toFixed(2)})`);
    }
  }
}
await scenario('Russia above 5%, cash above $10,000', base, 5000);
// Russia well under 5%, little cash, crypto under 5%.
const small = { ...base,
  data: base.data.map(r => (r.account === 'Revolut' && r.ticker === 'FUND' ? { ...r, value_usd: 60000 } : r.ticker === 'BTC' ? { ...r, value_usd: 800 } : r)),
  cashRows: base.cashRows.map(r => (r.account === 'Revolut' ? { ...r, value_usd: 4000 } : r)),
};
await scenario('Russia under 5%, cash under $10,000', small, 20000);
await scenario('Russia above 5%, no salary money left for Russia', base, 300);

// The salary's dollars (RemotePass, TBC) beyond the fund and the day-to-day money: liquid assets, not cash (23.12.2026)
{
  tables = { cushion_sources: [['Ziraat Bank', 'cash', ''], ['TBC Bank', 'liquid', ''], ['TBC Bank', 'cash', 'USD'], ['Revolut', 'liquid', 'USD']]
    .map(([account, instrument_type, currency], i) => ({ account, instrument_type, currency, position: i + 1 })) };
  vm.runInContext('mpCushionLoading = null; mpSpendingLoad = async () => { mpSpending = { usd: 1300, monthly: 1900, spent: 600, since: "2026-12-18" }; };', ctx);
  const tbc = { asset_class: 'savings_account', instrument_type: 'liquid', currency: 'GEL', underlying_currency: 'GEL', infra_region: 'foreign' };
  const withSalary = { ...base, data: [...base.data, row('TBC Bank', 'SAVINGS:TBC Bank GEL', 7000, tbc)],
    cashRows: [{ account: 'Ziraat Bank', currency: 'USD', instrument_type: 'cash', value_usd: 300 }, { account: 'TBC Bank', currency: 'USD', instrument_type: 'cash', value_usd: 5800 },
      { account: 'RemotePass', currency: 'USD', instrument_type: 'cash', value_usd: 1000 }, { account: 'cash', currency: 'USD', instrument_type: 'cash', value_usd: 400 }, ...base.cashRows.slice(1)] };
  console.log('\n== the salary on RemotePass and TBC');
  pies = [];
  const c = await T.build(withSalary, [], true, 1, 0, null, null).then(() => T.build(withSalary, [], false, 2, 0, null, null));
  // (the pies drawn have the plan carried out, this sandbox's switches being on: the money as it is -- the measuring pass's)
  const at = l => c.before['3. Asset types'][l] || 0;
  // the fund: 300 + 7000 + 2700 of TBC's dollars; the day-to-day money 1300; left on TBC 1800, on RemotePass 1000
  check(near(at('cash 💵'), 408), `cash ${at('cash 💵').toFixed(2)} = 408, without the salary's 2800`);
  for (const p of pies) check(near(p.targetSum, p.whole), `${p.title}: targets ${p.targetSum.toFixed(2)} = total ${p.whole.toFixed(2)}`);
  // the next payday (the 27th, a weekend's moved to Monday) and the budget by the days to it
  const pay = d => vm.runInContext(`mpNextPayday('${d}')`, ctx);
  check(pay('2026-12-18') === '2027-01-27' && pay('2026-11-26') === '2026-12-28' && pay('2027-01-28') === '2027-03-01', `paydays: ${['2026-12-18', '2026-11-26', '2027-01-28'].map(pay).join(', ')}`);
  const since = (a, b) => vm.runInContext(`mpSpendingSince(${JSON.stringify(a)}, ${JSON.stringify(b)})`, ctx);
  check(since(['2026-12-18', '2026-11-26'], ['2026-12-23', '2026-11-27']) === '2026-12-23' && since(['2026-12-18', '2026-11-26'], ['2026-11-27']) === '2026-11-27'
    && since(['2026-09-28'], []) === '2026-09-28' && since([], []) === null && pay('2026-12-23') === '2027-01-27', 'the budget starts the day the salary is taken off RemotePass');
  // London to 30.12, Russia to 10.01, then home; the pounds' days over -- their pot gone
  const pots = (today, dailySpent = []) => vm.runInContext(`mpSpendingPots(${JSON.stringify({ since: '2026-12-23', until: '2027-01-27', today, perDay: 35, dailySpent, housingLeft: 400,
    trips: [{ ccy: 'GBP', start_day: '2026-12-17', end_day: '2026-12-30' }, { ccy: 'RUB', start_day: '2026-12-31', end_day: '2027-01-10' }] })})`, ctx)
    .map(p => `${p.ccy} ${p.days} ${Math.round(p.usd)}`).join(', ');
  check(pots('2026-12-23') === 'GBP 7 245, RUB 11 385, GEL 16 960', `pots by the trips: ${pots('2026-12-23')}`);
  check(pots('2027-01-02', [{ day: '2026-12-25', usd: 50 }, { day: '2027-01-01', usd: 85 }]) === 'RUB 11 300, GEL 16 960', `pots in Russia: ${pots('2027-01-02', [{ day: '2027-01-01', usd: 85 }])}`);
  // a pot in roubles is taken from the roubles, not from TBC
  vm.runInContext("mpSpending = { usd: 385, pots: [{ ccy: 'RUB', usd: 385 }] };", ctx);
  const took = vm.runInContext('mpWithCushion', ctx)([{ account: 'TBC Bank', currency: 'USD', instrument_type: 'cash', value_usd: 5000 }, { account: 'T-Bank', currency: 'RUB', instrument_type: 'cash', value_usd: 4.35 }, row('Ozon Bank', 'SAVINGS:Ozon Bank RUB', 2900, { ...ruS, instrument_type: 'liquid' })], { cushion: false });
  check(took.filter(r => r.instrument_type === 'spending').map(r => `${r.account} ${r.value_usd}`).join() === 'Ozon Bank 385', 'roubles for Russia come from Ozon');
  const plan = T.plan(c, 0, { liquid: true, ruLiquid: false, ruCash: false, sellYuan: false, sellStocks: false });
  const first = plan.parts.liquidSell.slice(0, 2).map(x => `${x.row.account} ${x.usd.toFixed(0)}`).join(', ');
  check(plan.parts.liquidFree > 2800 && /TBC Bank 1800/.test(first) && /RemotePass 1000/.test(first), `the plan spends the salary's dollars first: ${first}, of ${plan.parts.liquidFree.toFixed(0)}`);
  const sum = T.deltas(c, plan).reduce((a, r) => a + r.value_usd, 0);
  check(near(sum, 0, 1), `what's spent is what's bought: ${sum.toFixed(2)}`);
}

// The trip to Russia (24.12.2026): all of Ozon's roubles are day-to-day money on the Charts tab -- in none of the
// Russian charts nor their targets, nothing of it spent by the plan
{
  console.log('\n== the money for Russia in Ozon');
  const setPots = pots => vm.runInContext(`mpCushionLoading = null; mpSpendingLoad = async () => { mpSpending = { usd: 800, pots: ${JSON.stringify(pots)} }; };`, ctx);
  const withOzon = { ...base, data: [...base.data, row('Ozon Bank', 'SAVINGS:Ozon Bank RUB', 2900, { ...ruS, asset_class: 'savings_account', instrument_type: 'liquid' })],
    cashRows: base.cashRows.filter(r => r.instrument_type !== 'credit') };
  setPots([{ ccy: 'RUB', usd: 385 }, { ccy: 'GEL', usd: 415 }]);
  const c = await T.build(withOzon, [], false, 1, 0, null, null);
  const OFF = { liquid: false, ruLiquid: false, ruCash: false, sellYuan: false, sellStocks: false };
  pies = [];
  await T.build(withOzon, [], true, 2, 0, null, T.plan(c, 0, OFF));
  const pieOf = t => pies.find(p => p.title.startsWith(t));
  const slice = (t, l) => pieOf(t).items.find(i => i.label.startsWith(l));
  // the same portfolio with no Ozon at all: the Russian charts are the same to the cent
  const drawn = pies;
  pies = [];
  const without = { ...base, cashRows: withOzon.cashRows };
  await T.build(without, [], true, 4, 0, null, T.plan(await T.build(without, [], false, 3, 0, null, null), 0, OFF));
  const figures = p => p.items.map(i => `${i.label} ${i.usd.toFixed(2)} ${i.target.toFixed(3)}`).join('; ');
  for (const t of ['8.', '11.', '12.']) check(figures(pieOf(t)) === figures(drawn.find(p => p.title.startsWith(t))), `${pieOf(t).title}: as if Ozon weren't there`);
  pies = drawn;
  check(near(slice('12.', 'bonds 🏛️ 🇨🇳').target, INPUT.currentWCny * 100, 0.005), "chart 12: the yuan's target is w_CNY of its own total");
  for (const t of ['8.', '12.']) check(near(pieOf(t).targetSum, pieOf(t).whole), `${pieOf(t).title}: targets ${pieOf(t).targetSum.toFixed(2)} = ${pieOf(t).whole.toFixed(2)}`);
  check(near(slice('8.', 'stock').target / 100 * pieOf('8.').whole, 0.219 * pieOf('8.').whole), "the stocks' target is of what's to invest");
  for (const t of ['3.', '9.']) check(near(pieOf(t).targetSum, pieOf(t).whole), `${pieOf(t).title}: adds up`);
  const plan = T.plan(c, 0, { ...OFF, ruLiquid: true });
  check(near(plan.parts.ruLiquid, 2300), `the plan has $${plan.parts.ruLiquid.toFixed(0)} of the Russian liquid assets, Yandex's`);
  check(!plan.parts.brokerCash.some(e => e.account === 'Ozon Bank'), 'the plan leaves Ozon alone');
  check(!T.deltas(c, plan).some(r => r.account === 'Ozon Bank'), 'nothing moves out of Ozon');
  // the trip over: its pot gone, the savings are liquid assets again
  setPots([{ ccy: 'GEL', usd: 415 }]);
  const after = await T.build(withOzon, [], false, 3, 0, null, null);
  check(near(after.ruLiquidRaw, 5200) && near(after.before['8. Russian infrastructure']['liquid assets 💧 🇷🇺'], 5208), 'after the trip Ozon is liquid assets');
}

// ---- the income by month: the server's (month_totals, edge function month_totals) is the page's ----
{
  const shared = await import('../supabase/functions/_shared/income_days.js');
  const fnText = src => src.match(/function mpExpIncomeDays\(rows\) \{[\s\S]*?\n\}\n/)[0];
  check(fnText(readFileSync(new URL('../supabase/functions/_shared/income_days.js', import.meta.url), 'utf8')) === fnText(script),
    'income_days.js: mpExpIncomeDays is the page\'s, word for word');
  // a salary paid on the 5th and the 28th, a cash salary, a flat's rent with two in a month, interest a day
  const rows = [];
  const add = (day, account, category, usd) => rows.push({ day, account, category, usd, eur: usd / 1.1, rub: usd * 90 });
  for (const [m, d] of [['2025-01', '05'], ['2025-02', '28'], ['2025-04', '07'], ['2025-05', '30']]) add(`${m}-${d}`, 'BoC', 'Salary', 5000);
  for (const d of ['2025-01-08', '2025-01-25', '2025-02-08', '2025-02-27']) add(d, 'cash', 'Salary', 900);
  for (const d of ['2025-01-10', '2025-03-07', '2025-03-20', '2025-04-11']) add(d, 'Sber', 'Flat rent', 200);
  for (let k = 0; k < 70; k++) add(new Date(Date.UTC(2025, 0, 1 + k * 2)).toISOString().slice(0, 10), 'TBC', 'Interest', 1.37);
  add('2025-03-03', 'TBC', 'Interest', null);
  // the chart before: every day's share by its month, at the rate of the day it was paid
  const rate = { usd: () => 1, eur: () => 1.1, rub: () => 1 / 90 };
  const want = new Map();
  for (const ccy of ['usd', 'eur', 'rub']) {
    for (const r of T.incomeDays(rows.map(x => ({ day: x.day, account: x.account, category: x.category, usd: x.usd })))) {
      const k = `${ccy}|${r.day.slice(0, 7)}|${r.cat}`;
      want.set(k, (want.get(k) || 0) + r.usd / rate[ccy](r.paid));
    }
  }
  const got = new Map();
  for (const r of shared.incomeMonthTotals(rows)) {
    for (const ccy of ['usd', 'eur', 'rub']) {
      const k = `${ccy}|${r.month.slice(0, 7)}|${r.category}`;
      if (r[ccy] != null) got.set(k, (got.get(k) || 0) + r[ccy]);
    }
  }
  const keys = [...new Set([...want.keys(), ...got.keys()])];
  const off = keys.filter(k => !near(want.get(k) ?? NaN, got.get(k) ?? NaN, 0.005));
  check(!off.length && keys.length > 30, `income by month: ${keys.length} month sums the same to the cent${off.length ? `, off: ${off.join(', ')}` : ''}`);
}
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
