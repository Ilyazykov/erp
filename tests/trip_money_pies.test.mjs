// The RU ERP and USD/RUB tabs' "your portfolio" pies (portfolio-pies.js) leave out Ozon's roubles, kept for the days in
// Russia, as chart 8 does; the credit cards still come off the liquid assets, Ozon's among them, first.
// Run: node tests/trip_money_pies.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = f => readFileSync(new URL(`../js/app/${f}`, import.meta.url), 'utf8');
const fn = read('portfolio-pies.js').match(/^async function mpRenderPortfolioPies\([^]*?\n}\n/m)[0];
const tables = read('portfolio-tables.js');
const trip = tables.match(/^const MP_TRIP_ACCOUNT = .*$/m)[0] + '\n' + tables.match(/^const mpIsTripMoney = [^;]*;/m)[0];

const row = (account, ticker, instrument_type, value_usd, underlying_currency = 'RUB') =>
  ({ account, ticker, instrument_type, value_usd, underlying_currency, currency: 'RUB', infra_region: 'ru', price_usd: 1 });
const holdings = [row('Sber', 'SBER', 'stock', 200), row('Sber', 'OFZ', 'bond', 700), row('Sber', 'TLCB', 'bond', 60, 'CNY'),
  row('Ozon Bank', 'SAVINGS:Ozon Bank RUB', 'liquid', 900), row('Sber', 'SBMM', 'liquid', 100)];
async function pies(pots) {
  const drawn = {};
  const query = data => { const q = { select: () => q, in: () => q, then: ok => ok({ data }) }; return q; };
  const ctx = {
    console, document: { getElementById: () => null },
    sb: { from: t => query(t === 'market_prices' ? [] : holdings) },
    DATA: { ruAllocTargetRaw: { target: { Stocks: 20, Bonds: 80 } }, currentWCny: 0.2 },
    US_STOCK_TICKERS: [], RU_STOCK_TICKERS: ['SBER'], US_SECTORS: {}, RU_SECTORS: {}, MP_US_SECTOR_OF: {}, MP_EXPENSIVE_RU_USD: 0,
    MP_RU_ACCOUNTS: new Set(['Sber', 'Ozon Bank']), mpSpending: { pots }, mpJumpStocks: null,
    baseLoad: async () => {}, baseHeld: () => {}, mpRenderJumpReminders: async () => {}, mpCushionEnsure: async () => {}, mpOnce: (k, q) => q(),
    mpFetchFxByCurrency: async () => ({}), mpFetchCashRows: async () => [{ instrument_type: 'credit', account: 'Sber', value_usd: -600 }],
    mpDrawSectorDonut: () => {}, wCnyTarget: (w, now, total) => w * total,
    mpDrawTargetDonut: (id, note, items, total) => { drawn[id] = { items, total }; },
  };
  vm.createContext(ctx);
  await vm.runInContext(`${trip}\n${fn}\nmpRenderPortfolioPies();`, ctx);
  return drawn;
}
const near = (a, b, what) => { assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a}, not ${b}`); console.log('ok  ', what); };
// the cards' 600 leave 40% of the 1 000 liquid: SBMM 40, Ozon 360
const on = await pies([{ ccy: 'RUB' }]);
near(on.plot_mp_pie_stocksbonds.total, 200 + 760 + 40, "stocks and bonds: Ozon's money left out");
near(on.plot_mp_pie_deposits.total, 760 + 40, "roubles and yuan: Ozon's money left out");
const off = await pies([]);
near(off.plot_mp_pie_stocksbonds.total, 200 + 760 + 400, 'no days in Russia ahead: counted');
console.log('ALL PASSED');
