// The price chart window of an asset (mpOpenPriceDialog), opened by a click on
// a ticker or a chart's sector anywhere on the page.

// An asset's price through time (price_history, in dollars; in the paper's own
// currency at each day's rate), a year by default, with the deals in it marked.
// Asian exchanges name their shares by numbers (Taiwan's 2330 is TSMC, Tokyo's 8306 MUFG, Seoul's
// 005930 Samsung, Hong Kong's 700 Tencent): the name people know them by instead. The rest of the
// numbered ones: their company's name without the "Co Ltd" (mpShortName).
const MP_SHORT_NAMES = {
  // Taiwan
  2330: 'TSMC', 2454: 'MediaTek', 2308: 'Delta Electronics', 2317: 'Foxconn', 3711: 'ASE Technology', 2303: 'UMC',
  2383: 'Elite Material', 1303: 'Nan Ya Plastics', 3037: 'Unimicron', 2891: 'CTBC Financial', 2882: 'Cathay Financial',
  2881: 'Fubon Financial', 2412: 'Chunghwa Telecom', 2382: 'Quanta Computer', 3231: 'Wistron', 2345: 'Accton', 3017: 'Asia Vital',
  2327: 'Yageo', 2357: 'Asus', 3008: 'Largan', 6669: 'Wiwynn', 2301: 'Lite-On', 2886: 'Mega Financial', 2884: 'E.Sun Financial',
  2885: 'Yuanta Financial', 2887: 'Taishin Financial', 2892: 'First Financial', 2880: 'Hua Nan Financial', 2002: 'China Steel',
  // Japan
  8306: 'MUFG', 7203: 'Toyota', 8035: 'Tokyo Electron', 8316: 'SMFG', 6098: 'Recruit', 6857: 'Advantest', 6758: 'Sony',
  6501: 'Hitachi', 8411: 'Mizuho', 9984: 'SoftBank Group', 8058: 'Mitsubishi Corp', 6861: 'Keyence', 8766: 'Tokio Marine',
  8001: 'Itochu', 7011: 'Mitsubishi Heavy', 9983: 'Fast Retailing', 8031: 'Mitsui & Co', 6981: 'Murata', 6503: 'Mitsubishi Electric',
  4063: 'Shin-Etsu', 6752: 'Panasonic', 7974: 'Nintendo', 4502: 'Takeda', 5803: 'Fujikura', 7741: 'Hoya', 9433: 'KDDI',
  2914: 'Japan Tobacco', 8591: 'ORIX', 8002: 'Marubeni', 9434: 'SoftBank Corp', 6367: 'Daikin', 7267: 'Honda', 8053: 'Sumitomo Corp',
  6701: 'NEC', 6301: 'Komatsu', 6702: 'Fujitsu', 6954: 'Fanuc', 4568: 'Daiichi Sankyo', 9432: 'NTT', 4519: 'Chugai', 4503: 'Astellas',
  3382: 'Seven & i', 8802: 'Mitsubishi Estate', 4901: 'Fujifilm', 7269: 'Suzuki', 8801: 'Mitsui Fudosan', 9020: 'JR East', 7751: 'Canon',
  6273: 'SMC', 6902: 'Denso', 4661: 'Oriental Land', '285A': 'Kioxia', 8725: 'MS&AD', 8630: 'Sompo', 6762: 'TDK', 6723: 'Renesas',
  6971: 'Kyocera', 5108: 'Bridgestone', 8015: 'Toyota Tsusho', 7182: 'Japan Post Bank', 8308: 'Resona', 8309: 'Sumitomo Mitsui Trust',
  // Korea
  '005930': 'Samsung Electronics', '000660': 'SK Hynix', '005935': 'Samsung Electronics (pref)', 402340: 'SK Square',
  '005380': 'Hyundai Motor', 105560: 'KB Financial', '055550': 'Shinhan Financial', '012450': 'Hanwha Aerospace', '000270': 'Kia',
  '035420': 'Naver', '068270': 'Celltrion', '006400': 'Samsung SDI', '005490': 'POSCO', '066570': 'LG Electronics',
  '028260': 'Samsung C&T', '009150': 'Samsung Electro-Mechanics', '034020': 'Doosan Enerbility', '086790': 'Hana Financial',
  '012330': 'Hyundai Mobis', '032830': 'Samsung Life',
  // Hong Kong, China
  700: 'Tencent', 9988: 'Alibaba', 939: 'China Construction Bank', 1398: 'ICBC', 1810: 'Xiaomi', 3690: 'Meituan', 3988: 'Bank of China',
  2318: 'Ping An', 9999: 'NetEase', 1211: 'BYD', 992: 'Lenovo', 9618: 'JD.com', 9961: 'Trip.com', 2899: 'Zijin Mining',
  2628: 'China Life', 9888: 'Baidu', 857: 'PetroChina', 1288: 'Agricultural Bank of China', 3968: 'China Merchants Bank',
  1299: 'AIA', 388: 'HKEX', 1: 'CK Hutchison', 16: 'Sun Hung Kai', 883: 'CNOOC', 941: 'China Mobile', 2269: 'WuXi Biologics',
  386: 'Sinopec', 1088: 'China Shenhua', 2388: 'BOC Hong Kong', 669: 'Techtronic', 2: 'CLP', 823: 'Link REIT', 1113: 'CK Asset',
};
// A ticker as people know it: the short name of a numbered share (its company's name, trimmed, when
// not in MP_SHORT_NAMES); any other ticker as it is
// a code that tells nothing: a number (2330) or an ISIN (FR0014013RC7)
const mpCodeLike = t => /^\d+[A-Z]?$/.test(String(t)) || /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(String(t));
function mpShortName(ticker, name) {
  const t = String(ticker ?? '');
  if (MP_SHORT_NAMES[t]) return MP_SHORT_NAMES[t];
  if (!mpCodeLike(t) || !name) return t;
  // France's registered loyalty shares ("L'OREAL SA - PF - 2028", "SODEXO EUR4 (PRIM FIDELITE)(REGD)"):
  // just the company (they merge with its ordinary shares like Alphabet's classes); capitals in ordinary case
  let n = String(name);
  n = n.replace(/\s-\sPF\s-\s\d{4}\s*$/, '').replace(/\s+EUR[\d.]+.*$/i, '').replace(/\s*\(.*$/, '');
  if (n === n.toUpperCase()) n = n.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, c => c.toUpperCase());
  n = n.replace(/\s+(SA|SE|NV|AG|PLC)$/i, '');
  const trimmed = String(n).replace(/[,.]/g, ' ').replace(/\b(Co|Ltd|Inc|Corp|Corporation|Holdings?|Group|PLC|Limited|Company|Kabushiki Kaisha|KK)\b/gi, '')
    .replace(/\s+/g, ' ').trim();
  return trimmed.length > 26 ? trimmed.slice(0, 26).replace(/\s\S*$/, '') : trimmed || t;
}
const MP_PRICE_PERIODS = [['1m', 1], ['3m', 3], ['6m', 6], ['YTD', 'ytd'], ['1y', 12], ['2y', 24], ['3y', 36], ['4y', 48], ['5y', 60], ['all', null]];
// opts.also: other tickers of the same thing whose deals are marked too (the
// portfolio map's merged gold: XAU's price, the deals of XAU and XAUT)
// a chart's sector or bar whose point carries a ticker (customdata): its price chart
// A chart's deal marks: one a day per account, paper and currency. An order filled in parts is several
// trades on one spot, and the hover showed only the top one. Marks only: the average counts each trade.
const MP_NKD_PER_DEAL = ['sber_broker_html', 'tbank_broker_xlsx'];   // the others' accrued is a bond's
function mpMergeDayDeals(deals) {
  const byKey = new Map();
  for (const d of deals) {
    // the account without what a deal's price came from ("Crypto.com (244.72 EUR)"): two buys of a day on one
    // exchange are one mark (06.06.2026's two on Crypto.com stood one over the other)
    const place = String(d.account || '').replace(/\s*\([^()]*\)$/, '');
    const key = [d.trade_date, d.side, place, d.ticker, d.currency].join('|');
    const m = byKey.get(key);
    const q = Number(d.quantity), p = Number(d.price);
    if (!m) { byKey.set(key, { ...d, quantity: q, n: 1, cost: p > 0 ? q * p : null }); continue; }
    m.account = place;
    const was = m.quantity, nkd = Number(d.nkd) || 0, mNkd = Number(m.nkd) || 0;
    m.nkd = MP_NKD_PER_DEAL.includes(d.external_source) ? mNkd + nkd : (mNkd * was + nkd * q) / (was + q);
    m.fee_tax = (Number(m.fee_tax) || 0) + (Number(d.fee_tax) || 0);
    m.quantity += q;
    m.n += 1;
    m.cost = m.cost != null && p > 0 ? m.cost + q * p : null;
    if (m.money != null) m.money += Number(d.money) || 0;
  }
  return [...byKey.values()].map(({ cost, ...m }) => ({ ...m, price: cost != null && m.quantity > 0 ? cost / m.quantity : null }));
}

// What a bond's deal came to a unit, in the deal's currency: the price, the accrued coupon and the fee (paid on a buy,
// taken off a sale) -- as the
// chart's line, which has the accrued in it. T-Bank's and Sber's reports give the price in % of the face and the
// accrued for the whole deal, Alfa's the price in money and the accrued a bond. atNative: the chart's price that day
// in the deal's currency, to tell % from money and to see the face (1000, or what's left after amortisations).
// null: not a bond.
// A staked coin whose reward comes as its balance growing (Lido's stETH rebases daily, no transfer of
// it -- the staked ETH showed no payouts, 28.11.2026): per wallet, the reward is the balance now less
// what came in and went out; spread over the days by what was held each day (the transfers' running
// sum), a month's together as one payout, in the coin it stands for
const MP_REBASING = { STETH: 'ETH' };
async function mpRebaseRewards(tickers) {
  const out = [];
  const today = new Date().toISOString().slice(0, 10);
  for (const sym of Object.keys(MP_REBASING).filter(s => tickers.includes(MP_REBASING[s]))) {
    const [{ data: bal }, moves] = await Promise.all([
      sb.from('wallet_balances').select('wallet_id, account, quantity').ilike('symbol', sym),
      mpFetchAll(() => sb.from('wallet_transactions').select('wallet_id, tx_time, amount').ilike('symbol', sym).order('tx_time')),
    ]);
    for (const b of bal || []) {
      const mv = moves.filter(m => m.wallet_id === b.wallet_id);
      const reward = Number(b.quantity) - mv.reduce((s, m) => s + Number(m.amount), 0);
      if (!mv.length || !(reward > 0)) continue;
      const days = new Map();
      let held = 0, i = 0;
      for (let t = Date.parse(String(mv[0].tx_time).slice(0, 10)); ; t += 864e5) {
        const day = new Date(t).toISOString().slice(0, 10);
        if (day > today) break;
        while (i < mv.length && String(mv[i].tx_time).slice(0, 10) <= day) held += Number(mv[i++].amount);
        if (held > 0) days.set(day, held);
      }
      const total = [...days.values()].reduce((a, h) => a + h, 0);
      const byMonth = new Map();
      for (const [day, h] of days) {
        const e = byMonth.get(day.slice(0, 7)) || { day, amount: 0 };
        e.day = day; e.amount += reward * h / total;
        byMonth.set(day.slice(0, 7), e);
      }
      for (const e of byMonth.values()) out.push({ day: e.day, amount: e.amount, ccy: MP_REBASING[sym], account: `${b.account} (Lido ${sym}, estimated)`, what: 'interest', kind: 'units' });
    }
  }
  return out;
}
function mpBondUnitMoney(d, atNative) {
  const q = Number(d.quantity), price = Number(d.price);
  if (!/^(SU|RU)[0-9A-Z]{10}$/.test(String(d.ticker)) || !(q > 0) || !(price > 0)) return null;
  const nkd = (Number(d.nkd) || 0) / (MP_NKD_PER_DEAL.includes(d.external_source) ? q : 1);
  const dc = String(d.currency || '').toUpperCase();
  const fee = (String(d.fee_currency || dc).toUpperCase() === dc ? (Number(d.fee_tax) || 0) / q : 0) * (d.side === 'sell' ? -1 : 1);
  const inPercent = atNative > 0 ? price / atNative < 0.5 : price < 300;
  if (!inPercent) return price + nkd + fee;
  let face = 1000;
  if (atNative > 0) {
    const seen = (atNative - nkd) / price * 100;
    // (a day's price can be too high -- a yuan bond's accrued in roubles on MOEX's rouble board -- never the face:
    // from just under a round face to half over it, it's that face; well under one, what's left of it)
    face = [100, 1000, 10000].find(f => seen >= f * 0.97 && seen <= f * 1.5) ?? seen;
  }
  return price / 100 * face + nkd + fee;
}

// The deal a window was opened for (a row of an account's feed: {day, side, account}): one's own, of that side and
// account, on that day or the nearest within 5 (a bank books the money a few days off the trade). null: none.
function mpFocusDeal(deals, focus) {
  if (!focus) return null;
  const off = d => Math.abs(Date.parse(`${d.trade_date}T00:00:00Z`) - Date.parse(`${focus.day}T00:00:00Z`)) / 864e5;
  const near = deals.filter(d => !d.via && d.side === focus.side && String(d.account).startsWith(focus.account) && off(d) <= 5
    && (!focus.ticker || d.ticker === focus.ticker));
  return near.length ? near.reduce((a, b) => (off(b) < off(a) ? b : a)) : null;
}
// The exchange a currency's window was opened for: {day, ccy, amount}, one of its two sides, within a day.
function mpFocusExchange(list, focus) {
  if (!focus) return null;
  const off = d => Math.abs(Date.parse(`${d.day}T00:00:00Z`) - Date.parse(`${focus.day}T00:00:00Z`)) / 864e5;
  const same = (c, a) => c === focus.ccy && Math.abs(a - focus.amount) < 0.011;
  const near = list.filter(d => off(d) <= 1 && (same(d.soldCcy, d.soldAmount) || same(d.boughtCcy, d.boughtAmount)));
  return near.length ? near.reduce((a, b) => (off(b) < off(a) ? b : a)) : null;
}
// The payout a window was opened for: {day, amount, ccy, account}.
function mpFocusPayout(list, focus) {
  if (!focus) return null;
  return list.find(p => p.day === focus.day && p.ccy === focus.ccy && Math.abs(p.amount - focus.amount) < 0.005
    && String(p.account).startsWith(focus.account)) ?? null;
}
// The period to open on so that a day is in it: `period` if it is, else the shortest longer one.
function mpPeriodWith(day, period, first, last) {
  if (mpPeriodStart(period, first, last) <= day) return period;
  const longer = MP_PRICE_PERIODS.slice(MP_PRICE_PERIODS.findIndex(([l]) => l === period) + 1);
  return longer.find(([l]) => mpPeriodStart(l, first, last) <= day)?.[0] ?? 'all';
}

function mpChartOnClick(id) {
  const el = typeof id === 'string' ? document.getElementById(id) : id;
  if (!el?.on) return;
  el.removeAllListeners?.('plotly_click');   // newPlot again (a re-render): one handler, not two
  el.on('plotly_click', ev => {
    const t = ev.points?.find(p => typeof p.customdata === 'string' && p.customdata)?.customdata;
    if (t) mpOpenPriceDialog(t, t);
  });
}
// a ticker in any table marked data-chart (the target weights, the money to allocate): its price chart
document.addEventListener('click', ev => {
  const td = ev.target.closest?.('[data-chart]');
  if (td && td.dataset.chart) mpOpenPriceDialog(td.dataset.chart, td.dataset.chartTitle || td.dataset.chart);
});
// When a bank's own exchange is fair, by the times of the user's exchanges (23.11.2026): shown under a
// currency's chart. Ziraat: its receipts' times -- 10:52 and 16:34 on weekdays ~1% off the market,
// 19:29, 21:42, 02:58 and a Sunday's 17:16 ~3%. T-Bank: its 67 exchanges -- ~1% on a weekday 10:00-18:59
// (Moscow), ~5.5-7.5% from 19:00 to midnight, ~2.5-3.5% at night, ~6% on a weekend. TBC: its 4 exchanges
// (weekdays, no times) -- dollars ~0.4%, euros ~0.9-1.15%; over 2 500 GEL its app offers to ask for a better
// rate (Entrepreneur Georgia); nothing found on its weekends.
const MP_FX_RULES = {
  TRY: 'Ziraat: weekdays 11:00–17:30 Tbilisi ~1%, evenings and weekends ~3%.',
  GEL: 'TBC: dollars ~0.4%, euros ~1%; over 2 500 GEL ask for a better rate.',
  RUB: 'T-Bank: weekdays 10:00–19:00 Moscow ~1%, evenings and weekends ~6%.',
};
// Gold funds, their deals marked on gold's chart as buys through a fund (the weight: their share of gold)
// -- T-Capital's TGLD, bought on T-Bank's brokerage account (May-June 2026); securities / fund_holdings
// don't list it, so it's named here
const MP_GOLD_FUNDS = [{ fund: 'TGLD', weight: 1 }];
// An index fund's chart marks the buys of a broader fund too (23.11.2026): part of FTSE All-World is the S&P 500
// (60.3% by weight) and STOXX Europe 600 (14.2%). The weight: what the broad fund holds of this fund's papers.
const MP_INDEX_FUNDS = new Set(['CSPX', 'VUAA', 'SXR8', 'VOO', 'SPY', 'IVV', 'TSPX', 'XSX6']);
const MP_BROAD_FUNDS = ['VWRA', 'VWCE'];   // one fund, two listings: one list of holdings
// The window a chart opens in (a paper's, a currency's, a bank's): title, period buttons, the controls given,
// a headline, the plot, a note. Ids are `${prefix}_head`, `_chart`, `_note`. Opened before anything is drawn
// (Plotly measures a closed dialog as empty); removed however it's closed.
function mpChartDialog(prefix, titleHtml, controlsHtml = '') {
  const dlg = document.createElement('dialog');
  dlg.className = 'mp-chart-dialog';
  dlg.style.cssText = 'background:#161b22;color:#e6edf3;border:1px solid #30363d;border-radius:8px;padding:16px 18px;min-width:320px;width:min(94vw,1400px)';
  dlg.innerHTML = `<div style="display:flex;flex-direction:column;gap:10px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><b>${titleHtml}</b><button type="button" data-act="close">✕</button></div>
    <div class="form-row" style="gap:6px;align-items:center">${MP_PRICE_PERIODS.map(([l]) => `<button class="btn${l === '1y' ? ' primary' : ''}" type="button" data-p="${l}">${l}</button>`).join('')}
      ${controlsHtml}</div>
    <div id="${prefix}_head" style="display:flex;align-items:baseline;gap:12px;flex-wrap:wrap"></div>
    <div id="${prefix}_chart" style="height:min(60vh,600px)"></div>
    <p class="note" style="margin:0" id="${prefix}_note">Loading…</p>
  </div>`;
  document.body.appendChild(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
  dlg.querySelector('[data-act=close]').onclick = () => dlg.close();
  // a click on the shade closes it (pressed there too: a drag out of the chart doesn't)
  const onShade = e => {
    const box = dlg.getBoundingClientRect();
    return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
  };
  let pressedOnShade = false;
  dlg.addEventListener('mousedown', e => { pressedOnShade = onShade(e); });
  dlg.addEventListener('click', e => { if (pressedOnShade && onShade(e)) dlg.close(); pressedOnShade = false; });
  return { dlg, head: dlg.querySelector(`#${prefix}_head`), plot: dlg.querySelector(`#${prefix}_chart`), note: dlg.querySelector(`#${prefix}_note`) };
}
// The period buttons of such a window: the one pressed lit, onPick(its label).
function mpBindPeriods(dlg, onPick) {
  dlg.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
    dlg.querySelectorAll('[data-p]').forEach(x => x.classList.toggle('primary', x === b));
    onPick(b.dataset.p);
  });
}
// The first day of a period counted back from `last`; "all": `first`.
function mpPeriodStart(period, first, last) {
  const spec = MP_PRICE_PERIODS.find(([l]) => l === period)?.[1];
  if (spec == null) return first;
  if (spec === 'ytd') return `${last.slice(0, 4) - 1}-12-31`;
  const d = new Date(`${last}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - spec); return d.toISOString().slice(0, 10);
}

// One company under another code before: TCS Group's GDR (US87238U2033, in dollars 2020-2022; MOEX's TCSG, its
// prices) is T-Technologies' T now -- its deals and prices before T's on T's chart (29.11.2026)
const MP_SAME_PAPER = { T: ['US87238U2033'] };
// A company's name as the quality rating has it (data/quality_rating.json, the Stock quality tab's)
let mpRatingNames = null;
async function mpRatingName(ticker) {
  if (!mpRatingNames) {
    mpRatingNames = (async () => {
      const d = (typeof qualityData !== 'undefined' && qualityData) || await (await fetch('data/quality_rating.json', { cache: 'no-cache' })).json();
      const m = new Map();
      for (const k of ['ru', 'us', 'eu', 'asia']) for (const r of d[k] || []) if (r.ticker && r.name) m.set(r.ticker, r.name);
      return m;
    })().catch(() => new Map());
  }
  return (await mpRatingNames).get(ticker) || null;
}

// The sandbox of a paper's chart: deals tried on it to see where the average goes. By asset, on this page only --
// never saved, gone with a reload. {id, trial, trade_date, side, sum, price, currency}: money and price in `currency`
const mpTrials = new Map();
let mpTrialId = 0;
const mpTrialQty = d => (d.sum > 0 && d.price > 0 ? d.sum / d.price : 0);
async function mpOpenPriceDialog(asset, title, opts = {}) {
  if (asset === 'XAU' && !opts.via?.length) opts = { ...opts, via: MP_GOLD_FUNDS };
  for (const [main, olds] of Object.entries(MP_SAME_PAPER)) if (olds.includes(asset)) { asset = main; title = main; }
  // a savings account's or deposit's ticker as the deals have it: investment_by_asset's rows are in capitals
  // ("SAVINGS:YANDEX BANK RUB" found no deals of "SAVINGS:Yandex Bank RUB", and with none the chart took it
  // for dollars, 10.12.2026)
  if (/^(DEPOSIT|SAVINGS|ВКЛАД):/i.test(String(asset))) {
    const { data } = await sb.from('trades').select('ticker').ilike('ticker', String(asset).replace(/[\\%_]/g, '\\$&')).limit(1);
    const own = data?.[0]?.ticker;
    if (own && own !== asset) { if (title === asset) title = own; asset = own; }
  }
  const dealTickers = [...new Set([asset, ...(opts.also || []), ...(MP_SAME_PAPER[asset] || [])])];
  const numbered = mpCodeLike(asset);   // a number or an ISIN: its name instead
  if (numbered && MP_SHORT_NAMES[asset]) title = MP_SHORT_NAMES[asset];
  const { dlg, note } = mpChartDialog('mp_price',
    `<span id="mp_price_title">${mpEscapeHtml(title)}</span> <span id="mp_price_meta" style="color:#8b949e;font-weight:normal">${title !== asset && !numbered && !opts.currency ? `· ${mpEscapeHtml(dealTickers.join(' + '))}` : ''}</span> <span id="mp_price_mat" style="color:#8b949e;font-weight:normal"></span>`,
    `<label style="margin-left:12px" id="mp_price_ccy_box"><input type="checkbox" id="mp_price_usd"> in USD</label>
      <label style="margin-left:12px;display:none" id="mp_price_via_box"><input type="checkbox" id="mp_price_via" checked> buys through funds</label>
      <label style="margin-left:12px;display:none" id="mp_price_pay_box" title="Marked on the chart and taken off the average: interest in coins or units adds them at no cost, a dividend or coupon takes its money off the price paid"><input type="checkbox" id="mp_price_pay" checked> payouts</label>
      <label style="margin-left:12px;display:none" id="mp_price_inv_box"><input type="checkbox" id="mp_price_inv"> <span></span></label>
      <label style="margin-left:12px;display:none" id="mp_price_rate_box"><input type="checkbox" id="mp_price_rate" checked> <span></span></label>
      <label style="margin-left:12px;display:none" id="mp_price_avg_box"><input type="checkbox" id="mp_price_avg_all"> avg over all time</label>
      <label style="margin-left:12px;display:none" id="mp_price_face_box" title="A bond's face paid back so far (amortisations, by MOEX's schedule) added to each day's price: the payback is no fall"><input type="checkbox" id="mp_price_face"> + face paid back</label>
      <label style="margin-left:12px;display:none" id="mp_price_try_box" title="Try buys and sales on the chart: nothing is saved"><input type="checkbox" id="mp_price_try"> sandbox</label>`);
  // a bond: its maturity (and offer) from update-moex-bonds' moex_bonds, beside the name (03.12.2026);
  // its amortisations a bond (allA: [day, money]) for the "+ face paid back" box -- the box only once one was paid
  // (bondFace: the face it was issued at -- all its amortisations together, the last one's at maturity in: the
  // "+ face paid back" line in % of it)
  let bondBack = [], bondBackUnit = null, bondFace = 0, redraw = () => {};
  sb.from('moex_bonds').select('info').eq('secid', asset).maybeSingle().then(({ data }) => {
    const i = data?.info, d = s => s.split('-').reverse().join('.');
    if (!i?.mat) return;
    bondBack = (i.allA || []).filter(([day]) => day < i.mat);
    bondBackUnit = (i.unit || 'RUB').toUpperCase();
    bondFace = (i.allA || []).reduce((t, [, v]) => t + (Number(v) || 0), 0);
    if (bondBack.some(([day]) => day <= new Date().toISOString().slice(0, 10))) { dlg.querySelector('#mp_price_face_box').style.display = ''; redraw(); }
    dlg.querySelector('#mp_price_mat').textContent = `· matures ${d(i.mat)}${i.offer && i.offer >= new Date().toISOString().slice(0, 10) ? ` · offer ${d(i.offer)}` : ''}`;
  }, () => { /* no date then */ });
  // the company, its country (a flag) and sector from the funds' lists (securities), instead of the
  // ticker again: "NVDA · NVIDIA Corp 🇺🇸 · Information Technology"
  let ccyReady = () => {};
  const ccyKnown = new Promise(r => { ccyReady = r; });
  // a coin is no company: SOL (Solana) isn't the ASX's SOL (Washington H. Soul Pattinson) the funds' lists
  // hold, nor bought through those funds -- what market_prices says the ticker is decides
  const mpRow = sb.from('market_prices').select('asset_class, currency').eq('ticker', asset).maybeSingle()
    .then(({ data }) => data, () => null);
  const cryptoKnown = mpRow.then(d => d?.asset_class === 'crypto');
  sb.from('securities').select('name, country, country_code, sector, currency').or(`market_ticker.eq.${asset},ticker.eq.${asset}`)
    .then(async ({ data }) => {
      if (await cryptoKnown) return;
      // the quality rating's name first: MOEX's short one is "MDMG-ao" for Mother & Child
      const rated = await mpRatingName(asset);
      if (rated) data = (data || []).map(x => ({ ...x, name: rated }));
      if (rated && !(data || []).length) {
        if (rated.toLowerCase() !== String(title).toLowerCase()) dlg.querySelector('#mp_price_meta').textContent = `${title !== asset && !numbered ? `· ${asset} ` : ''}· ${rated}`;
        return;
      }
      // one ticker, two companies (T: AT&T in the funds' lists, T-Technologies on MOEX): the one in the
      // currency of one's deals; none of them -- the broker's name from the deals
      const c = await ccyKnown;
      const s = (data || []).find(x => !c || !x.currency || String(x.currency).toUpperCase() === c);
      if (!s) {
        // no fund's list has it: a name of ours, or the broker's from its latest deal ("Zynex-ао (сделка …)")
        let name = MP_FUND_NAMES_RU[asset] || MP_ASSET_NAMES[asset];
        if (!name) {
          const { data: t } = await sb.from('trades').select('note').eq('ticker', asset).in('side', ['buy', 'sell']).or('note.ilike.*(сделка*,note.ilike.*(market order*').order('trade_date', { ascending: false }).limit(1);
          name = String(t?.[0]?.note || '').replace(/\s*\((сделка|market order)[^)]*\)\s*$/, '').replace(/^паи\s+[БЗ]ПИФ\s+рфи\s+/i, '').replace(/(-|\s+)ао$/, '').trim();
        }
        if (name && name.toLowerCase() !== String(title).toLowerCase())
          dlg.querySelector('#mp_price_meta').textContent = `${title !== asset && !numbered ? `· ${asset} ` : ''}· ${name}`;
        return;
      }
      const cc = String(s.country_code || '').toUpperCase();
      const flag = /^[A-Z]{2}$/.test(cc) && cc !== 'XX' ? String.fromCodePoint(...[...cc].map(c => 0x1F1E6 + c.charCodeAt(0) - 65)) : '';
      const parts = [s.name && s.name.toLowerCase() !== String(title).toLowerCase() && s.name !== mpShortName(asset, s.name) ? s.name : '', flag || s.country || '', s.sector || '']   // the flag alone; the country's name only without one
        .filter(Boolean).map(mpEscapeHtml);
      // a numbered share: its short name in bold, the full one after it, no number
      if (numbered) dlg.querySelector('#mp_price_title').textContent = mpShortName(asset, s.name);
      if (parts.length) dlg.querySelector('#mp_price_meta').innerHTML = `${title !== asset && !numbered ? `· ${mpEscapeHtml(asset)} ` : ''}· ${parts.join(' · ')}`;
    }, () => { /* the header stays as it is */ });
  let prices, deals, ccy, fx, payouts = [], principal = [], dealFx = new Map();
  try {
    let wallet;
    [prices, deals, wallet] = await Promise.all([
      mpFetchAll(() => sb.from('price_history').select('ticker, day, price_usd').in('ticker', dealTickers).order('day')),
      mpFetchAll(() => sb.from('trades').select('ticker, trade_date, side, quantity, price, nkd, currency, fee_tax, fee_currency, account, external_source, note').in('ticker', dealTickers).in('side', ['buy', 'sell']).order('trade_date')),
      // a coin's deals are its exchanges' and wallets' own rows: a buy (by card or for
      // another coin) and a sale; transfers, fees, interest and Earn moves aren't deals
      mpFetchAll(() => sb.from('wallet_transactions').select('symbol, tx_time, kind, amount, chain, status').or(dealTickers.map(t => `symbol.ilike.${t}`).join(','))
        .in('kind', ['trade', 'purchase', 'trade_out']).order('tx_time')),
    ]);
    // the paper's currency: the one most of its deals are in (SBBY's first buys were in yuan, the rest in roubles)
    { const n = new Map(); for (const d of deals) if (d.currency) { const c = String(d.currency).toUpperCase(); n.set(c, (n.get(c) || 0) + 1); }
      // none (a paper of the rating never bought: ELFV): its quote's currency, roubles for MOEX's
      const quoted = String((await mpRow)?.currency || '').toUpperCase();
      ccy = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || (/^[A-Z]{3}$/.test(quoted) ? quoted : 'USD');
      ccyReady(n.size ? ccy : null); }
    if (wallet.length) {
      // ...and Snowball's old rows of the coin go (its "sell" of 23.09.2025 was the network fee of a move from Trust to Bybit)
      const CHAIN = { cryptocom: 'Crypto.com', bybit: 'Bybit', binance: 'Binance', telegram: 'Telegram Wallet' };
      deals = [...deals.filter(d => d.external_source !== 'snowball_csv'),
        ...wallet.filter(w => Number(w.amount) !== 0).map(w => ({ trade_date: String(w.tx_time).slice(0, 10), side: Number(w.amount) > 0 ? 'buy' : 'sell',
          quantity: Math.abs(Number(w.amount)), account: CHAIN[w.chain] || w.chain, ticker: String(w.symbol).toUpperCase(), time: w.tx_time, chain: w.chain, status: w.status }))]
        .sort((a, b) => a.trade_date.localeCompare(b.trade_date));
    }
    // an exchange's deal at its real price: the other side of the swap (the same place, the same moment --
    // Bybit's 424.68 USDT for 0.00441558 BTC, Binance's RUB, Crypto.com's EUR); a Crypto.com buy with no other
    // side was paid by card: the bank's CRYPTO.COM payment of that day whose price is the closest to the market's
    try {
      const coinDeals = deals.filter(d => d.chain && d.time && d.price == null);
      if (coinDeals.length) {
        const times = [...new Set(coinDeals.map(d => d.time))];
        const legs = [];
        for (let i = 0; i < times.length; i += 100) legs.push(...await mpFetchAll(() => sb.from('wallet_transactions').select('chain, tx_time, symbol, kind, amount')
          .in('tx_time', times.slice(i, i + 100)).in('kind', ['trade', 'trade_out'])));
        const cdcCard = coinDeals.some(d => d.chain === 'cryptocom')
          ? await mpFetchAll(() => sb.from('bank_transactions').select('booked_at, amount, currency, description').ilike('description', '%crypto.com%').lt('amount', 0)) : [];
        // a Bybit buy's dollars: how they got there -- the deposit before it, the Telegram Wallet send it came
        // from (the network's fee the difference), the USDT bought by card there (its price over the rate)
        const bybitBuys = coinDeals.some(d => d.chain === 'bybit' && d.side === 'buy');
        const [byDeps, tgOut, usdtBuys] = bybitBuys ? await Promise.all([
          mpFetchAll(() => sb.from('wallet_transactions').select('tx_time, symbol, amount').eq('chain', 'bybit').eq('kind', 'deposit').in('symbol', ['USDT', 'USDC']).order('tx_time')),
          mpFetchAll(() => sb.from('wallet_transactions').select('tx_time, amount').eq('chain', 'telegram').eq('kind', 'withdrawal').eq('symbol', 'USDT').order('tx_time')),
          mpFetchAll(() => sb.from('card_crypto_purchases').select('coins, paid, currency, paid_on, received_at').eq('coin', 'USDT').order('received_at')),
        ]) : [[], [], []];
        const curs = [...new Set([...legs.map(l => String(l.symbol).toUpperCase()), ...cdcCard.map(b => String(b.currency).toUpperCase()),
          ...usdtBuys.map(c => String(c.currency).toUpperCase()),
          ...coinDeals.map(d => (String(d.status || '').match(/\| [0-9.]+ ([A-Z]{3})$/) || [])[1]).filter(Boolean)])].filter(c => /^[A-Z]{3}$/.test(c) && c !== 'USD');
        const fxl = curs.length ? await mpFetchAll(() => sb.from('fx_history').select('currency, day, usd_per_unit').in('currency', curs).order('day')) : [];
        const STABLE = new Set(['USDT', 'USDC', 'DAI', 'USD', 'FDUSD', 'BUSD']);
        const usdOf = (c, day) => { c = String(c).toUpperCase(); if (STABLE.has(c)) return 1; let v = null; for (const r of fxl) if (r.currency === c && r.day <= day) v = Number(r.usd_per_unit); return v; };
        const usd$ = v => `$${v.toFixed(2)}`;
        // what a Bybit buy's USDT cost on their way (29.11.2026): the deposit within a day before it that covers it,
        // the Telegram send within an hour before that (a little more: the network's fee), the card purchase of USDT
        // within a day before the send; the buy's share of each. null: not found that way (USDT out of Earn)
        const fundOf = (d, spent) => {
          const t = Date.parse(d.time);
          const dep = byDeps.filter(x => Date.parse(x.tx_time) <= t && t - Date.parse(x.tx_time) < 864e5).pop();
          const a = dep ? Number(dep.amount) : 0;
          if (!dep || a < spent * 0.9) return null;
          const td = Date.parse(dep.tx_time);
          const w = tgOut.find(x => { const tw = Date.parse(x.tx_time), sn = Math.abs(Number(x.amount)); return tw <= td && td - tw < 3600e3 && sn >= a && sn - a <= 5; });
          if (!w) return null;
          const sent = Math.abs(Number(w.amount)), share = Math.min(1, spent / a), lines = [];
          let extra = (sent - a) * share;
          lines.push(`transfer to Bybit: ${Math.round((sent - a) * 100) / 100} USDT network fee${share < 0.99 ? `, ${Math.round(share * 100)}% of it here` : ''}: ${usd$(extra)}`);
          const tw = Date.parse(w.tx_time);
          const src = usdtBuys.filter(c => Date.parse(c.received_at) <= tw && tw - Date.parse(c.received_at) < 864e5).pop();
          const k = src ? usdOf(src.currency, src.paid_on) : null;
          if (k) {
            const prem = Number(src.paid) * k / Number(src.coins) - 1, e = spent * (sent / a) * prem;
            extra += e;
            lines.push(`USDT bought by card: ${src.paid} ${src.currency} for ${Number(src.coins)} USDT, ${prem >= 0 ? '+' : ''}${(prem * 100).toFixed(1)}% over the rate: ${usd$(e)}`);
          }
          return { extra, lines };
        };
        const closeOn = day => { let v = null; for (const p of prices) { if (p.day > day) break; v = Number(p.price_usd); } return v; };
        const used = new Set();
        // Telegram Wallet's exchanges of USDT for a coin: its export gives only the coin got (the USDT side
        // 'trade_out_unknown', 0), but the wallet's USDT says how much went -- each exchange takes what was there
        // but what the later sends and Earn moves needed (300 USDT topped up, 0.047116 ETH and 0.000827 BTC got,
        // nothing left: 29.08.2025); two in the same minutes share it by what each coin was worth that day.
        // Checked 29.11.2026: all 16 within -1..+2.3% of the coins' closes, the wallet's USDT 0 at the end
        const tgSpent = new Map();
        if (coinDeals.some(d => d.chain === 'telegram' && d.side === 'buy' && /^Exchanged USDT to /.test(d.status || ''))) {
          const tg = await mpFetchAll(() => sb.from('wallet_transactions').select('tx_time, seq, kind, symbol, amount, status, tx_hash')
            .eq('chain', 'telegram').like('tx_hash', 'tg|%|wallet|%').order('tx_time').order('seq'));
          const ev = [];
          for (const r of tg) {
            if (String(r.symbol).toUpperCase() === 'USDT') { if (r.kind !== 'trade_out_unknown') ev.push({ t: r.tx_time, a: Number(r.amount) }); }
            else if (r.kind === 'trade' && Number(r.amount) > 0 && /^Exchanged USDT to /.test(r.status || '')) ev.push({ t: r.tx_time, x: r });
          }
          // within a minute: the USDT come in, then the exchanges, then what goes out (28.05.2026 10:46: 84.95 from
          // Earn and the exchange that took them, one minute)
          const rank = e => (e.x ? 1 : e.a > 0 ? 0 : 2);
          ev.sort((p, q) => (Date.parse(p.t) - Date.parse(q.t)) || (rank(p) - rank(q)));
          let bal = 0;
          for (let i = 0; i < ev.length;) {
            if (ev[i].a != null) { bal += ev[i].a; i++; continue; }
            const cl = []; let j = i;
            while (j < ev.length && ev[j].x) cl.push(ev[j++].x);
            let cum = 0, need = 0;
            for (const e of ev.slice(j)) if (e.a != null) { cum += e.a; need = Math.max(need, -cum); }
            const spent = bal - need;
            let worth = cl.map(() => 1);
            if (cl.length > 1) worth = await Promise.all(cl.map(async r => {
              const { data } = await sb.from('price_history').select('price_usd').eq('ticker', String(r.symbol).toUpperCase()).lte('day', String(r.tx_time).slice(0, 10)).order('day', { ascending: false }).limit(1);
              return Number(r.amount) * (Number(data?.[0]?.price_usd) || 0);
            }));
            const tot = worth.reduce((t, w) => t + w, 0);
            cl.forEach((r, k) => { if (spent > 0) tgSpent.set(`${r.tx_time}|${String(r.symbol).toUpperCase()}`, spent * (tot > 0 ? worth[k] / tot : 1 / cl.length)); });
            bal = need; i = j;
          }
        }
        for (const d of coinDeals) {
          const q = Number(d.quantity);
          const leg = legs.find(l => l.chain === d.chain && l.tx_time === d.time && String(l.symbol).toUpperCase() !== d.ticker
            && Number(l.amount) !== 0 && Math.sign(Number(l.amount)) === (d.side === 'buy' ? -1 : 1) && usdOf(l.symbol, d.trade_date));
          if (leg) {
            const spent = Math.abs(Number(leg.amount)), usd = spent * usdOf(leg.symbol, d.trade_date);
            d.price = usd / q; d.currency = 'USD'; d.account += ` (${spent} ${leg.symbol})`;
            if (d.chain === 'bybit' && d.side === 'buy' && STABLE.has(String(leg.symbol).toUpperCase())) {
              // Bybit's spot fee: 0.1% of the coin got, taken out of it (12.10.2025's export: 0.0029 BTC, 0.0000029 kept)
              d.parts = [`the exchange's price ${usd$(usd / (q / 0.999))} a coin; Bybit's fee 0.1% of the coin got: ${usd$(usd * 0.001)}`];
              const f = fundOf(d, spent);
              if (f) { d.price = (usd + f.extra) / q; d.parts.push(...f.lines); }
            }
            continue;
          }
          const tgs = tgSpent.get(`${d.time}|${d.ticker}`);
          if (tgs) { d.price = tgs / q; d.currency = 'USD'; d.account += ` (${Math.round(tgs * 100) / 100} USDT)`; continue; }
          if (d.chain !== 'cryptocom' || d.side !== 'buy') continue;
          // Crypto.com's own price of a card buy ("Bought BTC | 156.08 EUR"); the bank took ~3% more (its card fee:
          // 162 EUR) -- the bank's payment when there's one a little over it, else Crypto.com's
          const own = String(d.status || '').match(/\| ([0-9.]+) ([A-Z]{3})$/);
          const ownAmt = own ? Number(own[1]) : null, ownCcy = own ? own[2] : null;
          const mkt = closeOn(d.trade_date);
          let best = null;
          for (const b of cdcCard) {
            if (used.has(b)) continue;
            const day = (String(b.description).match(/\d{4}-\d{2}-\d{2}/) || [String(b.booked_at || '').slice(0, 10)])[0];
            const k = usdOf(b.currency, day);
            if (!day || !k || Math.abs(new Date(day) - new Date(d.trade_date)) > 1.5 * 864e5) continue;
            const paid = Math.abs(Number(b.amount)), px = paid * k / q;
            if (ownAmt) {
              if (String(b.currency).toUpperCase() !== ownCcy) continue;
              const over = paid / ownAmt - 1;
              if (over >= -0.001 && over <= 0.06 && (!best || over < best.off)) best = { b, px, off: over };
              continue;
            }
            const off = mkt ? Math.abs(px / mkt - 1) : 1;
            if (off <= 0.15 && (!best || off < best.off)) best = { b, px, off };   // the day's close, not the minute's: up to 15% off on a day like 05.02.2026
          }
          if (best) {
            used.add(best.b); d.price = best.px; d.currency = 'USD'; d.account += ` (${Math.abs(Number(best.b.amount))} ${best.b.currency} by card)`;
            if (ownAmt) {
              const paid = Math.abs(Number(best.b.amount)), k = usdOf(ownCcy, d.trade_date) || 0, fee = paid - ownAmt;
              d.parts = [`Crypto.com's price: ${ownAmt} ${ownCcy} (${usd$(ownAmt * k)})`,
                `card fee: ${Math.round(fee * 100) / 100} ${ownCcy} (${usd$(fee * k)}, ${(fee / ownAmt * 100).toFixed(1)}%)`];
            }
          }
          else if (ownAmt && usdOf(ownCcy, d.trade_date)) { d.price = ownAmt * usdOf(ownCcy, d.trade_date) / q; d.currency = 'USD'; d.account += ` (${ownAmt} ${ownCcy})`; }
        }
      }
    } catch (err) { console.warn('swap prices:', err); }
    // a coin sold on one exchange and bought back on another within hours (Telegram's BTC to USDT, the USDT
    // sent to Bybit, BTC bought there again, 15.11.2025): a move between one's own places, no sale or buy --
    // the same coin, another place, the buy 90-102% of the sale (the fees and the spread on the way), in 6 hours
    {
      const t = d => new Date(d.time || `${d.trade_date}T12:00:00Z`).getTime();
      const gone = new Set();
      for (const sell of deals.filter(d => d.side === 'sell' && d.time)) {
        const buy = deals.find(d => d.side === 'buy' && d.time && !gone.has(d) && d.ticker === sell.ticker && d.account !== sell.account
          && t(d) >= t(sell) && t(d) - t(sell) <= 6 * 3600e3 && Number(d.quantity) >= Number(sell.quantity) * 0.9 && Number(d.quantity) <= Number(sell.quantity) * 1.02);
        if (buy) { gone.add(sell); gone.add(buy); }
      }
      if (gone.size) deals = deals.filter(d => !gone.has(d));
    }
    // a coin bought by card (card_crypto_purchases: the bank's payment linked to the coin received -- Mercuryo
    // sending ETH to one's own wallet, a Telegram Wallet top-up): a buy at what was paid, in dollars that day;
    // a Telegram Wallet "purchase" already among the deals gets its price from it
    try {
      const card = await mpFetchAll(() => sb.from('card_crypto_purchases').select('coin, coins, paid, currency, paid_on, received_at, kind').in('coin', dealTickers).order('received_at'));
      if (card.length) {
        const cur = [...new Set(card.map(c => String(c.currency).toUpperCase()).filter(c => c !== 'USD'))];
        const fxc = cur.length ? await mpFetchAll(() => sb.from('fx_history').select('currency, day, usd_per_unit').in('currency', cur).order('day')) : [];
        const usdOn = (c, day) => { if (c === 'USD') return 1; let v = null; for (const r of fxc) if (r.currency === c && r.day <= day) v = Number(r.usd_per_unit); return v; };
        for (const c of card) {
          const day = String(c.received_at || c.paid_on).slice(0, 10), q = Number(c.coins), k = usdOn(String(c.currency).toUpperCase(), c.paid_on);
          if (!(q > 0) || !k) continue;
          const px = Number(c.paid) * k / q, coin = String(c.coin).toUpperCase();
          const same = c.kind === 'purchase' ? deals.find(d => d.side === 'buy' && d.price == null && d.ticker === coin && d.trade_date === day && Math.abs(Number(d.quantity) - q) <= q * 0.01) : null;
          if (same) { same.price = px; same.currency = 'USD'; same.account += ` (${c.paid} ${c.currency} by card)`; }
          else if (c.kind !== 'purchase') deals.push({ trade_date: day, side: 'buy', quantity: q, price: px, currency: 'USD', ticker: coin, account: `${c.paid} ${c.currency} by card, to the wallet` });
        }
        deals.sort((a, b) => a.trade_date.localeCompare(b.trade_date));
      }
    } catch (err) { console.warn('card purchases:', err); }
    // a movement without a deal (a broker report's transfer between its agreements, a code
    // change: price 0, e.g. T-Bank's SBER 120 out of one agreement and into another,
    // dated the report's day) is no buy or sale
    deals = deals.filter(d => d.price == null || Number(d.price) !== 0);
    // a savings account's interest is a buy noted as such (as the payouts above take it)
    for (const d of deals) d.interest = d.side === 'buy' && /interest|процент|капитализац/i.test(d.note || '');
    for (const d of deals) d.account = d.account || d.external_source || '—';
    // what it paid out: coupons and dividends (trades 'dividend': quantity = the amount), a deposit's or
    // savings account's interest (its 'buy' noted as interest), an exchange's Earn on a coin
    const [payTrades, payWallet, backTrades] = await Promise.all([
      mpFetchAll(() => sb.from('trades').select('ticker, trade_date, side, quantity, currency, account, note').in('ticker', dealTickers)
        .or('side.eq.dividend,and(side.eq.buy,note.ilike.*interest*),and(side.eq.buy,note.ilike.*процент*),and(side.eq.buy,note.ilike.*капитализац*)').order('trade_date')),
      mpFetchAll(() => sb.from('wallet_transactions').select('symbol, tx_time, amount, chain').or(dealTickers.map(t => `symbol.ilike.${t}`).join(','))
        .in('kind', ['interest', 'reward']).order('tx_time')),
      // the face paid back before maturity -- an amortisation, an early repayment (trades 'amortisation',
      // 'repayment': quantity = the money): the price paid, not income
      mpFetchAll(() => sb.from('trades').select('trade_date, quantity, currency').in('ticker', dealTickers).in('side', ['amortisation', 'repayment']).order('trade_date')),
    ]);
    principal = backTrades.map(t => ({ day: t.trade_date, amount: Number(t.quantity), ccy: (t.currency || '').toUpperCase(), kind: 'principal' }))
      .filter(p => Number.isFinite(p.amount) && p.amount > 0);
    payouts = [
      // (kind, for the average less payouts: 'cash' a dividend's or coupon's money, 'units' more of the
      // coin itself, 'deal' a savings account's interest -- a buy already among the deals)
      ...payTrades.map(t => ({ day: t.trade_date, amount: Number(t.quantity), ccy: (t.currency || '').toUpperCase(), account: t.account || '—',
        what: t.side === 'dividend' ? (/купон|coupon/i.test(t.note || '') ? 'coupon' : 'dividend') : 'interest',
        kind: t.side === 'dividend' ? 'cash' : 'deal' })),
      ...payWallet.map(w => ({ day: String(w.tx_time).slice(0, 10), amount: Number(w.amount), ccy: String(w.symbol).toUpperCase(), account: w.chain, what: 'interest', kind: 'units' })),
      ...await mpRebaseRewards(dealTickers),
    ].filter(p => Number.isFinite(p.amount) && p.amount !== 0).sort((a, b) => a.day.localeCompare(b.day));
    fx = ccy === 'USD' ? [] : await mpFetchAll(() => sb.from('fx_history').select('day, usd_per_unit').eq('currency', ccy).order('day'));
    // the rates of the deals' other currencies (SBBY's yuan buys on its rouble chart, T's dollar ones): a deal's mark
    // and cost at its own price, not the day's close
    const others = [...new Set(deals.map(d => String(d.currency || ccy).toUpperCase()))].filter(c => c !== ccy && c !== 'USD' && /^[A-Z]{3}$/.test(c));
    if (others.length) for (const r of await mpFetchAll(() => sb.from('fx_history').select('currency, day, usd_per_unit').in('currency', others).order('day')))
      dealFx.set(r.currency, [...(dealFx.get(r.currency) || []), { day: r.day, v: Number(r.usd_per_unit) }]);
  } catch (err) { ccyReady(null); note.textContent = String(err.message || err); return; }
  // One thing under several tickers (merged funds: VWRA and VWCE are one fund, one ISIN, in dollars and
  // in euros): the main ticker's history, and before its first day the longest other one's, scaled to
  // meet it there (VWRA's history starts 23.03.2026, VWCE's months before)
  {
    const own = prices.filter(p => p.ticker === asset);
    if (own.length && dealTickers.length > 1) {
      const first = own[0].day;
      const other = dealTickers.slice(1).map(t => prices.filter(p => p.ticker === t)).filter(r => r.length && r[0].day < first)
        .sort((a, b) => a[0].day.localeCompare(b[0].day))[0];
      const meet = other ? [...other].reverse().find(p => p.day <= first) : null;
      if (meet && Number(meet.price_usd) > 0) {
        // (within 10%: the same share under its new code, a day's move -- not scaled: TCSG's 22.70 on 27.11.2024,
        // T's 21.91 the next day would have put all of 2020-2024 3.5% lower, under its deals' own prices)
        let k = Number(own[0].price_usd) / Number(meet.price_usd);
        if (Math.abs(k - 1) < 0.1) k = 1;
        prices = [...other.filter(p => p.day < first).map(p => ({ day: p.day, price_usd: Number(p.price_usd) * k })), ...own];
      } else prices = own;
    } else prices = own.length ? own : prices;
  }
  // Revolut's money-market funds: a unit is always about one of their currency, so what moves their
  // value in dollars is that currency -- its rate to the dollar instead (GBP/USD, EUR/USD), the
  // money in and out marked on it; the dollar fund's is always 1
  // The same for a deposit or a savings account (a unit is one rouble, euro...): its currency's rate.
  // A currency worth little against the dollar (the rouble) the other way round, USD/RUB: roubles a dollar.
  const MONEY_FUND_CCY = { IE0002RUHW32: 'GBP', IE000AZVL3K0: 'EUR', IE000H9J0QX4: 'USD' };
  // (opts.currency: a currency itself, chart 1's slice -- its rate, no deals)
  const moneyCcy = opts.currency || MONEY_FUND_CCY[String(asset).toUpperCase()] || (/^(DEPOSIT|SAVINGS|ВКЛАД):/i.test(String(asset)) ? ccy : null);
  let rateNote = '';
  // the dollar's own slice (chart 1): no rate to the dollar -- the Fed's rate alone (the BIS's, monthly)
  if (opts.currency === 'USD') {
    dlg.querySelector('#mp_price_title').textContent = 'USD — Fed rate';
    dlg.querySelector('#mp_price_meta').textContent = '';
    dlg.querySelector('#mp_price_ccy_box').style.display = 'none';
    let pol = [];
    try {
      pol = (await mpFetchAll(() => sb.from('cb_rates_monthly').select('month, rate').eq('country', 'US').order('month')))
        .map(r => ({ day: r.month, rate: Number(r.rate) }));
    } catch (err) { note.textContent = String(err.message || err); return; }
    if (!pol.length) { note.textContent = 'No Fed rates stored yet.'; return; }
    const today = new Date().toISOString().slice(0, 10);
    const drawFed = period => {
      const from = mpPeriodStart(period, pol[0].day, today);
      const i0 = Math.max(0, pol.findLastIndex(r => r.day <= from));
      const ps = pol.slice(i0);
      const xs = [...ps.map((r, i) => (i === 0 && r.day < from ? from : r.day)), today], ys = [...ps.map(r => r.rate), ps[ps.length - 1].rate];
      Plotly.react(dlg.querySelector('#mp_price_chart'), [{ x: xs, y: ys, type: 'scatter', mode: 'lines', line: { shape: 'hv', color: '#d2a8ff', width: 2 },
        hovertemplate: '%{x}: Fed rate %{y}<extra></extra>' }], Object.assign({}, LAYOUT_BASE, {
        margin: { l: 60, r: 30, t: 24, b: 40 }, showlegend: false, hovermode: 'closest',
        xaxis: Object.assign({}, LAYOUT_BASE.xaxis, { type: 'date', dtick: undefined, tickformat: undefined, range: [from, today] }),
        yaxis: Object.assign({}, LAYOUT_BASE.yaxis, { ticksuffix: '%', tickformat: undefined }),
      }), CONFIG);
      const first = ys[0], last = ys[ys.length - 1];
      dlg.querySelector('#mp_price_head').innerHTML = `<span style="font-size:2em;font-weight:700">${last}%</span>`
        + `<span style="color:#8b949e">${first === last ? 'unchanged' : `${last > first ? '▲' : '▼'} ${Math.abs(last - first).toFixed(2)} pp`} over ${mpEscapeHtml(period)}</span>`;
      note.textContent = `Fed rate (the BIS's, a month's as at its end; the middle of the target range): ${ps[ps.length - 1].day.slice(0, 7)} ${last}%`;
    };
    mpBindPeriods(dlg, drawFed);
    drawFed('1y');
    return;
  }
  if (moneyCcy === 'USD') {
    note.textContent = 'Dollars: a unit is always $1, the value moves only by the interest earned.';
    return;
  }
  if (moneyCcy) {
    const rates = fx.length && ccy === moneyCcy ? fx : await mpFetchAll(() => sb.from('fx_history').select('day, usd_per_unit').eq('currency', moneyCcy).order('day'));
    // by default every currency's price in dollars (EUR/USD, RUB/USD, CNY/USD -- one way for all, its rise a
    // rise of the line); the box turns it round
    if (opts.invert === undefined) opts = { ...opts, invert: true };
    const cheap = !opts.invert;
    const invBox = dlg.querySelector('#mp_price_inv_box');
    invBox.style.display = '';
    invBox.querySelector('span').textContent = cheap ? `${moneyCcy}/USD` : `USD/${moneyCcy}`;
    invBox.querySelector('input').onchange = () => { dlg.close(); mpOpenPriceDialog(asset, title, { ...opts, invert: !opts.invert }); };
    if (cheap) {
      // one dollar, shown in the currency at each day's rate: the currency per dollar
      prices = rates.map(r => ({ day: r.day, price_usd: 1 }));
      ccy = moneyCcy;
      fx = rates;
      rateNote = `USD/${moneyCcy} rate`;
      dlg.querySelector('#mp_price_title').textContent = opts.currency ? `USD/${moneyCcy}` : `${title} — USD/${moneyCcy}`;
    } else {
      prices = rates.map(r => ({ day: r.day, price_usd: Number(r.usd_per_unit) }));
      ccy = 'USD';
      fx = [];
      rateNote = `${moneyCcy}/USD rate`;
      dlg.querySelector('#mp_price_title').textContent = opts.currency ? `${moneyCcy}/USD` : `${title} — ${moneyCcy}/USD`;
    }
  }
  // a currency's own chart (chart 1): its exchanges (the view currency_exchanges -- transfers between
  // currencies, a bank's own exchanges, yuan funds bought for roubles), each at the rate it got: the
  // currency's amount over the other side's dollars that day (USD/RUB: roubles a dollar; RUB/USD the other way)
  let fxDeals = [];
  if (opts.currency) {
    try {
      const C = opts.currency;
      const rows = await mpFetchAll(() => sb.from('currency_exchanges').select('*')
        .or(`sold_ccy.eq.${C},bought_ccy.eq.${C}`).order('at'));
      const amt = (a, c) => `${Number(a).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${c}`;
      // how far the rate got was off the day's rate (fx_history: the CBR's for the rouble, the market's for the
      // rest): what came in over what went out, at that rate, and in dollars -- "(+1.99%, +$7.49)" better,
      // "(-1.15%, -$4.66)" worse
      const edge = e => {
        const p = Number(e.sold_usd) > 0 ? (Number(e.bought_usd) / Number(e.sold_usd) - 1) * 100 : null;
        if (p == null || !Number.isFinite(p)) return '';
        const sign = p >= 0 ? '+' : '-', usd = Math.abs(Number(e.bought_usd) - Number(e.sold_usd)).toFixed(2);
        return `${sign}${Math.abs(p).toFixed(2)}% (${sign}$${usd}) vs the day's rate`;
      };
      // the time, when known (the view's known_at: set by hand or from the bank's receipt -- a wall-clock time
      // kept as UTC), and its weekday: a bank's rate is worse when the market's shut (Ziraat: ~3% on an evening
      // or a weekend, ~1% in a weekday's hours)
      const when = t => (t ? `${String(t).slice(11, 16)} ${new Date(String(t).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}, ` : '');
      fxDeals = rows.map(e => {
        const bought = e.bought_ccy === C;
        const mine = Number(bought ? e.bought_amount : e.sold_amount), otherUsd = Number(bought ? e.sold_usd : e.bought_usd);
        if (!(mine > 0) || !(otherUsd > 0)) return null;
        const rate = opts.invert ? otherUsd / mine : mine / otherUsd;
        // through what, short: the bank (TBC Bank), banks (Revolut → Ozon Bank), the fund (T-Bank, TLCB), the card
        const how = String(e.how || '');
        // (a broker's own account says "broker" -- the view's; an exchange in a bank's app "in-bank exchange";
        // cash, an exchange office)
        const acct = how.split(': ')[0];
        const via = / -> /.test(how) ? how.replace(/ -> /, ' → ')
          : e.kind === 'fund' ? how.replace(/^(.*?): (?:buy|sell) /, '$1 broker, ')
          : e.kind === 'card' ? `${acct} card`
          : / broker$/.test(acct) || /^(IBKR|Freedom24|Interactive Brokers)$/i.test(acct) ? acct
          : acct === 'cash' ? 'cash, exchange office'
          : `${acct}, in-bank exchange`;
        // the mark as the chart's own asset's deal: on USD/RUB (the dollar's price in roubles) roubles bought
        // are the dollar sold -- a red sale; on RUB/USD (the rouble's price) a green buy
        return { day: String(e.at).slice(0, 10), soldCcy: e.sold_ccy, soldAmount: Number(e.sold_amount), boughtCcy: e.bought_ccy, boughtAmount: Number(e.bought_amount),
          bought, mine, usd: otherUsd, card: e.kind === 'card', side: bought === !!opts.invert ? 'buy' : 'sell', rate,
          text: `${amt(e.sold_amount, e.sold_ccy)} → ${amt(e.bought_amount, e.bought_ccy)}<br>${when(e.known_at)}${mpEscapeHtml(via)}`, edge: edge(e) };
      }).filter(Boolean);
    } catch (err) { console.warn('currency exchanges:', err); }
  }
  // ...and its central bank's rate under it: the CBR's key rate by day (key_rates), the others' policy
  // rates by month from the BIS (cb_rates_monthly: a month's rate as at its end); the lari's from the
  // NBG itself (the BIS hasn't it); the dirham is pegged to the dollar, the CBUAE's rate follows the
  // Fed's: the Fed's. None for the lek.
  const MP_CB_OF = { RUB: ['RU', 'CBR key rate'], EUR: ['XM', 'ECB rate'], GBP: ['GB', 'BoE rate'], CNY: ['CN', 'PBoC rate'],
    GEL: ['GE', 'NBG rate'], AED: ['US', 'Fed rate (AED pegged)'],
    TRY: ['TR', 'CBRT rate'], HUF: ['HU', 'MNB rate'], ILS: ['IL', 'BoI rate'], RSD: ['RS', 'NBS rate'], MKD: ['MK', 'NBRM rate'],
    JPY: ['JP', 'BoJ rate'], CHF: ['CH', 'SNB rate'], CAD: ['CA', 'BoC rate'], AUD: ['AU', 'RBA rate'], KRW: ['KR', 'BoK rate'],
    HKD: ['HK', 'HKMA rate'], INR: ['IN', 'RBI rate'], BRL: ['BR', 'BCB rate'], ZAR: ['ZA', 'SARB rate'], PLN: ['PL', 'NBP rate'],
    CZK: ['CZ', 'CNB rate'], SEK: ['SE', 'Riksbank rate'], NOK: ['NO', 'Norges Bank rate'], MXN: ['MX', 'Banxico rate'] };
  let policy = [], policyName = '';
  if (opts.currency && MP_CB_OF[opts.currency]) {
    try {
      const [country, name] = MP_CB_OF[opts.currency];
      policy = country === 'RU'
        ? (await mpFetchAll(() => sb.from('key_rates').select('day, rate').order('day'))).map(r => ({ day: r.day, rate: Number(r.rate) }))
        : (await mpFetchAll(() => sb.from('cb_rates_monthly').select('month, rate').eq('country', country).order('month'))).map(r => ({ day: r.month, rate: Number(r.rate) }));
      policyName = name;
    } catch (err) { console.warn('central bank rate:', err); }
  }
  if (!prices.length && opts.currency) { note.textContent = `No ${opts.currency} rates stored (fx_history keeps only the currencies of the accounts).`; return; }
  if (!prices.length) { note.textContent = 'No price history for this asset (a deposit, a savings account or cash has none).'; return; }
  // Splits: price_history keeps each day's price as it was (GOOGL 2 255 -> 112 on
  // 18.07.2022, its 20-for-1) -- a day's move of almost exactly a whole number of
  // times is taken for one, and the days before it are shown in today's
  // shares, as charts show a split. The capital needs none: it has the shares as they were.
  const splits = [], splitDays = [];   // splitDays: { day, k } -- a deal before it is k times the chart's scale
  let factor = 1;
  const raw = prices.map(p => Number(p.price_usd));
  for (let i = prices.length - 1; i > 0; i--) {
    const r = raw[i - 1] / raw[i];
    if (!Number.isFinite(r) || r <= 0) { prices[i - 1] = { ...prices[i - 1], price_usd: raw[i - 1] / factor }; continue; }
    const k = r >= 1 ? r : 1 / r;
    // the nearest of the ratios splits are made in, within 6%: the day moves too (PLZL's 10-for-1 on
    // 27.03.2025 came out 10.18, GOOGL's 20-for-1 on 18.07.2022 20.9 -- taken for 21 by the nearest
    // whole number); a crash of a bond (98 -> 64) is no split; a 3-for-2 can't be told from one, so none
    const n = [2, 3, 4, 5, 6, 8, 10, 15, 20, 25, 30, 40, 50, 100].reduce((b, x) => (Math.abs(k / x - 1) < Math.abs(k / b - 1) ? x : b), 2);
    // a move across weeks without prices is no split (ELFV 0.0068 in 08.2023 -> 0.0040 on 03.12.2026,
    // nothing stored between: "2-for-1")
    const apart = (Date.parse(prices[i].day) - Date.parse(prices[i - 1].day)) / 86400_000;
    if (Math.abs(k / n - 1) >= 0.06 || apart > 10) { prices[i - 1] = { ...prices[i - 1], price_usd: raw[i - 1] / factor }; continue; }
    if (n && k >= 1.45) { factor *= r >= 1 ? n : 1 / n; splitDays.push({ day: prices[i].day, k: r >= 1 ? n : 1 / n }); splits.push(`${prices[i].day} ${r >= 1 ? `${n}-for-1` : `1-for-${n}`}`); }
    prices[i - 1] = { ...prices[i - 1], price_usd: raw[i - 1] / factor };
  }
  // A fund's constituent (opened from the map's expanded funds, opts.via: [{ fund, weight }]): each
  // buy / sale of the fund is one of this paper -- the money (the fund's USD price that day x its
  // units) x the paper's weight in the fund, over the paper's USD price that day
  // (a map tile in "as held" or merged passes an empty list: looked up here too)
  if (!opts.via?.length && !rateNote && dealTickers.some(t => MP_INDEX_FUNDS.has(t))) {
    try {
      const own = await mpFetchAll(() => sb.from('fund_holdings').select('security_id').in('fund', dealTickers.filter(t => MP_INDEX_FUNDS.has(t))).order('fund').order('security_id'));
      const broad = await mpFetchAll(() => sb.from('fund_holdings').select('security_id, weight').eq('fund', MP_BROAD_FUNDS[0]).order('security_id'));
      const ids = new Set(own.map(r => r.security_id));
      const weight = broad.reduce((a, r) => a + (ids.has(r.security_id) ? Number(r.weight) || 0 : 0), 0) / 100;
      if (weight > 0) opts = { ...opts, indexVia: true, via: MP_BROAD_FUNDS.map(fund => ({ fund, weight })) };
    } catch (err) { console.warn('broad funds holding it:', err); }
  }
  if (!opts.via?.length && !rateNote && !(await cryptoKnown)) {
    try {
      const { data: secs } = await sb.from('securities').select('id, name').or(dealTickers.map(t => `ticker.eq.${t},market_ticker.eq.${t}`).join(','));
      // the company's other share classes too (GOOGL and GOOG: one "Alphabet Inc")
      const names = [...new Set((secs || []).map(r => r.name).filter(Boolean))];
      const { data: same } = names.length ? await sb.from('securities').select('id').in('name', names) : { data: [] };
      const ids = [...new Set([...(secs || []), ...(same || [])].map(r => r.id))];
      const { data: fh } = ids.length ? await sb.from('fund_holdings').select('fund, weight').in('security_id', ids) : { data: [] };
      const w = new Map();
      for (const r of fh || []) w.set(r.fund, (w.get(r.fund) || 0) + (Number(r.weight) || 0) / 100);
      opts = { ...opts, via: [...w].filter(([, v]) => v > 0).map(([fund, weight]) => ({ fund, weight })) };
    } catch (err) { console.warn('funds holding it:', err); }
  }
  if (opts.via?.length) {
    try {
      const funds = opts.via.map(v => v.fund);
      const [fundDeals, fundPx] = await Promise.all([
        mpFetchAll(() => sb.from('trades').select('ticker, trade_date, side, quantity, price, account').in('ticker', funds).in('side', ['buy', 'sell']).gt('price', 0).order('trade_date')),
        mpFetchAll(() => sb.from('price_history').select('ticker, day, price_usd').in('ticker', funds).order('day')),
      ]);
      const lastOn = (rows, day) => { let v = null; for (const r of rows) { if (r.day > day) break; v = Number(r.price_usd); } return v; };
      const pxOf = new Map(funds.map(f => [f, fundPx.filter(r => r.ticker === f)]));
      for (const d of fundDeals) {
        const w = opts.via.find(v => v.fund === d.ticker)?.weight;
        const fUsd = lastOn(pxOf.get(d.ticker) || [], d.trade_date), pUsd = lastOn(prices, d.trade_date);
        if (!(w > 0) || !(fUsd > 0) || !(pUsd > 0)) continue;
        const money = Number(d.quantity) * fUsd * w;
        deals.push({ trade_date: d.trade_date, side: d.side, quantity: Math.round(money / pUsd * 1e6) / 1e6, ticker: asset, via: true, indexVia: !!opts.indexVia, money,
          account: `${d.account || '—'}, via ${d.ticker}` });
      }
      deals.sort((a, b) => a.trade_date.localeCompare(b.trade_date));
    } catch (err) { console.warn('fund deals:', err); }
  }
  const usdBox = dlg.querySelector('#mp_price_usd');
  // gold trades in dollars: opens in USD whatever most of the buys were paid in (the box gets that currency back)
  if (!rateNote && ['XAU', 'XAUT'].includes(asset)) usdBox.checked = true;
  if (ccy === 'USD' || rateNote) dlg.querySelector('#mp_price_ccy_box').style.display = 'none';   // a rate: nothing to switch
  // the rate of a day: the last one on or before it
  const rateOn = day => { let lo = 0, hi = fx.length - 1, r = null; while (lo <= hi) { const m = (lo + hi) >> 1; if (fx[m].day <= day) { r = Number(fx[m].usd_per_unit); lo = m + 1; } else hi = m - 1; } return r; };
  const today = prices[prices.length - 1].day;
  const startOf = p => mpPeriodStart(p, prices[0].day, today);
  // opened from a deal or an exchange in an account's feed: it's marked, in a period that has it
  const focusDeal = mpFocusDeal(deals, opts.focus), focusFx = mpFocusExchange(fxDeals, opts.focusFx),
    focusPay = mpFocusPayout(payouts, opts.focusPay);
  const focusDay = focusDeal?.trade_date ?? focusFx?.day ?? focusPay?.day;
  let period = focusDay ? mpPeriodWith(focusDay, '1y', prices[0].day, today) : '1y';
  dlg.querySelectorAll('[data-p]').forEach(b => b.classList.toggle('primary', b.dataset.p === period));
  // the sandbox's deals, while its box is on
  const tryBox = dlg.querySelector('#mp_price_try');
  if (!mpTrials.has(asset)) mpTrials.set(asset, []);
  const trials = mpTrials.get(asset);
  let tryPanel = null, tryUnit = 'USD', tryClose = () => null;   // the chart's unit and its price of a day, as last drawn
  const draw = () => {
    const usd = ccy === 'USD' || usdBox.checked;
    const unit = usd ? 'USD' : ccy;
    const val = (day, v) => (usd ? Number(v) : (rateOn(day) ? Number(v) / rateOn(day) : null));
    const from = startOf(period);
    // with the box: a bond's face paid back by that day added to its price, in the chart's unit (off by default, not remembered)
    const faceOn = dlg.querySelector('#mp_price_face').checked && bondBack.length > 0;
    dlg.querySelector('#mp_price_avg_all').disabled = faceOn && bondFace > 0;   // no average then
    const inUnit = (day, m) => (bondBackUnit === unit ? m : unit === 'USD' && bondBackUnit === ccy && rateOn(day) ? m * rateOn(day) : null);
    // each payback from the day the exchange's price actually fell by it: MOEX's date is the payment's, the price
    // can drop a day or two off it -- the biggest fall within 5 days of it, if at least half the payback (no
    // one-day tooth on the line); else MOEX's date
    const shiftDay = (d, k) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10); };
    const backDays = !faceOn ? [] : bondBack.map(([d, v]) => {
      const lo = shiftDay(d, -5), hi = shiftDay(d, 5);
      let best = null, prev = null;
      for (const p of prices) {
        if (p.day > hi) break;
        const x = val(p.day, p.price_usd);
        if (p.day >= lo && prev != null && x != null) { const fall = prev - x; if (!best || fall > best.fall) best = { day: p.day, fall }; }
        if (x != null) prev = x;
      }
      const need = inUnit(d, Number(v));
      return [best && need != null && best.fall >= need / 2 ? best.day : d, Number(v)];
    });
    const backOn = day => {
      const m = backDays.filter(([d]) => d <= day).reduce((t, [, v]) => t + v, 0);
      return m ? inUnit(day, m) : 0;
    };
    const val0 = val;
    const valF = (day, v) => { const x = val0(day, v); if (x == null || !faceOn) return x; const b = backOn(day); return b == null ? null : x + b; };
    // with the box the line is in % of the face it was issued at, a bond's quote's way: price and face paid back
    // per bond in money said little, and an average buy price less coupons under it meant nothing (the user, 09.12.2026)
    const pctOn = faceOn && bondFace > 0;
    const toPct = (day, m) => { if (!pctOn || m == null) return m; const f = inUnit(day, bondFace); return f ? m / f * 100 : null; };
    const pts = prices.filter(p => p.day >= from).map(p => ({ day: p.day, v: toPct(p.day, valF(p.day, p.price_usd)) })).filter(p => p.v != null);
    const priceOn = day => { const p = [...pts].reverse().find(x => x.day <= day) ?? pts[0]; return p?.v ?? null; };
    // the chart's price of a day in a deal's currency (null: the chart is in another one)
    const nativeAt = (day, at, dc) => (at == null ? null : dc === unit ? at : unit === 'USD' && dc === ccy && rateOn(day) ? at / rateOn(day) : null);
    // the chart's price of a day, the period's start or not
    const chartOn = day => { let v = null; for (const p of prices) { if (p.day > day) break; v = p.price_usd; } return v == null ? null : val(day, v); };
    // what a deal came to a unit in the chart's unit (null: no price of its own) -- the average's cost and the
    // deal's mark both: a mark stood on the day's close, so a card's buy 11% over it looked under the average
    // (BTC 18.11.2026, 29.11.2026); a currency's exchanges were at their own rate already
    const dealPx = d => {
      // a tried one: its price is the chart's own scale already (no fee, no split, no bond's percents)
      if (d.trial) {
        if (!(d.price > 0)) return null;
        const k = rateOn(d.trade_date);
        return d.currency === unit ? d.price : !k ? null : unit === 'USD' ? d.price * k : d.price / k;
      }
      const q = Number(d.quantity); if (!(q > 0)) return null;
      if (d.money != null) return unit === 'USD' ? d.money / q : null;
      const at = chartOn(d.trade_date);
      const dc = String(d.currency || ccy).toUpperCase();
      // the broker's fee is in it (Sber's 297.99 for SBER is the prices and the fees over 91 shares): paid on a buy, off a sale
      const fee = String(d.fee_currency || dc).toUpperCase() === dc ? (Number(d.fee_tax) || 0) * (d.side === 'sell' ? -1 : 1) : 0;
      const bondCost = mpBondUnitMoney(d, nativeAt(d.trade_date, at, dc));
      let px = bondCost ?? (Number(d.price) > 0 ? Number(d.price) + fee / q : null);
      if (px != null && dc !== unit) {
        const r = fx.length ? rateOn(d.trade_date) : null;   // USD per unit of the paper's currency
        if (dc === ccy) px = unit === 'USD' && r ? px * r : null;
        else {
          // another currency: to dollars at its rate that day, then to the chart's
          let k = dc === 'USD' ? 1 : null;
          for (const x of dealFx.get(dc) || []) { if (x.day > d.trade_date) break; k = x.v; }
          px = k == null ? null : unit === 'USD' ? px * k : r ? px * k / r : null;
        }
      }
      // a price from before a split: to the chart's (split-adjusted) scale -- by the splits the chart found after
      // the deal (T's 10-for-1 of 17.04.2026: TCS's GDR bought at $13.94 in 2020 is 1.394 a share now; rounding
      // the deal's price over the day's close gave 11); none found: that ratio, rounded
      if (bondCost == null && px != null) {
        if (splitDays.length) px /= splitDays.reduce((f, x) => (x.day > d.trade_date ? f * x.k : f), 1);
        else if (at > 0) { const k = px / at; if (k > 1.45 || k < 1 / 1.45) { const n = Math.round(k >= 1 ? k : 1 / k); px = k >= 1 ? px / n : px * n; } }
      }
      return px;
    };
    // a deal's price as the line has it: with the box, the face paid back before it added (a later buy got less face
    // for its money, not a cheaper bond) and in % of the face
    const dealPxShown = d => { if (rateNote) return priceOn(d.trade_date); const px = dealPx(d); return px == null || !pctOn ? px : toPct(d.trade_date, px + (backOn(d.trade_date) ?? 0)); };
    const markY = d => dealPxShown(d) ?? priceOn(d.trade_date);
    // a money-market fund's or a deposit's "buys" and "sales" are the money moved in and out of it
    // (a withdrawal to the account is no sale): none on its currency's rate
    const viaOn = dlg.querySelector('#mp_price_via').checked;
    // a deposit's or savings account's (its currency's rate on the chart): the money put in and taken out marked on
    // the rate's line as a buy and a sale (the user, 10.12.2026: the deposit's opening wasn't), its interest not --
    // the payouts' dots have it; a currency's own chart marks its exchanges (fxDeals) instead
    const rateDeals = !!(rateNote && !opts.currency && moneyCcy);
    const shown = rateDeals ? deals.filter(d => d.trade_date >= from && !d.interest) : rateNote ? [] : deals.filter(d => d.trade_date >= from && (viaOn || !d.via));
    const fmtM = v => (unit === 'USD' ? `$${v.toLocaleString('en-US', { maximumFractionDigits: v < 10 ? 4 : 2 })}` : `${v.toLocaleString('en-US', { maximumFractionDigits: v < 10 ? 4 : 2 })} ${unit}`);
    const fmt = pctOn ? v => `${v.toFixed(2)}%` : fmtM;
    // the line green when the period ended up, red when down (a broker app's way)
    const lineCol = pts.length > 1 && pts[pts.length - 1].v < pts[0].v ? '#f85149' : '#3fb950';
    const traces = [{ x: pts.map(p => p.day), y: pts.map(p => p.v), type: 'scatter', mode: 'lines', line: { color: lineCol, width: 2 },
      name: 'price', hovertemplate: pctOn ? '%{x}: %{y:.2f}% of face<extra></extra>' : `%{x}: %{y:,.4~f} ${unit}<extra></extra>` }];
    // the payouts (yellow dots on the line): each, or a month's together when there are many (Revolut's
    // funds pay every day); a fund's fee taken off its return nets within the month
    let payTrace = null, payFocus = null, payShapes = [], avgNote = '';
    if (dlg.querySelector('#mp_price_pay').checked) {
      let ps = payouts.filter(p => p.day >= from);
      if (ps.length > 24) {
        const byMonth = new Map();
        for (const p of ps) {
          const k = `${p.day.slice(0, 7)}|${p.ccy}|${p.what}`;
          const m = byMonth.get(k) || { ...p, amount: 0, n: 0 };
          m.amount += p.amount; m.n += 1; m.day = p.day;
          byMonth.set(k, m);
        }
        ps = [...byMonth.values()].filter(p => p.amount > 0);
      }
      ps = ps.filter(p => p.amount > 0);
      const fmtAmt = (a, c) => `${a.toLocaleString('en-US', { maximumFractionDigits: a < 1 ? 6 : 2 })} ${c}`;
      // a thin grey line through the whole chart, a dot on its top (the usual way: Yahoo's, TradingView's)
      payShapes = ps.map(p => ({ type: 'line', xref: 'x', yref: 'paper', x0: p.day, x1: p.day, y0: 0, y1: 0.96, line: { color: 'rgba(139,148,158,0.45)', width: 1 }, layer: 'below' }));
      if (ps.length) payTrace = { x: ps.map(p => p.day), y: ps.map(() => 0.96), yaxis: 'y2', type: 'scatter', mode: 'markers', name: 'payouts', cliponaxis: false,
        marker: { color: '#8b949e', size: 7, symbol: 'circle' },
        text: ps.map(p => `${p.what} ${fmtAmt(p.amount, p.ccy)}${p.n > 1 ? ` (${p.day.slice(0, 7)}, ${p.n} payments)` : ''} at ${p.account}`),
        hovertemplate: '%{x}: %{text}<extra></extra>' };
      // the payout the window was opened for (or its month, where they're shown by the month): in gold
      const mark = focusPay && ps.find(p => p === focusPay
        || (p.n && p.day.slice(0, 7) === focusPay.day.slice(0, 7) && p.ccy === focusPay.ccy && p.what === focusPay.what));
      if (mark) {
        payShapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: mark.day, x1: mark.day, y0: 0, y1: 0.96, line: { color: '#ffd33d', width: 1.5 }, layer: 'above' });
        payFocus = { x: [mark.day], y: [0.96], yaxis: 'y2', type: 'scatter', mode: 'markers', name: 'this payout', cliponaxis: false,
          marker: { color: '#ffd33d', size: 13, line: { color: '#ffffff', width: 1.5 } },
          text: [payTrace.text[ps.indexOf(mark)]], hovertemplate: '%{x}: %{text}<extra></extra>' };
      }
    }
    // one's own deals drawn over the ones through a fund (via), and brighter. Sber's app's marks: a little
    // "house" (a box with a pointed end) just off the line -- a buy under it pointing up at it, a sale over
    // it pointing down; drawn as shapes in pixels around the deal's point, an invisible dot there for the hover
    const dealShapes = [];
    // a mark's hover: units to two decimals (a coin's small amount to four significant digits), and what the
    // deal came to in its own currency; a fund's share in dollars; no price stored: about, at the day's price
    const dealQty = q => Number(q).toLocaleString('en-US', Math.abs(Number(q)) >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 });
    const dealMoney = d => {
      const sum = (v, c) => (c === 'USD' ? `$${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : `${v.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${c}`);
      if (d.money != null) return sum(d.money, 'USD');
      const dc = String(d.currency || ccy).toUpperCase();
      const bond = mpBondUnitMoney(d, nativeAt(d.trade_date, chartOn(d.trade_date), dc));
      if (bond != null) return sum(Number(d.quantity) * bond, dc);
      if (Number(d.price) > 0) return sum(Number(d.quantity) * Number(d.price), dc);
      const at = chartOn(d.trade_date);
      return at == null ? '—' : `~${fmtM(Number(d.quantity) * at)}`;
    };
    const house = (up, k) => {
      const g = 3, w = 3.5 * k, sh = g + 4 * k, b = g + 11 * k, sg = up ? -1 : 1;   // gap, half-width, shoulders, base
      const P = (x, y) => `${x.toFixed(1)},${(sg * y).toFixed(1)}`;
      return `M ${P(0, g)} L ${P(w, sh)} L ${P(w, b)} L ${P(-w, b)} L ${P(-w, sh)} Z`;
    };
    for (const via of [true, false]) {
      for (const [side, color] of [['buy', '#3fb950'], ['sell', '#f85149']]) {
        const ds = mpMergeDayDeals(shown.filter(d => d.side === side && !!d.via === via));
        if (!ds.length) continue;
        // one's own: a mark of the line's own colour goes light (a buy on a green line, a sale on a red one),
        // of the other colour stays bright (a buy on a red line, a sale on a green one)
        const upLine = lineCol === '#3fb950';
        const fill = via ? color : side === 'buy' ? (upLine ? '#b4ffc0' : '#39ff5a') : (upLine ? '#ff2d2d' : '#ffa8a8');
        for (const d of ds) dealShapes.push({ type: 'path', xref: 'x', yref: 'y', xsizemode: 'pixel', ysizemode: 'pixel',
          xanchor: d.trade_date, yanchor: markY(d), path: house(side === 'buy', via ? 0.75 : 1),
          fillcolor: fill, line: { color: '#000000', width: 0.6 }, layer: 'above' });
        traces.push({ x: ds.map(d => d.trade_date), y: ds.map(markY), type: 'scatter', mode: 'markers', name: `${side}${via ? ' via a fund' : ''}`,
          marker: { color: fill, size: 14, opacity: 0 },
          text: ds.map(d => {
            // what the price is made of (one deal's), and how far it was from the day's close
            // the price a unit, all in, first (the user, 29.11.2026: it says the most), against the day's close
            const px = dealPxShown(d), close = priceOn(d.trade_date);
            // (the close the last line: the first one the price alone)
            const head = px != null ? `<b>${side} at ${fmt(px)}</b><br>` : '';
            const off = !rateNote && px != null && close > 0 ? `<br>${px >= close ? '+' : ''}${((px / close - 1) * 100).toFixed(1)}% vs the day's close ${fmt(close)}` : '';
            const fee = Number(d.fee_tax) || 0, feeCcy = String(d.fee_currency || d.currency || ccy).toUpperCase();
            const list = d.parts || (fee > 0 ? [`broker's fee: ${fee.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${feeCcy}${d.n > 1 ? ` (${d.n} trades)` : ''}`] : []);
            const parts = d.n > 1 && d.parts ? '' : list.map(x => `<br>· ${x}`).join('');
            // a deposit's money: how much went in or out, at the day's rate (no units of a paper)
            if (rateDeals) return `<b>${side === 'buy' ? 'put in' : 'taken out'} ${dealMoney(d)}</b><br>at ${fmt(px)}<br>${d.account}${d.n > 1 ? ` (${d.n} moves)` : ''}`;
            return `${head}${px != null ? '' : `${side} `}${dealMoney(d)} for ${dealQty(d.quantity)} ${d.ticker || asset}<br>${d.account}${d.n > 1 ? ` (${d.n} trades)` : ''}${parts}${off}`;
          }), hovertemplate: '%{x}:<br>%{text}<extra></extra>' });
      }
    }
    // the sandbox's: blue buys, violet sales, edged in white
    const trying = tryBox.checked && !rateNote && !pctOn;
    let tryText = '';
    const tried = trying ? trials.map(d => ({ ...d, quantity: mpTrialQty(d) })).filter(d => d.quantity > 0 && dealPx(d) != null) : [];
    tryUnit = unit; tryClose = chartOn;
    for (const [side, color] of [['buy', '#58a6ff'], ['sell', '#d2a8ff']]) {
      const ds = tried.filter(d => d.side === side && d.trade_date >= from);
      if (!ds.length) continue;
      for (const d of ds) dealShapes.push({ type: 'path', xref: 'x', yref: 'y', xsizemode: 'pixel', ysizemode: 'pixel',
        xanchor: d.trade_date, yanchor: dealPx(d), path: house(side === 'buy', 1.2), fillcolor: color, line: { color: '#ffffff', width: 1 }, layer: 'above' });
      traces.push({ x: ds.map(d => d.trade_date), y: ds.map(dealPx), type: 'scatter', mode: 'markers', name: `sandbox ${side}`, marker: { color, size: 14, opacity: 0 },
        text: ds.map(d => `<b>sandbox ${side} at ${fmt(dealPx(d))}</b><br>${fmtM(d.quantity * dealPx(d))} for ${dealQty(d.quantity)} ${mpEscapeHtml(asset)}`),
        hovertemplate: '%{x}:<br>%{text}<extra></extra>' });
    }
    // the deal the window was opened for: bigger, in gold, over the others
    if (focusDeal && focusDeal.trade_date >= from) {
      dealShapes.push({ type: 'path', xref: 'x', yref: 'y', xsizemode: 'pixel', ysizemode: 'pixel',
        xanchor: focusDeal.trade_date, yanchor: markY(focusDeal), path: house(focusDeal.side === 'buy', 1.6),
        fillcolor: '#ffd33d', line: { color: '#ffffff', width: 1.5 }, layer: 'above' });
    }
    // a currency's exchanges: a mark at the rate each got (off the line by how much better or worse than the day's)
    const fxShown = fxDeals.filter(d => d.day >= from);
    // the chart runs to the last deal when that's after the last price (a Sunday's exchange, the market shut
    // since Friday): the line stops at its last price, the mark stands on its own
    const end = [today, ...shown.map(d => d.trade_date), ...fxShown.map(d => d.day)].reduce((a, b) => (b > a ? b : a));
    for (const [side, color] of [['buy', '#39ff5a'], ['sell', '#ff2d2d']]) {
      const ds = fxShown.filter(d => d.side === side);
      if (!ds.length) continue;
      for (const d of ds) dealShapes.push({ type: 'path', xref: 'x', yref: 'y', xsizemode: 'pixel', ysizemode: 'pixel',
        xanchor: d.day, yanchor: d.rate, path: house(side === 'buy', d.card ? 0.55 : 0.9), fillcolor: color, line: { color: '#000000', width: 0.6 }, layer: 'above' });
      traces.push({ x: ds.map(d => d.day), y: ds.map(d => d.rate), type: 'scatter', mode: 'markers', name: side === 'buy' ? 'bought' : 'sold',
        marker: { color, size: 14, opacity: 0 },
        // the rate got first, how far off the day's it was last -- a deal's mark's way (29.11.2026)
        text: ds.map(d => `<b>${side === 'buy' ? 'bought' : 'sold'} at ${fmt(d.rate)}</b><br>${d.text}${d.edge ? `<br>${d.edge}` : ''}`),
        hovertemplate: '%{x}:<br>%{text}<extra></extra>' });
    }
    if (focusFx && focusFx.day >= from) {
      dealShapes.push({ type: 'path', xref: 'x', yref: 'y', xsizemode: 'pixel', ysizemode: 'pixel',
        xanchor: focusFx.day, yanchor: focusFx.rate, path: house(focusFx.side === 'buy', 1.6),
        fillcolor: '#ffd33d', line: { color: '#ffffff', width: 1.5 }, layer: 'above' });
    }
    if (payTrace) traces.push(payTrace);
    if (payFocus) traces.push(payFocus);
    // the central bank's rate: a step line over the rate's, its own scale on the right (from the last change
    // before the period); the box hides it
    const fromIdx = policy.findLastIndex(r => r.day <= from);
    const pol = dlg.querySelector('#mp_price_rate').checked ? policy.slice(Math.max(0, fromIdx)) : [];
    if (pol.length) {
      const xs = [...pol.map((r, i) => (i === 0 && r.day < from ? from : r.day)), end], ys = [...pol.map(r => r.rate), pol[pol.length - 1].rate];
      traces.push({ x: xs, y: ys, yaxis: 'y3', type: 'scatter', mode: 'lines', line: { shape: 'hv', color: 'rgba(139,148,158,0.55)', width: 1.5, dash: 'dot' },
        name: policyName, hovertemplate: `%{x}: ${policyName} %{y}<extra></extra>` });   // (y3's ticksuffix gives the %)
    }
    // like a broker's app: the period's low and high (white dots, the price by them), a line at today's
    // price and one at the average buy price of what one holds now
    const lines = [], notes = [];
    const last0 = pts[pts.length - 1];
    if (pts.length > 1) {
      const lo = pts.reduce((a, p) => (p.v < a.v ? p : a)), hi = pts.reduce((a, p) => (p.v > a.v ? p : a));
      traces.push({ x: [lo.day, hi.day], y: [lo.v, hi.v], type: 'scatter', mode: 'markers', name: 'low / high', cliponaxis: false,
        marker: { color: '#ffffff', size: 6 }, hoverinfo: 'skip' });
      // the price by each on a dark plate (Sber's way)
      // the last day's low or high: today's price label says it already; one near the right end: to the left of
      // its dot (to the right it ran into today's label)
      const lastDay = pts[pts.length - 1].day, nearEnd = d => pts.findIndex(q => q.day === d) > pts.length * 0.85;
      for (const [p, up] of [[lo, false], [hi, true]]) if (p.day !== lastDay) notes.push({ x: p.day, y: p.v, xref: 'x', yref: 'y', text: fmt(p.v), showarrow: false,
        xanchor: nearEnd(p.day) ? 'right' : 'left', yanchor: up ? 'bottom' : 'top', xshift: nearEnd(p.day) ? -5 : 5, yshift: up ? 2 : -2,
        bgcolor: '#2d333b', font: { color: '#8b949e', size: 12 }, borderpad: 3 });
    }
    // the face paid back (an amortisation, an early repayment): the price's fall that day is that, not a loss --
    // an orange line that day, no text (the user's way, 03.12.2026)
    for (const p of principal.filter(p => p.day >= from))
      lines.push({ type: 'line', xref: 'x', yref: 'paper', x0: p.day, x1: p.day, y0: 0, y1: 1, line: { color: 'rgba(210,153,34,0.8)', width: 1.5 }, layer: 'below' });
    // to the right of the plot, a gap between (they melted into the line's end)
    const label = (y, text, bg, fg) => notes.push({ xref: 'paper', x: 1, xanchor: 'left', xshift: pol.length ? 52 : 10, yref: 'y', y, text, showarrow: false,
      bgcolor: bg, font: { color: fg, size: 12 }, borderpad: 3 });
    if (last0) {
      lines.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: last0.v, y1: last0.v, line: { color: 'rgba(230,237,243,0.35)', width: 1 }, layer: 'below' });
      label(last0.v, fmt(last0.v), '#e6edf3', '#0d1117');
    }
    // (over the whole history, or only the deals in the period shown -- the box)
    const avgAll = dlg.querySelector('#mp_price_avg_all').checked;
    // the average buy price of what's held: one's own deals over the whole history (not a fund's), as Sber
    // counts it -- each buy adds its cost with the fee and its units, a sale takes units out at the average
    // (checked on SBMM: 18.3767 this way against Sber's 18.3771; FIFO gave 18.41); none when nothing is held
    // less the payouts (with the payouts' box, the user's way 28.11.2026): each one more for the money already
    // paid -- interest in the coin or the account's own units adds them at no cost, a dividend's or coupon's
    // money comes off the cost; only while something's held, in the period's deals' span as they are
    const payIn = dlg.querySelector('#mp_price_pay').checked;
    // (and the face paid back always, the box or not: the money paid for it came back -- СФО Сплит Финанс's
    // average stayed 903 RUB a bond with 136 left of its face, 28.11.2026)
    // (with "+ face paid back" the line has it in already: the average keeps it)
    const pays = [...(payIn ? payouts.filter(p => p.kind !== 'deal') : []), ...(faceOn ? [] : principal)]
      .filter(p => p.day <= today && (avgAll || p.day >= from));
    // the deals and the payouts by day, a day's deals first
    const events = list => [...list.map(d => ({ day: d.trade_date, d })), ...pays.map(p => ({ day: p.day, p }))].sort((a, b) => a.day.localeCompare(b.day));
    // with "+ face paid back": no average -- the price bought at (the deals' average by units, in % of the face) and
    // the return in money over all one's own deals: what's held at today's price, the face paid back, the coupons
    // and the sales against all paid -- coupons off a face that shrinks counted as they came (the user, 09.12.2026)
    if (!rateNote && pctOn) {
      const payMoney = p => (p.ccy === unit ? p.amount : unit === 'USD' && p.ccy === ccy && rateOn(p.day) ? p.amount * rateOn(p.day)
        : p.ccy === 'USD' && unit === ccy && rateOn(p.day) ? p.amount / rateOn(p.day) : null);
      let paid = 0, got = 0, qty = 0, buyQ = 0, buyPct = 0, ok = true;
      for (const d of deals.filter(x => !x.via)) {
        const q = Number(d.quantity); if (!(q > 0)) continue;
        const px = dealPx(d) ?? chartOn(d.trade_date);
        if (px == null) { ok = false; continue; }
        if (d.side === 'buy') {
          paid += q * px; qty += q;
          const pc = dealPxShown(d); if (pc != null) { buyQ += q; buyPct += q * pc; }
        } else if (d.side === 'sell') { got += q * px; qty -= q; }
      }
      for (const p of [...payouts.filter(x => x.kind === 'cash'), ...principal].filter(x => x.day <= today)) {
        const m = payMoney(p); if (m == null) ok = false; else got += m;
      }
      const now = chartOn(today);
      if (qty > 1e-9 && now != null) got += qty * now;
      if (ok && paid > 0) {
        const ret = (got / paid - 1) * 100;
        avgNote = `${buyQ > 0 ? ` · bought at ${(buyPct / buyQ).toFixed(2)}%${deals.filter(x => !x.via && x.side === 'buy').length > 1 ? ' avg' : ''}` : ''}`
          + `${last0 ? ` · now ${last0.v.toFixed(2)}%` : ''} · ${ret >= 0 ? '+' : ''}${ret.toFixed(1)}% since bought (incl. coupons)`;
      }
    }
    if (!rateNote && !pctOn) {
      // a payout's money in the chart's unit (null: no rate for it)
      const payMoney = p => (p.ccy === unit ? p.amount : unit === 'USD' && p.ccy === ccy && rateOn(p.day) ? p.amount * rateOn(p.day)
        : p.ccy === 'USD' && unit === ccy && rateOn(p.day) ? p.amount / rateOn(p.day) : null);
      const posWith = more => {
      const pos = { qty: 0, cost: 0 };
      // the funds' buys too when they're shown (the box) -- but on an index fund's own chart its average stays
      // that of the units one holds of it: a broad fund's buy is a mark only
      for (const { d, p } of events([...deals.filter(x => (viaOn || !x.via) && !x.indexVia), ...more].filter(x => avgAll || x.trade_date >= from))) {
        if (p) {
          if (!(pos.qty > 0)) continue;
          if (p.kind === 'units') pos.qty += p.amount;
          else { const m = payMoney(p); if (m != null) pos.cost -= m; }
          continue;
        }
        const q = Number(d.quantity); if (!(q > 0)) continue;
        if (d.side === 'buy' && payIn && d.interest) { pos.qty += q; continue; }
        if (d.side === 'buy') {
          const px = dealPx(d) ?? chartOn(d.trade_date);
          if (px == null) continue;
          pos.qty += q; pos.cost += q * px;
        } else if (pos.qty > 0) {
          const avg = pos.cost / pos.qty; pos.qty = Math.max(0, pos.qty - q); pos.cost = pos.qty * avg;
        }
      }
      return pos;
      };
      const { qty, cost } = posWith([]);
      // (less the payouts the cost can reach 0 or under: all paid back -- shown as it is)
      if (qty > 1e-9 && (cost > 0 || payIn || principal.length)) {
        const avg = cost / qty;
        lines.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: avg, y1: avg, line: { color: '#8b949e', width: 1, dash: 'dot' }, layer: 'below' });
        label(avg, `avg ${fmt(avg)}`, '#30363d', '#e6edf3');
        avgNote = ` · average buy price${payIn ? ' less payouts' : ''}${principal.length && !faceOn ? ' less face paid back' : ''} ${fmt(avg)} for ${Math.round(qty * 1e6) / 1e6} held (${last0 && avg > 0 ? `${last0.v >= avg ? '+' : ''}${((last0.v / avg - 1) * 100).toFixed(1)}%` : ''})`;
      }
      // the average with the sandbox's deals in: a blue line, how far it moved
      if (tried.length) {
        const w = posWith(tried), was = qty > 1e-9 ? cost / qty : null, now = w.qty > 1e-9 ? w.cost / w.qty : null;
        const held = q => Math.round(q * 1e6) / 1e6;
        if (now != null) {
          lines.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: now, y1: now, line: { color: '#58a6ff', width: 1.5, dash: 'dot' }, layer: 'below' });
          label(now, `new ${fmt(now)}`, '#1f6feb', '#ffffff');
        }
        tryText = `avg ${was == null ? '—' : fmt(was)} → ${now == null ? '—' : fmt(now)}${was > 0 && now != null ? ` (${now >= was ? '+' : ''}${((now / was - 1) * 100).toFixed(1)}%)` : ''}`
          + ` · held ${held(qty)} → ${held(w.qty)}${last0 && now > 0 ? ` · price is ${last0.v >= now ? '+' : ''}${((last0.v / now - 1) * 100).toFixed(1)}% to the new avg` : ''}`;
      }
    }
    // a deposit's, a savings account's or a money-market fund's (its currency's rate on the chart): the average
    // rate of the money put in -- each top-up its units and their dollars that day, a withdrawal takes units out
    // at the average; less the payouts, the interest (a savings account's buys noted so, a fund's return) is
    // units at no cost. Shown as the chart is (CCY per dollar, or dollars per unit)
    if (rateNote && !opts.currency && moneyCcy && deals.length) {
      const rateAt = day => { let v = null; for (const p of prices) { if (p.day > day) break; v = Number(p.price_usd); } return v; };
      const usdPer = day => (opts.invert ? rateAt(day) : rateOn(day));
      const pos = { qty: 0, usd: 0 };
      for (const { d, p } of events(deals.filter(x => avgAll || x.trade_date >= from))) {
        if (p) { if (pos.qty > 0 && p.kind === 'cash' && p.ccy === moneyCcy) pos.qty += p.amount; continue; }
        const q = Number(d.quantity) * (Number(d.price) > 0 ? Number(d.price) : 1); if (!(q > 0)) continue;
        if (d.side === 'buy' && payIn && d.interest) { pos.qty += q; continue; }
        if (d.side === 'buy') { const r = usdPer(d.trade_date); if (r) { pos.qty += q; pos.usd += q * r; } }
        else if (pos.qty > 0) { const a = pos.usd / pos.qty; pos.qty = Math.max(0, pos.qty - q); pos.usd = pos.qty * a; }
      }
      if (pos.qty > 1e-9 && pos.usd > 0) {
        const avg = opts.invert ? pos.usd / pos.qty : pos.qty / pos.usd;
        lines.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: avg, y1: avg, line: { color: '#8b949e', width: 1, dash: 'dot' }, layer: 'below' });
        label(avg, `avg ${fmt(avg)}`, '#30363d', '#e6edf3');
        avgNote = ` · average rate${payIn ? ' less payouts' : ''} ${fmt(avg)} for ${Math.round(pos.qty).toLocaleString('en-US')} ${moneyCcy} put in (${last0 ? `${last0.v >= avg ? '+' : ''}${((last0.v / avg - 1) * 100).toFixed(1)}%` : ''})`;
      }
    }
    // a currency's: the same over its exchanges -- each bought adds its units and the dollars paid, each sold
    // takes units out at the average; the average's dollars a unit, shown as the chart is (CCY/USD or USD/CCY)
    if (opts.currency && fxDeals.length) {
      const pos = { qty: 0, usd: 0 };
      for (const d of fxDeals.filter(x => avgAll || x.day >= from)) {
        if (d.bought) { pos.qty += d.mine; pos.usd += d.usd; }
        else if (pos.qty > 0) { const a = pos.usd / pos.qty; pos.qty = Math.max(0, pos.qty - d.mine); pos.usd = pos.qty * a; }
      }
      if (pos.qty > 1e-9 && pos.usd > 0) {
        const avg = opts.invert ? pos.usd / pos.qty : pos.qty / pos.usd;
        lines.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: avg, y1: avg, line: { color: '#8b949e', width: 1, dash: 'dot' }, layer: 'below' });
        label(avg, `avg ${fmt(avg)}`, '#30363d', '#e6edf3');
        avgNote = ` · average rate ${fmt(avg)} for ${Math.round(pos.qty).toLocaleString('en-US')} ${opts.currency} bought (${last0 ? `${last0.v >= avg ? '+' : ''}${((last0.v / avg - 1) * 100).toFixed(1)}%` : ''})`;
      }
    }
    // the two labels on the right (today's price, the average) apart when they'd overlap: ~22 px of the plot's
    if (notes.length) {
      const ys = [...pts.map(p => p.v), ...notes.filter(n => n.xref === 'paper').map(n => n.y)], span = (Math.max(...ys) - Math.min(...ys)) || 1;
      const px = v => v / span * 350;   // the plot's ~350 px tall
      // (any number of them -- today's, a currency's average buy and sell: top down, each at least 22 px under the one above)
      const side = notes.filter(n => n.xref === 'paper').sort((a, b) => b.y - a.y);
      let prev = Infinity;
      for (const n of side) { const at = Math.min(px(n.y), prev - 22); n.yshift = at - px(n.y); prev = at; }
    }
    // the rate's scale: its line in the lower quarter
    const rateRange = () => {
      const rs = pol.map(r => r.rate), lo = Math.min(...rs), hi = Math.max(...rs), span = Math.max(hi - lo, 0.25, Math.abs(hi) * 0.05);
      return [lo - span * 0.08, lo + span / 0.25];
    };
    Plotly.react(dlg.querySelector('#mp_price_chart'), traces, Object.assign({}, LAYOUT_BASE, {
      margin: { l: 60, r: pol.length ? 172 : 130, t: 24, b: 40 }, showlegend: false, hovermode: 'closest', annotations: notes,
      uirevision: trying ? `${period}|${unit}` : undefined,   // a point added keeps the zoom
      xaxis: Object.assign({}, LAYOUT_BASE.xaxis, { type: 'date', dtick: undefined, tickformat: undefined, range: [from, end] }),
      yaxis: Object.assign({}, LAYOUT_BASE.yaxis, { type: 'linear', tickformat: undefined, ticksuffix: pctOn ? '%' : unit === 'USD' ? '' : ` ${unit}`, tickprefix: !pctOn && unit === 'USD' ? '$' : '' },
        // with the central bank's rate in the lower quarter, the currency's line (its marks and the low's label too)
        // keeps just above where the rate's line reaches
        pol.length ? (() => {
          const ys = [...pts.map(p => p.v), ...fxShown.map(d => d.rate)].filter(Number.isFinite);
          const lo = Math.min(...ys), hi = Math.max(...ys), sp = (hi - lo) || Math.abs(hi) * 0.02 || 1;
          const [r0, r1] = rateRange(), rTop = Math.max(...pol.map(r => r.rate));
          const f = Math.min(0.4, (rTop - r0) / (r1 - r0) + 0.07);   // the rate line's top, a share of the height, and a gap
          const total = sp / (1 - f - 0.05);
          return { range: [lo - f * total, lo - f * total + total] };
        })() : {}),
      // the rate in the chart's lower quarter, grey and faint: there, not in the way of the currency's line
      ...(pol.length ? { yaxis3: { overlaying: 'y', side: 'right', showgrid: false, zeroline: false, ticksuffix: '%', fixedrange: true,
        tickfont: { color: 'rgba(139,148,158,0.7)' }, linecolor: '#1e2830', range: rateRange() } } : {}),
      yaxis2: { overlaying: 'y', range: [0, 1], visible: false, fixedrange: true }, shapes: [...payShapes, ...lines, ...dealShapes],
    }), CONFIG);
    dlg.querySelector('#mp_price_try_box').style.display = rateNote || pctOn ? 'none' : '';
    if (tryPanel) {
      tryPanel.style.display = trying ? 'flex' : 'none';
      tryPanel.querySelector('[data-try-out]').textContent = tryText;
      tryPanel.querySelector('[data-try-unit]').textContent = unit;
      tryPanel.querySelectorAll('[data-try-row]').forEach(el => {
        const d = trials.find(x => x.id === Number(el.dataset.tryRow)), q = d && mpTrialQty(d);
        el.querySelector('[data-try-qty]').textContent = q ? `= ${dealQty(q)} ${asset}` : '';
      });
    }
    const first = pts[0], last = pts[pts.length - 1];
    const ch = first && last && first.v ? (last.v / first.v - 1) * 100 : null;
    // (in % of the face: the change in points of it)
    const chText = ch == null ? '' : pctOn ? ` (${last.v >= first.v ? '+' : ''}${(last.v - first.v).toFixed(2)} pp)` : ` (${ch >= 0 ? '+' : ''}${ch.toFixed(1)}%)`;
    note.textContent = first ? `${rateNote ? `${rateNote}: ` : ''}${first.day} ${fmt(first.v)} → ${last.day} ${fmt(last.v)}${chText}`
      + `${shown.length ? ` · deals marked: ${shown.length}` : ''}${fxShown.length ? ` · exchanges marked: ${fxShown.length} (at the rate each got)` : ''}${pol.length ? ` · ${policyName} now ${pol[pol.length - 1].rate}%` : ''}${avgNote}${splits.length ? ` · split-adjusted: ${splits.join(', ')}` : ''}` : 'No prices in this period.';
    // a currency's exchange rule: when the bank's rate is fair (from the marks' times, 23.11.2026)
    let rule = dlg.querySelector('#mp_price_fx_rule');
    if (!rule) { rule = document.createElement('p'); rule.id = 'mp_price_fx_rule'; rule.className = note.className; note.after(rule); }
    rule.textContent = MP_FX_RULES[opts.currency] || '';
    rule.style.display = rule.textContent ? '' : 'none';
    // today's price, big, and the period's change under the title (a broker app's header)
    const head = dlg.querySelector('#mp_price_head');
    if (first && last) {
      const up = last.v >= first.v, col = up ? '#3fb950' : '#f85149', d = last.v - first.v;
      // a currency's rate: its sign (82.19 ₽), the central bank's rate after it in brackets, (14%)
      const sym = unit !== 'USD' && opts.currency ? (MP_CURRENCY_SYMBOLS[unit] || (() => {
        try { return new Intl.NumberFormat('en', { style: 'currency', currency: unit, currencyDisplay: 'narrowSymbol' }).formatToParts(1).find(x => x.type === 'currency')?.value; } catch { return null; }
      })()) : null;
      const big = sym && sym !== unit ? `${last.v.toLocaleString('en-US', { maximumFractionDigits: last.v < 10 ? 4 : 2 })} ${sym}` : fmt(last.v);
      head.innerHTML = `<span style="font-size:2em;font-weight:700">${mpEscapeHtml(big)}</span>`
        + (pol.length ? `<span style="color:#8b949e;font-size:1.3em" title="${mpEscapeHtml(policyName)}">(${pol[pol.length - 1].rate}%)</span>` : '')
        + `<span style="color:${col};font-size:1.1em">${up ? '▲' : '▼'} ${pctOn ? `${Math.abs(d).toFixed(2)} pp` : `${Math.abs(ch).toFixed(2)}% · ${mpEscapeHtml(fmt(Math.abs(d)))}`}</span>`
        + `<span style="color:#8b949e">over ${mpEscapeHtml(period)}</span>`;
    } else head.innerHTML = '';
  };
  mpBindPeriods(dlg, p => { period = p; draw(); });
  usdBox.onchange = draw;
  // the funds' deals marked as this paper's: shown or not (remembered); the box only when there are any
  const viaBox = dlg.querySelector('#mp_price_via');
  try { viaBox.checked = localStorage.getItem('mp_price_via') !== '0'; } catch { /* no storage */ }
  if (!rateNote && deals.some(d => d.via)) dlg.querySelector('#mp_price_via_box').style.display = '';
  const payBox = dlg.querySelector('#mp_price_pay');
  try { payBox.checked = localStorage.getItem('mp_price_pay') !== '0'; } catch { /* no storage */ }
  if (focusPay) payBox.checked = true;   // opened for a payout: shown (the remembered choice stays)
  if (payouts.length) dlg.querySelector('#mp_price_pay_box').style.display = '';
  payBox.onchange = () => { mpSave('mp_price_pay', payBox.checked ? '1' : '0'); draw(); };
  // the central bank's rate over a currency's: on whenever the window opens (not remembered), the box hides it
  // for a look; the box only when there's one
  const rateBox = dlg.querySelector('#mp_price_rate');
  rateBox.checked = true;
  if (policy.length) { dlg.querySelector('#mp_price_rate_box').style.display = ''; dlg.querySelector('#mp_price_rate_box span').textContent = policyName; }
  rateBox.onchange = draw;
  // the average over the period shown, or over all time with the box -- on whenever the window opens (not
  // remembered; off by default 23.11.2026, on 03.12.2026, the user's rule); the box where there's an average to draw
  const avgBox = dlg.querySelector('#mp_price_avg_all');
  avgBox.checked = true;
  const depositAvg = !!(rateNote && !opts.currency && moneyCcy && deals.length);
  if (fxDeals.length || (!rateNote && deals.length) || depositAvg) dlg.querySelector('#mp_price_avg_box').style.display = '';
  avgBox.onchange = draw;
  viaBox.onchange = () => { mpSave('mp_price_via', viaBox.checked ? '1' : '0'); draw(); };
  dlg.querySelector('#mp_price_face').onchange = draw;
  redraw = draw;
  // the sandbox: a click on the chart adds a deal there, its row under the chart changes it
  const field = 'background:#0d1117;color:#e6edf3;border:1px solid #30363d;border-radius:4px;padding:3px 6px';
  const sides = side => ['buy', 'sell'].map(x => `<option${x === side ? ' selected' : ''}>${x}</option>`).join('');
  tryPanel = document.createElement('div');
  tryPanel.style.cssText = 'display:none;flex-direction:column;gap:6px;font-size:13px';
  tryPanel.innerHTML = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><select data-try-side style="${field}">${sides('buy')}</select>
      <input type="number" data-try-sum min="0" step="any" value="1000" aria-label="Sum" style="${field};width:100px"> <span data-try-unit></span>
      <span class="muted">click the chart to add</span><button type="button" class="btn" data-try-clear>Clear</button>
      <b data-try-out style="color:#58a6ff"></b></div><div data-try-rows style="display:flex;flex-direction:column;gap:4px;max-height:20vh;overflow:auto"></div>`;
  note.before(tryPanel);
  const tryRows = () => {
    tryPanel.querySelector('[data-try-rows]').innerHTML = trials.map(d => `<div data-try-row="${d.id}" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <select data-k="side" style="${field}">${sides(d.side)}</select><input type="date" data-k="trade_date" value="${d.trade_date}" max="${today}" style="${field}">
      <input type="number" data-k="sum" min="0" step="any" value="${d.sum}" aria-label="Sum" style="${field};width:100px"> at
      <input type="number" data-k="price" min="0" step="any" value="${d.price}" aria-label="Price" style="${field};width:110px"> ${d.currency}
      <span class="muted" data-try-qty></span><button type="button" class="btn" data-try-del aria-label="Remove">✕</button></div>`).join('');
  };
  tryPanel.addEventListener('change', e => {
    const d = trials.find(x => x.id === Number(e.target.closest('[data-try-row]')?.dataset.tryRow)), k = e.target.dataset.k;
    if (!d || !k) return;
    if (k === 'trade_date') { if (e.target.value && e.target.value <= today) d[k] = e.target.value; else e.target.value = d[k]; }
    else d[k] = k === 'side' ? e.target.value : Number(e.target.value) || 0;
    draw();
  });
  tryPanel.addEventListener('click', e => {
    const del = e.target.closest('[data-try-del]');
    if (del) trials.splice(trials.findIndex(x => x.id === Number(del.closest('[data-try-row]').dataset.tryRow)), 1);
    else if (e.target.closest('[data-try-clear]')) trials.length = 0;
    else return;
    tryRows(); draw();
  });
  // a press and release in one place (a drag zooms); a double click, which resets the zoom, adds one only
  const plot = dlg.querySelector('#mp_price_chart');
  let press = null, addedAt = 0;
  plot.addEventListener('mousedown', e => { press = e.button === 0 && e.target.closest?.('.nsewdrag') ? { x: e.clientX, y: e.clientY, box: e.target.getBoundingClientRect() } : null; }, true);
  // (the nearest day: half a day added)
  const release = e => {
    const at = press; press = null;
    if (!at || tryPanel.style.display === 'none' || Math.hypot(e.clientX - at.x, e.clientY - at.y) > 4 || Date.now() - addedAt < 400) return;
    const { xaxis, yaxis } = plot._fullLayout, x = new Date(xaxis.p2l(at.x - at.box.left) + 432e5).toISOString().slice(0, 10), day = x > today ? today : x;
    // near the line: the day's own price
    const y = at.y - at.box.top, close = tryClose(day), onLine = close != null && Math.abs(yaxis.d2p(close) - y) < 10;
    const price = Number((onLine ? close : yaxis.p2d(y)).toPrecision(6));
    if (!(price > 0)) return;
    addedAt = Date.now();
    trials.push({ id: ++mpTrialId, trial: true, trade_date: day, side: tryPanel.querySelector('[data-try-side]').value,
      sum: Number(tryPanel.querySelector('[data-try-sum]').value) || 0, price, currency: tryUnit });
    tryRows(); draw();
  };
  window.addEventListener('mouseup', release, true);
  dlg.addEventListener('close', () => window.removeEventListener('mouseup', release, true));
  tryBox.onchange = draw;
  tryRows();
  draw();
}
