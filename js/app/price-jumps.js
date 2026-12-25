// ⚡ A stock or a coin that jumped in a day: sell what's over its target (the user, 24.12.2026).
// The rule: up MP_JUMP_PCT % or more in one day, within the last MP_JUMP_DAYS days, and its holding is now worth
// MP_JUMP_OVER of its target or more -> a banner with how much to sell, down to the target. Less over the target
// than that: nothing, the salary evens it out.
// The baskets' single stocks (whole lots only) and the coins with a target. The stocks' target is counted from the
// holdings at the prices before the jump: the month base steps from the holdings (valuation.js, baseStep), so at
// today's prices the target would rise along with the stock and nothing would ever be over it.
// Bitcoin: not in the red zone, where its strategy only buys.
const MP_JUMP_PCT = 10, MP_JUMP_DAYS = 4, MP_JUMP_OVER = 1.25, MP_JUMP_MIN_COIN_USD = 10;
let mpJumpStocks = null;   // { valueByTicker, priceUsdByTicker, lotByTicker }, from mpRenderPortfolioPies

// The largest one-day rise: { day, pct } or null. points: [[day, price]], a close a day
function mpJumpOf(points, today) {
  const from = new Date(Date.parse(today) - MP_JUMP_DAYS * 864e5).toISOString().slice(0, 10);
  const ps = points.filter(([, p]) => p > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  let best = null;
  for (let i = 1; i < ps.length; i++) {
    const pct = (ps[i][1] / ps[i - 1][1] - 1) * 100;
    if (ps[i][0] >= from && pct >= MP_JUMP_PCT && !(best && best.pct >= pct)) best = { day: ps[i][0], pct };
  }
  return best;
}
// One basket: held { ticker: USD now }, jumps { ticker: { day, pct } }, targetOf(held) -> { ticker: % }
function mpJumpStockSales(held, jumps, targetOf, priceUsd, lots) {
  const total = Object.values(held).reduce((a, v) => a + v, 0);
  const before = Object.fromEntries(Object.entries(held).map(([t, v]) => [t, jumps[t] ? v / (1 + jumps[t].pct / 100) : v]));
  const target = targetOf(before);
  return Object.keys(held).filter(t => jumps[t]).flatMap(t => {
    const goal = (target[t] || 0) / 100 * total, lotUsd = priceUsd[t] * (lots[t] || 1);
    if (!(goal > 0) || held[t] < goal * MP_JUMP_OVER) return [];
    const n = Math.floor((held[t] - goal) / lotUsd + 1e-9) * (lots[t] || 1);
    return n > 0 ? [{ name: t, ...jumps[t], usd: n * priceUsd[t], shares: n }] : [];
  });
}
function mpJumpCoinSales(coins, cryptoTargetUsd, zone, jumps) {
  return Object.entries(MP_CRYPTO_TARGETS).flatMap(([t, pct]) => {
    const goal = pct / 100 * cryptoTargetUsd, now = coins[t] || 0;
    if (!jumps[t] || !(goal > 0) || now < goal * MP_JUMP_OVER || now - goal < MP_JUMP_MIN_COIN_USD) return [];
    if (t === 'BTC' && zone === 'red') return [];
    return [{ name: t, ...jumps[t], usd: now - goal }];
  });
}

const mpJumpKey = x => `mp_jump_done:${x.name}:${x.day}`;
let mpJumpRun = 0;
async function mpRenderJumpReminders() {
  const box = document.getElementById('jump_reminders');
  if (!box) return;
  const run = ++mpJumpRun, st = mpJumpStocks;
  if (!mpIsSignedIn || !st) { box.innerHTML = ''; return; }
  const held = kind => Object.fromEntries((kind === 'ru' ? RU_STOCK_TICKERS : US_STOCK_TICKERS)
    .filter(t => st.valueByTicker[t] > 0 && st.priceUsdByTicker[t] > 0).map(t => [t, st.valueByTicker[t]]));
  const ru = held('ru'), us = held('us');
  const coins = Object.keys(MP_CRYPTO_TARGETS).filter(t => Object.keys(st.valueByTicker).some(x => mpChartCoin(x) === t && st.valueByTicker[x] > 0));
  const tickers = [...new Set([...Object.keys(ru), ...Object.keys(us), ...coins])];
  if (!tickers.length) { box.innerHTML = ''; return; }
  const today = new Date().toISOString().slice(0, 10);
  // the closes since a week before the window (holidays), and the price now
  const since = new Date(Date.now() - (MP_JUMP_DAYS + 7) * 864e5).toISOString().slice(0, 10);
  const [{ data: hist, error }, { data: now }] = await Promise.all([
    sb.from('price_history').select('ticker, day, price_usd').in('ticker', tickers).gte('day', since).order('day'),
    sb.from('market_prices').select('ticker, price_usd, as_of').in('ticker', tickers)]);
  if (run !== mpJumpRun) return;   // a later call draws
  if (error) return;
  const points = {};
  for (const r of hist || []) (points[r.ticker] ??= new Map()).set(r.day, Number(r.price_usd));
  for (const r of now || []) {
    const ps = points[r.ticker], day = String(r.as_of || '').slice(0, 10);
    if (ps && day && r.price_usd > 0 && day >= [...ps.keys()].pop()) ps.set(day, Number(r.price_usd));
  }
  const jumps = {};
  for (const t of tickers) { const j = points[t] && mpJumpOf([...points[t]], today); if (j) jumps[t] = j; }
  // the coins' target is chart 3's: the charts' figures, worked out only once a coin has jumped
  let c = null;
  if (coins.some(t => jumps[t])) {
    try {
      await mpLoadCryptoIndicators().catch(() => []);
      await baseLoad();
      const base = await mpLoadPortfolioBase();
      // (the Charts tab drawing at the same time cancels the run: once more then)
      for (let i = 0; i < 3 && !c; i++) c = await mpBuildCharts(base, [], false, mpChartsRun);
    } catch (e) { console.error(e); } // the stocks' banners still show
    if (run !== mpJumpRun) return;
  }
  const sales = [
    ...['us', 'ru'].flatMap(k => mpJumpStockSales(k === 'ru' ? ru : us, jumps, h => baseTargetPct(k, h), st.priceUsdByTicker, st.lotByTicker)),
    ...(c ? mpJumpCoinSales(c.coins, c.cryptoTarget, c.cryptoZone, jumps) : []),
  ].filter(x => { try { return !localStorage.getItem(mpJumpKey(x)); } catch { return true; } });
  box.innerHTML = sales.map(x => `<div class="card-reminder">
    <span>⚡ <b>${mpEscapeHtml(x.name)}</b> +${Math.round(x.pct)}% за день (${x.day.slice(8)}.${x.day.slice(5, 7)}): продать до цели <b>~${Math.round(x.usd)} $</b>${x.shares ? ` (${x.shares} шт.)` : ''}</span>
    <button type="button" data-jump-done="${mpEscapeHtml(mpJumpKey(x))}">готово</button></div>`).join('');
}
document.addEventListener('click', e => {
  const b = e.target.closest?.('[data-jump-done]');
  if (!b) return;
  mpSave(b.dataset.jumpDone, '1');
  b.closest('.card-reminder').remove();
});
