// The ⚡ banner: a stock or a coin that jumped in a day and is over its target (price-jumps.js).
// Run: node tests/price_jumps.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = f => readFileSync(new URL(`../js/app/${f}`, import.meta.url), 'utf8');
const src = read('price-jumps.js'), val = read('valuation.js');
const pick = n => val.match(new RegExp(`^function ${n}\\([^]*?\\n}\\n`, 'm'))[0];
const line = n => val.match(new RegExp(`^const ${n} = .*$`, 'm'))[0];
const TARGETS = { BTC: 76, ETH: 18, SOL: 3, GRAM: 2, TAO: 1 };
const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

const pure = new Function('document', 'MP_CRYPTO_TARGETS', src + ';return { mpJumpOf, mpJumpStockSales, mpJumpCoinSales }')({ addEventListener() {} }, TARGETS);
const { step, target } = new Function([line('BASE_STEP_PP'), line('zSig'), line('zRedMul'), line('zUnadjust'), pick('baseStep'), pick('usTargetFromBase'),
  'return { step: baseStep, target: usTargetFromBase };'].join('\n'))();

let failed = 0;
const check = async (name, f) => {
  try { await f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); }
};
const jump = pct => ({ day: day(0), pct });

await check('a jump: 10% or more in one day, within the last 4 days', () => {
  const of = pts => pure.mpJumpOf(pts, day(0));
  assert.equal(of([[day(1), 100], [day(0), 109]]), null);
  assert.ok(Math.abs(of([[day(1), 100], [day(0), 127]]).pct - 27) < 1e-9);
  assert.equal(of([[day(3), 100], [day(2), 120], [day(1), 118]]).day, day(2));
  assert.equal(of([[day(6), 100], [day(5), 130], [day(1), 130]]), null);
  assert.equal(of([[day(3), 100], [day(2), 106], [day(1), 112], [day(0), 119]]), null); // slowly: not a jump
  assert.equal(of([[day(4), 100], [day(0), 115]]).day, day(0)); // over a weekend
});
await check('+20% from the target: nothing; +30%: down to the target, whole shares', () => {
  const at = pct => pure.mpJumpStockSales({ A: 50 * (1 + pct / 100), B: 950 }, { A: jump(pct) }, () => ({ A: 5, B: 95 }), { A: 2 }, {});
  assert.deepEqual(at(20), []);
  assert.equal(at(30)[0].shares, 7); // 65 $ less 5% of 1 015 $ is 14.25 $
  assert.equal(at(30)[0].usd, 14);
});
await check('no whole share or lot over the target: nothing', () => {
  const at = (price, lot) => pure.mpJumpStockSales({ A: 65, B: 950 }, { A: jump(30) }, () => ({ A: 5, B: 95 }), { A: price }, { A: lot });
  assert.deepEqual(at(65, 1), []);
  assert.deepEqual(at(1, 100), []);
  assert.equal(at(1, 10)[0].shares, 10);
});
await check('the target is counted before the jump: with the month base it would rise along', () => {
  const goal = [['A', 5], ['B', 95]], held = { A: 65, B: 950 };
  const targetOf = h => Object.fromEntries(target(step(goal, h, {}), []).weights.map(r => [r.ticker, r.target]));
  assert.ok(65 < targetOf(held).A / 100 * 1015 * 1.25);
  assert.equal(pure.mpJumpStockSales(held, { A: jump(30) }, targetOf, { A: 1 }, {})[0].shares, 14);
});
await check('coins: over the target by a quarter; bitcoin not in the red zone', () => {
  const f = (coins, zone, jumps) => pure.mpJumpCoinSales(coins, 1000, zone, jumps).map(x => [x.name, Math.round(x.usd)]);
  assert.deepEqual(f({ ETH: 240 }, 'red', { ETH: jump(30) }), [['ETH', 60]]);
  assert.deepEqual(f({ ETH: 240 }, 'red', {}), []);
  assert.deepEqual(f({ ETH: 220 }, 'red', { ETH: jump(30) }), []);
  assert.deepEqual(f({ TAO: 15 }, 'red', { TAO: jump(50) }), []); // 5 $
  assert.deepEqual(f({ BTC: 1000 }, 'red', { BTC: jump(20) }), []);
  assert.deepEqual(f({ BTC: 1000 }, 'neutral', { BTC: jump(20) }), [['BTC', 240]]);
});

// the banner itself, the database and the charts faked
async function banner({ done = [], ethNow = 130 } = {}) {
  const box = { innerHTML: '' };
  const T = {
    price_history: [['AAA', 1, 10], ['AAA', 0, 10], ['ETH', 1, 100], ['ETH', 0, 100]].map(([ticker, n, price_usd]) => ({ ticker, day: day(n), price_usd })),
    market_prices: [{ ticker: 'AAA', price_usd: 13, as_of: day(0) }, { ticker: 'ETH', price_usd: ethNow, as_of: day(0) }],
  };
  const sb = { from: t => {
    const q = { select: () => q, in: () => q, gte: () => q, order: () => q, then: (a, b) => Promise.resolve({ data: T[t], error: null }).then(a, b) };
    return q;
  } };
  const g = {
    document: { addEventListener() {}, getElementById: () => box }, sb, MP_CRYPTO_TARGETS: TARGETS, mpIsSignedIn: true,
    RU_STOCK_TICKERS: [], US_STOCK_TICKERS: ['AAA', 'BBB'], mpChartCoin: t => t, mpEscapeHtml: x => String(x), mpSave() {},
    localStorage: { getItem: k => (done.includes(k) ? '1' : null) }, baseTargetPct: () => ({ AAA: 5, BBB: 95 }),
    mpLoadCryptoIndicators: async () => [], baseLoad: async () => {}, mpLoadPortfolioBase: async () => ({}), mpChartsRun: 1,
    mpBuildCharts: async () => ({ coins: { ETH: 240 }, cryptoTarget: 1000, cryptoZone: 'red' }),
  };
  const render = new Function(...Object.keys(g), src + `;mpJumpStocks = { valueByTicker: { AAA: 65, BBB: 950, ETH: 240 }, priceUsdByTicker: { AAA: 13, BBB: 10 }, lotByTicker: {} };
    return mpRenderJumpReminders;`)(...Object.values(g));
  await render();
  return box.innerHTML.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}
const dm = `${day(0).slice(8)}.${day(0).slice(5, 7)}`;
await check('the banner: the price now against the last close, the stock and the coin', async () => {
  assert.equal(await banner(), `⚡ AAA +30% за день (${dm}): продать до цели ~13 $ (1 шт.) готово ⚡ ETH +30% за день (${dm}): продать до цели ~60 $ готово`);
});
await check('"готово" takes it off; no jump, no banner', async () => {
  assert.equal(await banner({ done: [`mp_jump_done:AAA:${day(0)}`], ethNow: 101 }), '');
});

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
