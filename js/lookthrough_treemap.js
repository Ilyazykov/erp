// Look-through treemap: pure functions that turn the portfolio into tiles
// and their colour (earned over invested, tileEarned). No DOM, no Supabase
// -- the caller loads plain data (the pies' rows, fund constituents,
// investment_by_asset rows, prices) and draws the result.
//
// fundHoldings mirrors the fund_holdings table with one difference: weight
// here is a fraction of the fund (0..1), the table stores % -- divide by
// 100 when loading. Constituent tickers should be the market_prices ticker
// of the security (securities.market_ticker) where it has one, so a fund's
// line meets the directly held instrument (Vanguard's "T" is AT&T, not
// T-Technologies). One level only, like the portfolio_look_through view:
// a fund inside a fund is not opened further.
// Test: node tests/lookthrough_treemap.test.mjs

// The Snowball portfolio's first deal (the page's MP_SNOWBALL_START): the 'snowball' period counts from here.
export const SNOWBALL_START = '2025-08-28';
export const PERIODS = ['1d', '2d', '3d', '4d', '7d', '1m', '3m', '6m', 'ytd', '1y', '5y', 'all', 'snowball'];

const parseDay = s => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const formatDay = dt => dt.toISOString().slice(0, 10);

// The same day of month `months` months back, clamped to that month's end
// (29.02.2024 one year back -> 28.02.2023).
function monthsBack(today, months) {
  const dt = parseDay(today);
  const y = dt.getUTCFullYear(), m = dt.getUTCMonth() - months, d = dt.getUTCDate();
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return formatDay(new Date(Date.UTC(y, m, Math.min(d, lastDay))));
}

// The day a period's change is counted from; null for 'all' (each
// ticker's first price).
export function periodStart(period, today) {
  const daysBack = n => {
    const dt = parseDay(today);
    dt.setUTCDate(dt.getUTCDate() - n);
    return formatDay(dt);
  };
  switch (period) {
    case '1d': return daysBack(1);
    case '2d': return daysBack(2);
    case '3d': return daysBack(3);
    case '4d': return daysBack(4);
    case '7d': return daysBack(7);
    case '1m': return monthsBack(today, 1);
    case '3m': return monthsBack(today, 3);
    case '6m': return monthsBack(today, 6);
    case '1y': return monthsBack(today, 12);
    case '5y': return monthsBack(today, 60);
    case 'ytd': return `${Number(today.slice(0, 4)) - 1}-12-31`;
    case 'all': return null;
    case 'snowball': return SNOWBALL_START;
    default: throw new Error(`unknown period ${period}`);
  }
}

// A ticker's change over the period, as a fraction (0.05 = +5%): the
// current price against the last price on or before the period's start
// ('all': the first price). A missing price either side is 'nodata',
// never zero.
export function priceChange(ticker, period, prices, today) {
  const nodata = { state: 'nodata', change: null };
  const p = prices?.[ticker];
  if (!p || p.current == null || !p.byDate?.length) return nodata;
  const start = periodStart(period, today);
  let base = null;
  if (start === null) base = p.byDate[0].price;
  else for (const r of p.byDate) { if (r.day > start) break; base = r.price; }
  if (base == null || !(base > 0)) return nodata;
  const change = p.current / base - 1;
  return change === 0 ? { state: 'zero', change: 0 } : { state: 'known', change };
}

// The tickers merged into one gold tile (mergeGold): the metal account and
// the token are two parts of one holding of gold.
export const GOLD_TICKERS = ['XAU', 'XAUT'];
// A staked coin is the coin itself: a liquid-staking token is one tile with
// its coin -- tsTON (Tonstakers' staked TON, in the Telegram wallet) with
// GRAM (Telegram's coin, prev. Toncoin). The same list as the tables'
// (js/app/portfolio-tables.js MP_STAKED_TOKENS).
export const STAKED_COINS = {
  GRAM: ['TSTON', 'STTON', 'HTON'],
  ETH: ['STETH', 'WSTETH', 'RETH', 'CBETH', 'METH', 'EETH', 'WEETH', 'SFRXETH', 'OSETH'],
  SOL: ['JITOSOL', 'MSOL', 'BNSOL', 'JUPSOL', 'BSOL'],
};
// Funds of one index, merged into one tile when the funds are "merged" (the
// map's third way of showing funds): the S&P 500's (CSPX, VUAA and the like,
// T-Bank's TSPX), and Vanguard FTSE All-World's two listings (VWRA in dollars,
// VWCE in euros: one fund). MSCI World (IWDA, SWDA) is another index -- no
// emerging markets -- and stays apart.
export const FUND_INDEX_GROUPS = {
  'S&P 500 funds': ['CSPX', 'VUAA', 'SXR8', 'VOO', 'SPY', 'IVV', 'TSPX'],
  'FTSE All-World funds': ['VWRA', 'VWCE'],
};

// Savings chains: savings products linked by transfers between them (the
// money moved Finuslugi -> Ozon -> Alfa for the rate) are one group, found by
// union-find over the links. links: [{ from, to, day }] -- the two products'
// tickers (SAVINGS: / DEPOSIT: / ВКЛАД:) and the day the money moved. Returns
// the groups of two or more tickers.
export function savingsChains(links) {
  const parent = new Map();
  const find = t => {
    if (!parent.has(t)) parent.set(t, t);
    while (parent.get(t) !== t) { parent.set(t, parent.get(parent.get(t))); t = parent.get(t); }
    return t;
  };
  for (const l of links || []) {
    if (!l.from || !l.to || l.from === l.to) continue;
    const a = find(l.from), b = find(l.to);
    if (a !== b) parent.set(a, b);
  }
  const groups = new Map();
  for (const t of parent.keys()) {
    const root = find(t);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(t);
  }
  return [...groups.values()].filter(g => g.length > 1);
}

// Rows (or the older holdings) -> treemap tiles, largest first.
// rows: the capital pies' rows { ticker, value_usd, instrument_type, account,
// infra_region }, credit rows included: the card debt is netted into the
// liquid rows first (netCreditIntoLiquid, as the pies do) and is never a tile.
// A row is a fund when fundHoldings has its ticker. The cushion's rows are
// left out unless includeCushion. holdings: [{ ticker, value_usd, kind }]
// (kind 'direct' | 'fund'), taken as they are -- no netting, no cushion.
// Every instrument is one tile with its whole exposure: held directly (all
// its rows, in any account) plus every fund's part of it (fund value x
// weight), each listed in `sources`. A fund is a tile of its own value; with
// expandFunds a fund that has constituents is replaced by them, merged into
// the instrument tiles. share is of the money actually held -- the positive
// rows after netting, the cushion counted even when not drawn -- so the
// shares add up to 1 with the cushion shown.
// mergeGold: XAU and XAUT are one tile 'GOLD' (isGold, parts).
// Always: a coin and its staked form (STAKED_COINS) are one tile under the
// coin's ticker (isStaked, parts).
// mergeSavings: the products of a savings chain (savingsChains(savingsLinks))
// are one tile (isChain, members), named after its most recent member -- the
// latest savingsPeriods[ticker].last ({ first, last } days), else the
// product money last moved into. Closed members are listed too: their
// earnings belong to the chain.
// Tiles of zero or negative value are dropped.
// A cash or cushion row has no ticker: it gets one per currency ('CASH USD', 'CASH RUB', ...),
// so the bank balances in one currency are one tile and each has a label.
function unlistedTicker(r) {
  const kind = r.instrument_type === 'cushion' ? 'CUSHION' : r.instrument_type === 'cash' ? 'CASH' : String(r.instrument_type || 'OTHER').toUpperCase();
  return `${kind} ${r.currency || 'USD'}`;
}
export function aggregate({ rows, holdings, fundHoldings, expandFunds = false, mergeFunds = false, classOf = null, includeCushion = false, includeRealEstate = false,
  mergeGold = true, mergeSavings = true, savingsLinks = [], savingsPeriods = {} }) {
  const isFundTicker = t => Object.prototype.hasOwnProperty.call(fundHoldings || {}, t);
  let entries, typeOf = new Map();
  if (rows) {
    // real estate is on the map and in its total only when includeRealEstate ("show real estate")
    const netted = netCreditIntoLiquid(rows.filter(r => Number.isFinite(Number(r.value_usd)))
      .filter(r => includeRealEstate || (r.account !== 'real estate' && r.instrument_type !== 'real_estate'))
      .map(r => ({ ...r, value_usd: Number(r.value_usd) })));
    // a cushion row is a tile of its own: named by the caller ('CUSHION ...') when it says how the
    // cushion is shown, else one per currency. Its part of a fund's row keeps the fund's ticker, so
    // without this it would merge into the fund's tile and leave the fund whole
    entries = netted.filter(r => r.value_usd > 0)
      .map(r => ({ ticker: (r.instrument_type === 'cushion' && !/^CUSHION( |$)/.test(String(r.ticker)) ? unlistedTicker(r) : r.ticker) || unlistedTicker(r), value_usd: r.value_usd, kind: isFundTicker(r.ticker) ? 'fund' : 'direct',
        cushion: r.instrument_type === 'cushion', instrument_type: r.instrument_type }));
    // a ticker's type: of its biggest non-cushion row
    for (const e of [...entries].sort((x, y) => x.value_usd - y.value_usd)) {
      if (!e.cushion || !typeOf.has(e.ticker)) typeOf.set(e.ticker, e.cushion ? 'cushion' : e.instrument_type);
    }
  } else {
    entries = (holdings || []).map(h => ({ ticker: h.ticker, value_usd: Number(h.value_usd) || 0, kind: h.kind }));
  }
  // a cushion left out of the tiles is left out of their total too
  const total = entries.reduce((s, e) => s + (e.value_usd > 0 && (includeCushion || !e.cushion) ? e.value_usd : 0), 0);
  const share = v => (total ? v / total : 0);

  const direct = new Map(), funds = new Map();
  for (const e of entries) {
    if (e.cushion && !includeCushion) continue;
    const into = e.kind === 'fund' ? funds : direct;
    into.set(e.ticker, (into.get(e.ticker) || 0) + e.value_usd);
  }

  const tiles = new Map();
  const addTo = (tile, from, v) => {
    tile.value_usd += v;
    const src = tile.sources.find(s => s.from === from);
    if (src) src.value_usd += v; else tile.sources.push({ from, value_usd: v });
  };
  const newTile = (ticker, isFund) => {
    const t = { ticker, value_usd: 0, share: 0, sources: [], isFund };
    if (typeOf.has(ticker)) t.instrument_type = typeOf.get(ticker);
    return t;
  };
  const instrument = ticker => {
    if (!tiles.has(ticker)) tiles.set(ticker, newTile(ticker, false));
    return tiles.get(ticker);
  };
  for (const [ticker, v] of direct) addTo(instrument(ticker), 'direct', v);
  // Fund tiles live under their own key, so a fund also held as a plain
  // instrument somewhere doesn't merge with it.
  const fundKey = t => `fund:${t}`;
  // A fund is expanded only when it has constituents: then it is replaced by
  // its constituents, which are merged by instrument (NVDA in two funds and held
  // directly is one tile). A fund without constituents stays one tile.
  const expanded = new Set(expandFunds ? [...funds.keys()].filter(f => (fundHoldings?.[f] || []).length) : []);
  for (const [ticker, v] of funds) {
    if (expanded.has(ticker)) {
      const parts = fundHoldings[ticker].map(c => ({ ticker: c.ticker, value_usd: v * (Number(c.weight) || 0) })).filter(p => p.value_usd > 0);
      // the listed weights need not add up to 1 (the cash / other line is not an instrument,
      // a list can run a little over): scale an overshoot down, and what the list does not
      // cover stays a tile of the fund itself, so expanding never changes the total
      const listed = parts.reduce((s, p) => s + p.value_usd, 0);
      const k = listed > v ? v / listed : 1;
      for (const p of parts) addTo(instrument(p.ticker), ticker, p.value_usd * k);
      const rest = v - listed * k;
      if (rest > v * 1e-6) {
        if (!tiles.has(fundKey(ticker))) tiles.set(fundKey(ticker), newTile(ticker, true));
        addTo(tiles.get(fundKey(ticker)), ticker, rest);
      }
    } else {
      tiles.set(fundKey(ticker), newTile(ticker, true));
      addTo(tiles.get(fundKey(ticker)), ticker, v);
    }
  }

  // Several instrument tiles -> one: each member's value is a source under its
  // own ticker (XAU 500, XAUT 300).
  const merge = (key, tickers, extra) => {
    const t = { ticker: key, value_usd: 0, share: 0, sources: [], isFund: false, ...extra };
    for (const m of tickers) {
      const mt = tiles.get(m);
      if (!mt) continue;
      addTo(t, m, mt.value_usd);
      if (!t.instrument_type && mt.instrument_type) t.instrument_type = mt.instrument_type;
      tiles.delete(m);
    }
    tiles.set(`merged:${key}`, t);
    return t;
  };
  if (mergeSavings) {
    for (const group of savingsChains(savingsLinks)) {
      const lastIn = new Map();
      for (const l of savingsLinks) if (group.includes(l.to) && (l.day || '') >= (lastIn.get(l.to) || '')) lastIn.set(l.to, l.day || '');
      const recency = m => savingsPeriods?.[m]?.last ?? lastIn.get(m) ?? '';
      const valueOf = m => tiles.get(m)?.value_usd || 0;
      const latest = [...group].sort((a, b) => (recency(b) > recency(a) ? 1 : recency(b) < recency(a) ? -1 : valueOf(b) - valueOf(a)))[0];
      const members = group.map(m => ({ ticker: m, value_usd: valueOf(m), first: savingsPeriods?.[m]?.first ?? null,
        last: savingsPeriods?.[m]?.last ?? null }));
      merge(latest, group, { isChain: true, members });
    }
  }
  // classOf (ticker -> the company, e.g. its name): one company's share classes as one tile
  // (Alphabet's GOOGL and GOOG), its parts the classes, the biggest one's ticker
  if (classOf) {
    const byCo = new Map();
    for (const [k, t] of tiles) {
      if (k.startsWith('fund:') || k.startsWith('merged:')) continue;
      const co = classOf.get?.(k) ?? classOf[k];
      if (!co) continue;
      if (!byCo.has(co)) byCo.set(co, []);
      byCo.get(co).push(k);
    }
    for (const members of byCo.values()) {
      if (members.length < 2) continue;
      const parts = members.map(m => ({ ticker: m, value_usd: tiles.get(m).value_usd })).sort((a, b) => b.value_usd - a.value_usd);
      const t = { ticker: parts[0].ticker, value_usd: 0, share: 0, sources: [], isFund: false, isMerged: true,
        instrument_type: tiles.get(parts[0].ticker).instrument_type, parts };
      for (const p of parts) { for (const src of tiles.get(p.ticker).sources) addTo(t, src.from, src.value_usd); tiles.delete(p.ticker); }
      tiles.set(`merged:class:${parts[0].ticker}`, t);
    }
  }
  // mergeFunds: the funds of one index (FUND_INDEX_GROUPS) as one tile, its parts the funds
  // (as merged gold's) -- a fund's tile is under 'fund:<ticker>', one held as a plain instrument under its ticker
  if (mergeFunds && !expandFunds) {
    for (const [key, members] of Object.entries(FUND_INDEX_GROUPS)) {
      const parts = members.flatMap(m => [fundKey(m), m].filter(k => tiles.has(k)).map(k => ({ ticker: m, key: k, value_usd: tiles.get(k).value_usd })));
      if (parts.length < 2) continue;
      const t = { ticker: key, value_usd: 0, share: 0, sources: [], isFund: true, isMerged: true, instrument_type: tiles.get(parts[0].key).instrument_type,
        parts: [] };
      for (const p of parts) {
        addTo(t, p.ticker, p.value_usd);
        const same = t.parts.find(x => x.ticker === p.ticker);
        if (same) same.value_usd += p.value_usd; else t.parts.push({ ticker: p.ticker, value_usd: p.value_usd });
        tiles.delete(p.key);
      }
      t.parts.sort((a, b) => b.value_usd - a.value_usd);
      tiles.set(`merged:${key}`, t);
    }
  }
  if (mergeGold && GOLD_TICKERS.some(g => tiles.has(g))) {
    const parts = GOLD_TICKERS.filter(g => tiles.has(g)).map(g => ({ ticker: g, value_usd: tiles.get(g).value_usd }));
    merge('GOLD', GOLD_TICKERS, { isGold: true, parts });
  }
  for (const [coin, staked] of Object.entries(STAKED_COINS)) {
    if (!staked.some(t => tiles.has(t))) continue;
    const members = [coin, ...staked].filter(t => tiles.has(t));
    merge(coin, members, { isStaked: true, parts: members.map(t => ({ ticker: t, value_usd: tiles.get(t).value_usd })) });
  }

  const out = [...tiles.values()].filter(t => t.value_usd > 0).sort((a, b) => b.value_usd - a.value_usd);
  for (const t of out) t.share = share(t.value_usd);
  return out;
}

// The value-weighted change of a merged tile's parts: [{ value_usd, state,
// change }]. A 'nodata' part is left out; none known -> 'nodata'.
function weightedChange(parts) {
  const known = parts.filter(p => p.state !== 'nodata' && p.value_usd > 0);
  const den = known.reduce((s, p) => s + p.value_usd, 0);
  if (!known.length || !(den > 0)) return { state: 'nodata', change: null };
  const change = known.reduce((s, p) => s + p.value_usd * p.change, 0) / den;
  return change === 0 ? { state: 'zero', change: 0 } : { state: 'known', change };
}

// The merged gold tile's price change: its parts' ([{ ticker, value_usd }])
// changes weighted by their value now.
export function goldChange(parts, period, prices, today) {
  return weightedChange(parts.map(p => ({ value_usd: p.value_usd, ...priceChange(p.ticker, period, prices, today) })));
}

// A tile's price change: its own ticker's. A fund is judged by the fund's
// own price only -- never rebuilt from its constituents; the merged gold tile
// by goldChange. (The treemap's colour is tileEarned, not this.)
export function tileChange(tile, period, prices, today) {
  if (tile.parts) return goldChange(tile.parts, period, prices, today);
  return priceChange(tile.ticker, period, prices, today);
}

// ---- Earned / invested: the colour ----
// From the "Invested vs earned" tab's per-asset numbers: the rows of the
// investment_by_asset(p_from, p_to, p_ccy) rpc for p_from = periodStart (for
// 'all': the first day anything was held), p_to = today -- { asset,
// value_start, value_end, put_in, taken_out, income, kind }. Own money in and
// out after the start is put_in / taken_out; a dividend, a coupon, Alfa's
// payout come out of the paper in cash, so the rpc counts them taken out
// (and income) -- they're earned, not own money back. A savings account's or
// deposit's interest and crypto's rewards stay in (income only).
// earned = value_end - value_start - put_in + taken_out (the rpc's earned);
// base = value_start + own money put in less taken out after the start;
// change = earned / base. A paper bought in the period starts at 0 and is
// judged by its own money in; a sale at a profit takes its proceeds off the
// base and keeps the profit in earned. base <= 0 (sold out, nothing put in):
// 'nodata', note 'no invested base'.
const INCOME_STAYS_IN = new Set(['liquid', 'deposit', 'crypto', 'cushion']);
// The rpc's pct is over the capital at work averaged over the days it was held, each put-in /
// taken-out weighted by the time left after it (a dividend or coupon stays in the capital as idle
// cash, and a buy paid from it is no new money; put_in / taken_out still show them as cash moves): the
// colour takes it, so the map and the "Earned by asset" table agree. A row without pct (or with
// none: no capital) is judged by the static base below.
const pctOf = r => (r.pct === null || r.pct === undefined || r.pct === '' || !Number.isFinite(Number(r.pct)) ? null : Number(r.pct));
// the capital behind a row's pct: earned / pct (the rpc's own fallback, value at start + put in, when pct is 0)
const capitalOf = r => {
  const p = pctOf(r), e = Number(r.earned);
  return p && e ? Math.abs(e / p * 100) : (Number(r.value_start) || 0) + (Number(r.put_in) || 0);
};
// The rows with the cushion's money taken out of their capital: the cushion sits idle in the position, so
// what it held is not in the base the earned is over, while the earned stays (cushionOf: asset -> money).
// Its pct is the earned over what is left of the capital.
export function withoutCushion(rows, cushionOf) {
  return (rows || []).map(r => {
    const c = cushionOf.get(String(r.asset).toUpperCase()) || 0;
    if (!c || pctOf(r) === null) return r;
    const cap = capitalOf(r) - c;
    return cap > 0 ? { ...r, pct: Number(r.earned) / cap * 100 } : r;
  });
}
export function earnedRatio(r) {
  if (!r) return { state: 'nodata', change: null, note: 'no value' };
  const n = k => Number(r[k]) || 0;
  const v0 = n('value_start'), v1 = n('value_end'), putIn = n('put_in'), takenOut = n('taken_out');
  if (!v0 && !v1 && !putIn && !takenOut) return { state: 'nodata', change: null, note: 'no value' };
  const pct = pctOf(r);
  if (pct !== null) {
    const earned = v1 - v0 - putIn + takenOut;
    return pct === 0 ? { state: 'zero', change: 0, earned, base: capitalOf(r) } : { state: 'known', change: pct / 100, earned, base: capitalOf(r) };
  }
  const paidOut = INCOME_STAYS_IN.has(r.kind) ? 0 : n('income');
  const earned = v1 - v0 - putIn + takenOut;
  const base = v0 + putIn - (takenOut - paidOut);
  // nothing paid for it (a share given as a dividend): all of what it is worth is earned, 100%
  if (!(base > 0) && !v0 && !putIn && v1 > 0) return { state: 'known', change: 1, earned, base: v1, gift: true };
  if (!(base > 0)) return { state: 'nodata', change: null, note: 'no invested base', earned, base };
  const change = earned / base;
  return change === 0 ? { state: 'zero', change: 0, earned, base } : { state: 'known', change, earned, base };
}

// investment_by_asset's name for a ticker of the capital rows (a blocked
// fund's part is the fund; staked ETH is ETH).
export function assetKey(ticker) {
  const t = String(ticker).toUpperCase();
  if (t === 'TEUR2' || t === 'TUSD2') return t.slice(0, 4);
  if (t === 'STETH' || t === 'WSTETH' || t === 'GG') return 'ETH';
  return t;
}

// A tile's colour value: earnedRatio of its asset's investment_by_asset row.
// A savings chain: its members' rows summed -- the transfers between them
// cancel (the sell in one is the buy in the next) -- and judged as one. The
// merged gold tile: its parts' ratios weighted by their value now (as
// goldChange). assetOf maps a ticker to the rpc's asset where assetKey isn't
// enough (an exchange's stablecoins and Earn are 'USD' there).
export function tileEarned(tile, earnedRows, { assetOf = assetKey, realEstate = null } = {}) {
  // real estate has no purchase/sale history on this tab: its colour is the index change (see reEstateChange)
  if (String(tile.ticker).startsWith('REAL_ESTATE')) return realEstate || earnedRatio(null);
  // cash has no price: dollars are exactly zero; other currencies have no rate history here
  if (tile.ticker === 'CASH USD') return { state: 'zero', change: 0 };
  if (String(tile.ticker).startsWith('CASH ') || /^CUSHION( |$)/.test(String(tile.ticker))) return earnedRatio(null);
  const byAsset = new Map((earnedRows || []).map(r => [String(r.asset).toUpperCase(), r]));
  const rowOf = t => byAsset.get(String(assetOf(t)).toUpperCase());
  if (tile.isChain && tile.members) {
    const got = tile.members.map(m => rowOf(m.ticker)).filter(Boolean);
    if (!got.length) return earnedRatio(null);
    const sum = k => got.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    // the members follow one another with the same money (the sell in one is the buy in the next),
    // so the capital at work is the biggest member's, not their sum
    if (got.every(r => pctOf(r) !== null)) {
      const earned = got.reduce((s, r) => s + (Number(r.value_end) || 0) - (Number(r.value_start) || 0) - (Number(r.put_in) || 0) + (Number(r.taken_out) || 0), 0);
      const cap = Math.max(...got.map(capitalOf));
      if (cap > 0) return earned === 0 ? { state: 'zero', change: 0, earned, base: cap } : { state: 'known', change: earned / cap, earned, base: cap };
    }
    // income stays in a savings product; a paid-out one is taken off per member
    const paidOut = got.reduce((s, r) => s + (INCOME_STAYS_IN.has(r.kind) ? 0 : Number(r.income) || 0), 0);
    return earnedRatio({ value_start: sum('value_start'), value_end: sum('value_end'), put_in: sum('put_in'),
      taken_out: sum('taken_out'), income: paidOut, kind: 'chain' });
  }
  if (tile.parts) {   // merged gold, merged funds of one index
    return weightedChange(tile.parts.map(p => ({ value_usd: p.value_usd, ...earnedRatio(rowOf(p.ticker)) })));
  }
  return earnedRatio(rowOf(tile.ticker));
}

// ---- The colour's three methods (the map's "method" switch) ----
// contrib: contribution to return -- what the tile earned in dollars over the whole portfolio's
//   capital (portfolioCapital): the tiles' contributions add up to the portfolio's return. A
//   dividend is the payer's; what it earns after, in whatever it bought, is that paper's.
// xirr (shown as MWR): money-weighted -- the IRR of the money in and out (a dividend is money back), over the
//   time the asset was held, not made yearly (periodIrr).
// kept: the dividends stay in the capital as idle cash (earnedRatio, the rpc's pct).
export const METHODS = ['contrib', 'xirr', 'kept'];
export const METHOD_LABELS = { contrib: 'contribution', xirr: 'MWR', kept: 'dividends kept' };
const dayDiff = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
const cashOf = r => (r?.cash || []).map(([d, v]) => [String(d).slice(0, 10), Number(v)]);
const known = (change, extra = {}) => (change === 0 ? { state: 'zero', change: 0, ...extra } : { state: 'known', change, ...extra });
const NO = { state: 'nodata', change: null };
const earnedOf = r => (Number(r.value_end) || 0) - (Number(r.value_start) || 0) - (Number(r.put_in) || 0) + (Number(r.taken_out) || 0);

// rows of investment_by_asset as one (a savings chain): money summed, the flows merged by day --
// the transfers between the members cancel
// ---- Expanded funds: each constituent's own position ----
// The funds' rows of investment_by_asset as their constituents' positions: every put-in /
// taken-out of fund F in the period (its cash flows) buys / sells constituent T for the
// money x T's weight in F, at T's own price that day; F's value at the period start x the
// weight, at T's price then, is the position it starts with. The end value is those shares
// at T's price at the end. A constituent held directly too: its own row merged in. No price
// of its own on a day needed: T is unknown (no row) -- never the fund's return in its place,
// nor its direct part alone (the user, 21.11.2026). A fund's residual tile
// (what its list doesn't cover) gets F's row x its share, so nothing is counted twice.
// tiles: aggregate's (expanded); prices: ticker -> [price on days[i]] (USD); returns
// investment_by_asset-like rows (asset, value_start, value_end, put_in, taken_out, income,
// cash, earned, pct) replacing the constituents' and the funds' rows.
export function constituentRows({ tiles, earnedRows, fundHoldings, prices, days, from, to, assetOf = assetKey }) {
  const byAsset = new Map((earnedRows || []).map(r => [String(r.asset).toUpperCase(), r]));
  const rowOf = t => byAsset.get(String(assetOf(t)).toUpperCase());
  const dayIdx = new Map(days.map((d, i) => [d, i]));
  const scaled = (r, k) => ({ value_start: (Number(r.value_start) || 0) * k, value_end: (Number(r.value_end) || 0) * k,
    put_in: (Number(r.put_in) || 0) * k, taken_out: (Number(r.taken_out) || 0) * k, income: (Number(r.income) || 0) * k,
    cash: cashOf(r).map(([d, v]) => [d, v * k]) });
  const finish = (asset, r) => {
    const earned = earnedOf(r), cap = periodCapital(r, from, to);
    return { ...r, asset, kind: 'stock', earned, pct: cap > 0 ? earned / cap * 100 : null };
  };
  // the funds expanded on the map: those with a residual tile or a constituent tile fed by them
  const funds = new Set();
  for (const t of tiles) for (const s of t.sources || []) if (s.from !== 'direct' && (fundHoldings?.[s.from] || []).length) funds.add(s.from);
  const synth = new Map();   // constituent ticker -> rows
  const unknown = new Set();  // constituents without a price of their own on a day needed
  const constituent = (T, F, w) => {
    const R = rowOf(F);
    if (!R || !(w > 0)) return;
    const p = prices?.[T];
    const at = d => (p && dayIdx.has(d) ? Number(p[dayIdx.get(d)]) : NaN);
    const flows = cashOf(R).filter(([d]) => d > from && d <= to);
    const v0 = (Number(R.value_start) || 0) * w;
    const need = [...(v0 > 0 ? [from] : []), ...flows.map(([d]) => d), to];
    let row;
    if (need.every(d => at(d) > 0)) {
      let q = v0 > 0 ? v0 / at(from) : 0;
      const cash = [];
      let putIn = 0, takenOut = 0;
      for (const [d, v] of flows) {
        q = Math.max(0, q + v * w / at(d));
        cash.push([d, v * w]);
        if (v > 0) putIn += v * w; else takenOut -= v * w;
      }
      row = { value_start: v0, value_end: q * at(to), put_in: putIn, taken_out: takenOut, income: 0, cash };
    } else { unknown.add(String(assetOf(T)).toUpperCase()); return; }
    if (!synth.has(T)) synth.set(T, []);
    synth.get(T).push(row);
  };
  for (const F of funds) for (const c of fundHoldings[F]) constituent(c.ticker, F, Number(c.weight) || 0);
  const out = new Map();
  for (const [T, rows] of synth) {
    if (unknown.has(String(assetOf(T)).toUpperCase())) continue;
    const direct = rowOf(T);
    out.set(String(assetOf(T)).toUpperCase(), finish(assetOf(T), mergeRows(direct ? [direct, ...rows] : rows)));
  }
  // a fund's own row: only its residual tile's share of it
  for (const F of funds) {
    const R = rowOf(F);
    if (!R) continue;
    const rest = tiles.filter(t => t.isFund && t.ticker === F).reduce((s, t) => s + t.value_usd, 0);
    const whole = (fundHoldings[F] || []).length ? rest + tiles.reduce((s, t) => s + (t.sources || []).filter(x => x.from === F && !t.isFund).reduce((a, x) => a + x.value_usd, 0), 0) : 0;
    const k = whole > 0 ? rest / whole : 1;
    out.set(String(assetOf(F)).toUpperCase(), finish(assetOf(F), scaled(R, k)));
  }
  return [...(earnedRows || []).filter(r => !out.has(String(r.asset).toUpperCase()) && !unknown.has(String(r.asset).toUpperCase())), ...out.values()];
}

export function mergeRows(rows) {
  const flows = new Map();
  const sum = k => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  for (const r of rows) for (const [d, v] of cashOf(r)) flows.set(d, (flows.get(d) || 0) + v);
  return { value_start: sum('value_start'), value_end: sum('value_end'), put_in: sum('put_in'), taken_out: sum('taken_out'),
    income: sum('income'), cash: [...flows].filter(([, v]) => v !== 0).sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
}

// The capital at work over the period (Modified Dietz): the value at the start plus each flow
// weighted by the share of the period left after it; a dividend is money out of the capital.
// Summed over all rows: the whole portfolio's -- the buy paid with a dividend cancels it.
export function periodCapital(r, from, to) {
  const T = Math.max(dayDiff(from, to), 1);
  return (Number(r.value_start) || 0) + cashOf(r).reduce((s, [d, v]) => s + v * Math.min(Math.max(dayDiff(d, to) / T, 0), 1), 0);
}
export const portfolioCapital = (rows, from, to) => (rows || []).reduce((s, r) => s + periodCapital(r, from, to), 0);

// The IRR of a row's money over the time it was held (from the period start if held then, else its
// first flow; to the period end if still held, else its last flow) -- the return over that time,
// not a year's: the value at the start put in, every flow (-cash: put in is money out of the
// pocket), the value at the end got back.
export function periodIrr(r, from, to) {
  if (!r) return null;
  const v0 = Number(r.value_start) || 0, v1 = Number(r.value_end) || 0, cash = cashOf(r).filter(([, v]) => v !== 0);
  const s = v0 > 0 || !cash.length ? from : cash[0][0];
  const e = v1 > 0 || !cash.length ? to : cash[cash.length - 1][0];
  const T = Math.max(dayDiff(s, e), 1);
  const at = d => Math.min(Math.max(dayDiff(s, d), 0), T) / T;
  const flows = [];
  if (v0 > 0) flows.push([0, -v0]);
  for (const [d, v] of cash) flows.push([at(d), -v]);
  if (v1 > 0) flows.push([1, v1]);
  if (!flows.some(([, v]) => v < 0)) return null;   // nothing put in
  if (!flows.some(([, v]) => v > 0)) return -1;     // nothing back: all lost
  const npv = g => flows.reduce((t, [x, v]) => t + v / Math.pow(1 + g, x), 0);
  let lo = -0.9999, hi = 1;
  while (npv(hi) > 0 && hi < 1e6) hi *= 2;
  let flo = npv(lo);
  if (!Number.isFinite(flo) || flo * npv(hi) > 0) return null;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2, fm = npv(mid);
    if (fm * flo > 0) { lo = mid; flo = fm; } else hi = mid;
  }
  return (lo + hi) / 2;
}

// A tile's value by `method` (not 'kept': that is tileEarned). earnedRows: investment_by_asset's;
// cap: portfolioCapital. A savings chain: contribution and XIRR over its members merged; the merged
// gold tile: contribution summed, the % weighted by the parts' value now.
export function tileMetric(method, tile, { earnedRows, cap = null, from, to, assetOf = assetKey } = {}) {
  const byAsset = new Map((earnedRows || []).map(r => [String(r.asset).toUpperCase(), r]));
  const rowOf = t => byAsset.get(String(assetOf(t)).toUpperCase());
  const one = rows => {
    if (!rows.length) return NO;
    if (method === 'contrib') {
      if (!(cap > 0)) return NO;
      const earned = rows.reduce((s, r) => s + earnedOf(r), 0);
      return known(earned / cap, { unit: 'pp', earned });
    }
    const g = periodIrr(rows.length === 1 ? rows[0] : mergeRows(rows), from, to);
    return g === null ? NO : known(g);
  };
  const members = tile.isChain && tile.members ? tile.members.map(m => m.ticker) : tile.parts ? null : [tile.ticker];
  if (tile.parts) {
    if (method === 'contrib') return one(tile.parts.map(p => rowOf(p.ticker)).filter(Boolean));
    return weightedChange(tile.parts.map(p => ({ value_usd: p.value_usd, ...one([rowOf(p.ticker)].filter(Boolean)) })));
  }
  return one(members.map(rowOf).filter(Boolean));
}
// A tile judged by a bare change (cash in a currency, real estate) as a contribution: what its value
// now gained by that change, over the portfolio's capital.
export function changeAsContribution(e, value, cap) {
  if (e.state === 'nodata' || e.change == null || !(cap > 0)) return NO;
  const earned = value * e.change / (1 + e.change);
  return known(earned / cap, { unit: 'pp', earned });
}

// Real estate colour: the change of the price per m2 in the city's index between the
// period's base month and the latest month. indexRows: [{ month: 'YYYY-MM-DD', price_per_m2 }].
export function reEstateChange(indexRows, period, today) {
  const rows = (indexRows || []).filter(r => Number(r.price_per_m2) > 0).sort((a, b) => (a.month < b.month ? -1 : 1));
  if (!rows.length) return { state: 'nodata', change: null };
  const cur = rows[rows.length - 1].price_per_m2;
  const start = periodStart(period, today);
  const base = start === null ? rows[0] : [...rows].reverse().find(r => r.month <= start);
  if (!base) return { state: 'nodata', change: null };
  const change = cur / base.price_per_m2 - 1;
  return change === 0 ? { state: 'zero', change: 0 } : { state: 'known', change };
}

// ---- Credit-card debt netting: ONE copy, used by the pies (index.html) and the treemap.
// Russian banks' card debt is netted against Russian liquid rows, other cards against
// the rest, in proportion to size. A negative non-credit row is taken as is.
export const RU_ACCOUNTS = new Set(['Sber', 'T-Bank', 'Alfa', 'Ozon Bank', 'Yandex Bank', 'Finuslugi']);
export function isRuInfra(r) {
  return RU_ACCOUNTS.has(r.account) || (r.account === '(unspecified)' && r.infra_region === 'ru');
}
export function netCreditIntoLiquid(rows) {
  const factor = {};
  for (const ru of [true, false]) {
    const group = rows.filter(r => isRuInfra(r) === ru);
    const credit = group.filter(r => r.instrument_type === 'credit').reduce((s, r) => s + r.value_usd, 0);
    const liquid = group.filter(r => r.instrument_type === 'liquid' && r.value_usd > 0).reduce((s, r) => s + r.value_usd, 0);
    factor[ru] = liquid > 0 ? Math.max(0, (liquid + credit) / liquid) : 1;
  }
  return rows.filter(r => r.instrument_type !== 'credit')
    .map(r => (r.instrument_type === 'liquid' && r.value_usd > 0 ? { ...r, value_usd: r.value_usd * factor[isRuInfra(r)] } : r));
}

// ---- Layout: squarified treemap (Bruls, Huizing, van Wijk) ----
// items: [{ value, ... }] -> [{ item, x, y, w, h }] filling the rectangle, each
// item's area proportional to its value (the values are rescaled to the area).
// Largest first; each row is laid along the shorter side while its worst
// aspect ratio doesn't get worse.
export function squarify(items, x, y, w, h) {
  const list = items.filter(i => i.value > 0).sort((a, b) => b.value - a.value);
  const total = list.reduce((s, i) => s + i.value, 0);
  if (!(total > 0) || !(w > 0) || !(h > 0)) return [];
  const k = (w * h) / total;
  const rest = list.map(item => ({ item, area: item.value * k }));
  const out = [];
  const worst = (areas, side) => {
    const s = areas.reduce((a, b) => a + b, 0);
    return Math.max((side * side * Math.max(...areas)) / (s * s), (s * s) / (side * side * Math.min(...areas)));
  };
  let rx = x, ry = y, rw = w, rh = h;
  while (rest.length) {
    const side = Math.min(rw, rh);
    let n = 1, best = worst([rest[0].area], side);
    while (n < rest.length) {
      const r = worst(rest.slice(0, n + 1).map(t => t.area), side);
      if (r > best) break;
      best = r; n++;
    }
    const row = rest.splice(0, n);
    const thick = row.reduce((s, t) => s + t.area, 0) / side;
    if (rw >= rh) {
      let cy = ry;
      for (const t of row) { const hh = t.area / thick; out.push({ item: t.item, x: rx, y: cy, w: thick, h: hh }); cy += hh; }
      rx += thick; rw = Math.max(0, rw - thick);
    } else {
      let cx = rx;
      for (const t of row) { const ww = t.area / thick; out.push({ item: t.item, x: cx, y: ry, w: ww, h: thick }); cx += ww; }
      ry += thick; rh = Math.max(0, rh - thick);
    }
  }
  return out;
}

// ---- Colour ----
export const SATURATE_AT = 0.12;
const NEUTRAL = 'hsl(215, 8%, 34%)';        // exactly zero
const NODATA = 'repeating-linear-gradient(135deg, #1b1f24 0 6px, #14181c 6px 12px)';   // no data: darker, striped
// growth green / fall red, brighter the bigger the change, saturating at +/-12%
// scale: the change that is fully saturated (the largest change on the map now, see wireTreemap)
export function tileColor(state, change, scale = SATURATE_AT) {
  if (state === 'nodata' || change == null) return NODATA;
  if (state === 'zero' || change === 0) return NEUTRAL;
  const t = Math.min(Math.abs(change) / scale, 1);
  return `hsl(${change > 0 ? 135 : 4}, ${40 + 40 * t}%, ${24 + 20 * t}%)`;
}
export const LEGEND_STOPS = [-0.12, -0.08, -0.04, 0, 0.04, 0.08, 0.12];

// The labels' units (the map's "show" field): the method's % / pp, or what was earned in dollars / roubles
export const SHOW_UNITS = ['%', 'usd', 'rub'];
// Money earned, signed: "+$195", "−$0.42" (cents under $10), "+15 600 ₽"
export function formatMoney(v, ccy = 'usd') {
  const a = Math.abs(v);
  const text = ccy === 'rub' ? Math.round(a).toLocaleString('ru-RU') : a < 10 ? a.toFixed(2) : Math.round(a).toLocaleString('en-US');
  const sign = Number(text.replace(/[^\d.]/g, '')) === 0 ? '' : v > 0 ? '+' : '−';
  return ccy === 'rub' ? `${sign}${text} ₽` : `${sign}$${text}`;
}

// unit 'pp': percentage points of the portfolio (a contribution)
export function formatChange(change, unit = '%') {
  const p = change * 100;
  const text = Math.abs(p).toFixed(Math.abs(p) < 0.1 && p !== 0 ? 2 : 1);
  // no sign on a figure that rounds to zero: "−0.00%" is no fall
  const sign = Number(text) === 0 ? '' : p > 0 ? '+' : '−';
  return `${sign}${text}${unit === 'pp' ? ' pp' : '%'}`;
}

// ---- Savings links and periods from the savings trades ----
// trades: [{ ticker, side, quantity, price, trade_date, currency, note }] of the
// SAVINGS: / DEPOSIT: / ВКЛАД: tickers. A sell in one product and a buy of the
// same amount in another, the same day or the next, is the money moving on --
// directly or through the card (the card leg between two savings legs): a link.
// Interest bought into the balance is not a transfer. Each leg is used once.
export function buildSavingsLinks(trades) {
  const amount = t => (Number(t.quantity) || 0) * (Number(t.price) || 1);
  const isInterest = t => /interest|капитализац|процент/i.test(t.note || '');
  const dayNo = d => Date.parse(d) / 86400000;
  const sorted = [...trades].sort((a, b) => (a.trade_date < b.trade_date ? -1 : a.trade_date > b.trade_date ? 1 : 0));
  // a T-Bank deposit is never merged: it stays a tile of its own
  const alone = t => /^DEPOSIT:T-Bank/i.test(t.ticker || '');
  const sells = sorted.filter(t => t.side === 'sell' && !alone(t));
  const buys = sorted.filter(t => t.side === 'buy' && !isInterest(t) && !alone(t));
  const used = new Set(), links = [];
  for (const s of sells) {
    const b = buys.find(x => !used.has(x) && x.ticker !== s.ticker && (x.currency || 'RUB') === (s.currency || 'RUB')
      && Math.abs(amount(x) - amount(s)) < 0.005 && dayNo(x.trade_date) - dayNo(s.trade_date) >= 0
      && dayNo(x.trade_date) - dayNo(s.trade_date) <= 1);
    if (!b) continue;
    used.add(b);
    links.push({ from: s.ticker, to: b.ticker, day: b.trade_date });
  }
  const periods = {};
  for (const t of sorted) {
    const p = periods[t.ticker] || (periods[t.ticker] = { first: t.trade_date, last: t.trade_date });
    if (t.trade_date < p.first) p.first = t.trade_date;
    if (t.trade_date > p.last) p.last = t.trade_date;
  }
  return { links, periods };
}

// Revolut's Flexible Cash Funds are known by ISIN only: a short name for a tile
export const FUND_NAMES = {
  IE000H9J0QX4: 'Revolut USD', IE000AZVL3K0: 'Revolut EUR', IE0002RUHW32: 'Revolut GBP',
};
// the ETFs by what they hold -- when funds are merged or expanded; "as held" shows them by ticker
// (VWRA next to VWCE: their names would be all but the same, the user, 21.11.2026)
export const ETF_NAMES = {
  XSX6: 'STOXX Europe 600', VWRA: 'FTSE All-World (Vanguard, $)', VWCE: 'FTSE All-World (Vanguard, €)',
  CSPX: 'S&P 500 (iShares)', VUAA: 'S&P 500 (Vanguard)',
};

// A savings account's or deposit's short name for its tile (the whole one is in the tooltip):
// "SAVINGS:Ozon Bank RUB" -> "Ozon RUB", "DEPOSIT:Ziraat Bank TRY 34% 23.11.2026" -> "Ziraat TRY 34%"
const SAVINGS_RE = /^(SAVINGS|DEPOSIT|ВКЛАД):/i;
export const savingsName = t => (SAVINGS_RE.test(String(t))
  ? String(t).replace(SAVINGS_RE, '').replace(/ Bank(?= )/, '').replace(/ \d{2}\.\d{2}\.\d{4}$/, '') : null);

// ---- A bond's label (the user, 24.12.2026: the maturity matters most, the issue's number says nothing) ----
// MOEX's name cut to the issuer: "Селигдар 001P-04" -> "Селигдар", "Газпром капитал ООО БО-003Р-20" ->
// "Газпром капитал", "ОФЗ-ПД 26244 15/03/34" (or "SU26244RMFS2", no name) -> "ОФЗ"
export function bondName(name) {
  const text = String(name).trim();
  if (/^(ОФЗ|SU\d{5})/.test(text)) return 'ОФЗ';
  const words = text.replace(/\([^)]*\)/g, ' ').split(/\s+/).filter(w => w && !/^(АО|ПАО|ООО|МКПАО|ОК|ХК|СФО)$/i.test(w));
  const series = words.findIndex((w, i) => i > 0 && /^(\d|П?БО([\s\d-]|$)|обб)/i.test(w));
  return (series > 0 ? words.slice(0, series) : words).join(' ') || text;
}
export const BOND_MARK = '🏛️';
// A name too long for its tile, shorter and shorter: whole words off its end ("Samsung Electronics" -> "Samsung", never
// "Samsung Elec…": the user, 24.12.2026), a dangling "of" / "&" with them; only a single long word is cut by letters
function shorterNames(name) {
  const words = name.split(' '), out = [];
  for (let n = words.length - 1; n > 0; n--) {
    const cut = words.slice(0, n).join(' ').replace(/( (of|the|and|&|-|и))+$/i, '');
    if (!out.includes(cut)) out.push(cut);
  }
  return { byWords: out, byLetters: Array.from({ length: Math.max(0, words[0].length - 4) }, (_, i) => `${words[0].slice(0, words[0].length - 1 - i)}…`) };
}
// What fits a bond's tile of w x h: { lines, bold: how many of them are the heading, size } or null. "Селигдар 2028",
// or the year on a line of its own, in a smaller type, whole words off the issuer; the mark goes with it, after the
// figure or below it. No room for the name -- the mark in its place ("🏛️ 2028" and the figure), then the year and the
// mark, then the mark alone (the user, 24.12.2026). width(text, bold, size) measures.
export function bondLabel(name, year, figure, w, h, width) {
  const issuer = bondName(name), sizes = [12, 11, 10, 9];
  const heads = n => (year ? [[`${n} ${year}`], [n, year]] : [[n]]);
  const tails = [[`${figure} ${BOND_MARK}`], [figure, BOND_MARK]];
  const tries = [];   // [heading lines, the other lines, size]
  for (const n of [issuer, ...shorterNames(issuer).byWords]) for (const size of sizes) for (const head of heads(n)) for (const rest of tails) tries.push([head, rest, size]);
  for (const size of sizes) tries.push([[year ? `${BOND_MARK} ${year}` : BOND_MARK], [figure], size]);
  if (year) for (const size of sizes) tries.push([[BOND_MARK, year], [figure], size]);
  if (year) for (const size of sizes) tries.push([[`${BOND_MARK} ${year}`], [], size], [[BOND_MARK, year], [], size]);
  for (const size of sizes) tries.push([[BOND_MARK], [], size]);
  for (const [head, rest, size] of tries) {
    const pad = size === 12 ? 2 * MIN_PAD + 2 : 6;
    const need = Math.max(...head.map(t => width(t, true, size)), ...rest.map(t => width(t, false, size))) + pad;
    if (w >= need && h >= (head.length + rest.length) * (size + 3) + pad - 2) return { lines: [...head, ...rest], bold: head.length, size };
  }
  return null;
}
// Any other tile's label (the user, 24.12.2026): the name and the figure, in a smaller type where they don't fit at
// 12px; then the name cut short; null when nothing fits. The same shape as bondLabel's.
export function tileLabel(name, figure, w, h, width) {
  const tryOne = (n, size) => {
    const pad = size === 12 ? 2 * MIN_PAD + 2 : 6;
    return w >= Math.max(width(n, true, size), width(figure, false, size)) + pad && h >= 2 * (size + 3) + pad - 2
      ? { lines: [n, figure], bold: 1, size } : null;
  };
  const { byWords, byLetters } = shorterNames(name);
  for (const n of [name, ...byWords]) for (const size of [12, 11, 10, 9]) { const got = tryOne(n, size); if (got) return got; }
  for (const n of byLetters) for (const size of [10, 9]) { const got = tryOne(n, size); if (got) return got; }
  return null;
}

// ---- Drawing ----
const MIN_PAD = 5, LINE = 15;
let measureCtx;
function textWidth(text, bold, size = 12) {
  try {
    measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
    measureCtx.font = `${bold ? 'bold ' : ''}${size}px system-ui, sans-serif`;
    return measureCtx.measureText(text).width;
  } catch { return text.length * (bold ? 8 : 7) * size / 12; }
}
const usd = v => `$${Math.round(v).toLocaleString('en-US')}`;
// a value kept in dollars, in the map's currency (money.base, money.perUsd: roubles at today's rate)
const worth = (v, money) => (money?.base === 'rub' ? `${Math.round(v * money.perUsd).toLocaleString('ru-RU')} ₽` : usd(v));

// The tooltip's lines of a tile: ticker, value, share, change, and how it is
// held. A tile with no data says only that.
function tooltipLines(tile, e, name = tile.ticker, money = { ccy: 'usd', rate: 1 }) {
  // a numbered share (2330): its name only, the number tells nothing
  const head = name === tile.ticker || /^\d+[A-Z]?$|^[A-Z]{2}[A-Z0-9]{9}\d$/.test(String(tile.ticker)) ? [name] : [name, tile.ticker];
  const fmt = x => (x.state === 'nodata' || x.change == null ? '—' : formatChange(x.change, x.unit));
  // e.all: the tile by every method, the one shown marked
  if (e.all) {
    const lines = [...head, `value ${worth(tile.value_usd, money)}`, `share ${(tile.share * 100).toFixed(2)}%`];
    const earned = e.all.contrib?.earned;
    if (earned != null) lines.push(`earned ${formatMoney(earned * money.rate, money.ccy)}`);
    for (const m of METHODS) if (e.all[m]) lines.push(`${m === e.method ? '▸ ' : ''}${METHOD_LABELS[m]} ${fmt(e.all[m])}`);
    pushSources(tile, lines, money);
    return lines;
  }
  if (e.state === 'nodata') return [...head, 'no price history'];
  const lines = [...head, `value ${worth(tile.value_usd, money)}`, `share ${(tile.share * 100).toFixed(2)}%`,
    `change ${e.state === 'zero' ? '0.0%' : formatChange(e.change)}`];
  pushSources(tile, lines, money);
  return lines;
}
function pushSources(tile, lines, money) {
  if (tile.parts) lines.push(tile.parts.map(p => `${p.ticker} ${worth(p.value_usd, money)}`).join(', '));
  else if (tile.isChain && tile.members) lines.push('merged savings');
  else if (tile.sources.length > 1 || tile.sources.some(s => s.from !== 'direct')) {
    lines.push(tile.sources.map(s => `${s.from === 'direct' ? 'direct' : s.from} ${worth(s.value_usd, money)}`).join(', '));
  }
  return lines;
}

// Draws the tiles into `container`: tiles from aggregate(), earned(tile) -> the
// colour state { state, change } of tileEarned. Flat; no children.
// The grey group of small tiles in the bottom-right corner, its area its share of the box: a square
// of the box's proportions (side sqrt(share)), the big tiles fill what is left -- the band above it
// and the strip to its left -- each share of them going to a part by its area. Without a group, the
// plain squarify over the box.
export function cornerLayout(items, group, W, H) {
  if (!group) return squarify(items, 0, 0, W, H);
  const f = Math.sqrt(group.value), gw = W * f, gh = H * f, top = H - gh;
  const total = items.reduce((s, i) => s + i.value, 0);
  const topArea = W * top, leftArea = (W - gw) * gh;
  // the big ones fill the band above the corner first, in order of size, then the strip beside it
  const topItems = [], leftItems = [];
  let acc = 0;
  for (const i of [...items].sort((a, b) => b.value - a.value)) {
    if (acc < total * topArea / (topArea + leftArea)) { topItems.push(i); acc += i.value; } else leftItems.push(i);
  }
  return [
    ...squarify(topItems, 0, 0, W, top),
    ...squarify(leftItems, 0, top, W - gw, gh),
    { item: group, x: W - gw, y: top, w: gw, h: gh },
  ];
}

export function drawTreemap(container, tiles, earned, opts = {}) {
  // money: { ccy: 'usd' | 'rub', rate: per unit of the map's currency, label: the label says what was earned,
  // not the %; base: the map's currency, perUsd: it per dollar today (the values are kept in dollars) }
  const { tip, group = false, depth = 0, scale = SATURATE_AT, names = {}, bondEnds = {}, money = { ccy: 'usd', rate: 1, label: false } } = opts;
  // values are cents: a tile under one cent is dust (e.g. a stablecoin fraction), not drawn
  tiles = tiles.map(t => ({ ...t, value_usd: Math.round(t.value_usd * 100) / 100 })).filter(t => t.value_usd >= 0.01);
  container.textContent = '';
  const W = container.clientWidth, H = container.clientHeight;
  if (!(W > 0) || !(H > 0)) return;
  // tiles under 0.1% of the portfolio are too thin to read: they go into one grey tile in the corner
  const SMALL = 0.001;
  const small = group ? tiles.filter(t => t.share < SMALL) : [], big = tiles.filter(t => !group || t.share >= SMALL);
  // every tile gets at least MIN_AREA px² in the layout, so a one-cent tile is visible; the floor
  // takes a fraction of a percent of the box, so the big tiles keep their size
  const MIN_AREA = 4, minShare = MIN_AREA / (W * H);
  const items = big.map(t => ({ value: Math.max(t.share, minShare), tile: t }));
  if (small.length) {
    const groupShare = small.reduce((s, t) => s + t.share, 0);
    items.push({ value: groupShare, tile: { ticker: `${small.length} small`, share: groupShare, value_usd: small.reduce((s, t) => s + t.value_usd, 0), isGroup: true, members: small } });
  }
  // the thin end of a layout can run a hair past the box: every tile is clipped to the box
  const groupItem = items.find(i => i.tile.isGroup);
  const rects = cornerLayout(items.filter(i => i !== groupItem), groupItem, W, H).map(r => {
    const x0 = Math.max(0, Math.min(W, r.x)), y0 = Math.max(0, Math.min(H, r.y));
    const x1 = Math.max(0, Math.min(W, r.x + r.w)), y1 = Math.max(0, Math.min(H, r.y + r.h));
    return { ...r, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }).filter(r => r.w > 0 && r.h > 0);
  const frag = document.createDocumentFragment();
  for (const r of rects) {
    const tile = r.item.tile;
    let e = tile.isGroup ? { state: 'group' } : earned(tile);
    // a change that shows as 0.00% is no change: no colour of a fall or a rise
    if (e.state === 'known' && Math.abs(e.change) < 0.00005) e = { ...e, state: 'zero', change: 0 };
    const name = names[tile.ticker] || savingsName(tile.ticker) || tile.ticker;
    let labelPad = MIN_PAD - 1;
    const el = document.createElement('div');
    el.className = 'lt-tile';
    // the outline is an inset shadow and the padding comes only with a label: a border or padding
    // would force a tile to at least 10px, so thin tiles stuck out of the box
    Object.assign(el.style, { position: 'absolute', boxSizing: 'border-box', overflow: 'hidden', boxShadow: 'inset 0 0 0 1px #0d1117',
      // positions in percent of the box, so the tiles fill it whatever its size is when drawn
      left: `${(r.x / W) * 100}%`, top: `${(r.y / H) * 100}%`, width: `${(r.w / W) * 100}%`, height: `${(r.h / H) * 100}%`,
      background: tile.isGroup ? '#2a2f36' : tileColor(e.state, e.change, scale),
      color: '#fff', padding: '0px', lineHeight: `${LINE}px`, fontSize: '12px', cursor: 'default' });
    if (tile.isGroup) {
      if (r.w >= textWidth(tile.ticker, true) + 2 * MIN_PAD + 2 && r.h >= LINE + 2 * MIN_PAD) {
        const a = document.createElement('div');
        a.style.cssText = 'font-weight:bold;white-space:nowrap;overflow:hidden';
        a.textContent = tile.ticker; el.append(a);
      }
    } else if (e.state === 'nodata') {
      // no price: no change to show, but a big tile still names its instrument; the cushion shows its money
      const held = /^CUSHION( |$)/.test(String(tile.ticker)) ? worth(tile.value_usd, money) : null;
      const fitW = Math.max(textWidth(name, true), held ? textWidth(held, false) : 0) + 2 * MIN_PAD + 2;
      if (r.w >= fitW && r.h >= (held ? 2 : 1) * LINE + 2 * MIN_PAD) {
        const a = document.createElement('div');
        a.style.cssText = 'font-weight:bold;white-space:nowrap;overflow:hidden';
        a.textContent = name; el.append(a);
        if (held) {
          const b = document.createElement('div');
          b.style.cssText = 'white-space:nowrap;overflow:hidden';
          b.textContent = held; el.append(b);
        }
      }
    } else {
      const earnedUsd = e.all?.contrib?.earned;
      const change = money.label && earnedUsd != null ? formatMoney(earnedUsd * money.rate, money.ccy)
        : e.state === 'zero' ? (e.unit === 'pp' ? '0.0 pp' : '0.0%') : formatChange(e.change, e.unit);
      const label = tile.instrument_type === 'bond' && !tile.parts
        ? bondLabel(name, bondEnds[tile.ticker]?.mat?.slice(0, 4), change, r.w, r.h, textWidth) : tileLabel(name, change, r.w, r.h, textWidth);
      if (label) {
        Object.assign(el.style, { fontSize: `${label.size}px`, lineHeight: `${label.size + 3}px` });
        labelPad = label.size === 12 ? MIN_PAD - 1 : 2;
        label.lines.forEach((text, i) => {
          const d = document.createElement('div');
          d.style.cssText = `${i < label.bold ? 'font-weight:bold;' : ''}white-space:nowrap;overflow:hidden`;
          d.textContent = text; el.append(d);
        });
      // a savings tile too narrow even for its short name: its figure alone
      } else if (savingsName(tile.ticker) && r.w >= textWidth(change, false) + 2 * MIN_PAD + 2 && r.h >= LINE + 2 * MIN_PAD) {
        const b = document.createElement('div');
        b.style.cssText = 'white-space:nowrap;overflow:hidden';
        b.textContent = change; el.append(b);
      }
    }
    if (el.childNodes.length) el.style.padding = `${labelPad}px`;
    // a tile's click: its price chart (the page's; not a group of small ones)
    if (opts.onTileClick && !tile.isGroup && opts.onTileClick(tile, name, true)) {
      el.style.cursor = 'pointer';
      el.addEventListener('click', () => { if (tip) tip.style.display = 'none'; opts.onTileClick(tile, name); });
    }
    if (tip) {
      const lines = tile.isGroup ? [`${tile.members.length} small positions`, ...tile.members.map(m => `${m.ticker} ${(m.share * 100).toFixed(2)}%`)] : tooltipLines(tile, e, name, money);
      const ends = bondEnds[tile.ticker], dmy = d => d.split('-').reverse().join('.');
      if (ends?.mat) lines.splice(1, 0, `matures ${dmy(ends.mat)}${ends.offer && ends.offer >= new Date().toISOString().slice(0, 10) ? ` · offer ${dmy(ends.offer)}` : ''}`);
      el.addEventListener('mousemove', ev => {
        tip.textContent = '';
        lines.forEach((l, i) => { const d = document.createElement('div'); if (i === 0) d.style.fontWeight = 'bold'; d.textContent = l; tip.append(d); });
        tip.style.display = 'block';
        const box = container.getBoundingClientRect();
        let x = ev.clientX - box.left + 14, y = ev.clientY - box.top + 14;
        if (x + tip.offsetWidth > box.width) x = Math.max(0, ev.clientX - box.left - tip.offsetWidth - 14);
        if (y + tip.offsetHeight > box.height) y = Math.max(0, ev.clientY - box.top - tip.offsetHeight - 14);
        tip.style.left = `${x}px`; tip.style.top = `${y}px`;
      });
      el.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
    }
    frag.append(el);
  }
  container.append(frag);
  // the page can change the box after the layout was measured (a scrollbar appearing): if the
  // box is not the size the tiles were laid out for, lay them out again for the real size
  if (depth < 3) {
    requestAnimationFrame(() => {
      if (container.clientWidth !== W || container.clientHeight !== H) drawTreemap(container, tiles, earned, { ...opts, depth: depth + 1 });
    });
  }
}

export function drawLegend(el, scale = SATURATE_AT, unit = '%') {
  el.textContent = '';
  // the scale's ticks: the same fractions of the saturation point as LEGEND_STOPS of 12%
  const ticks = LEGEND_STOPS.map(s => s * scale / SATURATE_AT);
  const stops = ticks.map((s, i) => `${tileColor(s === 0 ? 'zero' : 'known', s, scale)} ${(i / (ticks.length - 1) * 100).toFixed(1)}%`);
  const bar = document.createElement('div');
  bar.style.cssText = `height:10px;border-radius:3px;background:linear-gradient(90deg, ${stops.join(', ')})`;
  const labels = document.createElement('div');
  labels.style.cssText = 'display:flex;justify-content:space-between;font-size:0.72rem;color:#6a7381;margin-top:2px';
  for (const s of ticks) {
    const sp = document.createElement('span');
    sp.textContent = s === 0 ? (unit === 'pp' ? '0 pp' : '0%') : formatChange(s, unit);
    labels.append(sp);
  }
  const swatch = (bg, text) => {
    const s = document.createElement('span');
    s.style.cssText = 'display:inline-flex;align-items:center;gap:4px;margin-right:12px';
    const i = document.createElement('i');
    i.style.cssText = `width:12px;height:12px;border-radius:2px;background:${bg};display:inline-block;border:1px solid #1e2830`;
    s.append(i, text);
    return s;
  };
  const extra = document.createElement('div');
  extra.style.cssText = 'font-size:0.72rem;color:#6a7381;margin-top:6px';
  extra.append(swatch(NEUTRAL, 'no change'), swatch(NODATA, 'no data'));
  el.append(bar, labels, extra);
}

// ---- Wiring (runs only in the page: the container is there) ----
// Reuses the page's own loaders (index.html's classic script globals): the pies'
// rows (mpLoadPortfolioBase, mpSplitFundsCash, mpWithCushion), mpFetchAll,
// the Supabase client `sb`, and investment_by_asset for the colour. A period
// switch fetches that period's earned rows once (cached); the checkboxes only
// redraw from what is loaded.
// A currency's change against the dollar from one day to another: fx is a Map of currency ->
// [[day, usd_per_unit]] ascending (fx_history). Each day takes the last rate on or before it.
export function fxChange(fx, currency, from, to) {
  const series = fx?.get(currency);
  if (!series) return null;
  const on = d => { let v = null; for (const [day, k] of series) { if (day > d) break; v = k; } return v; };
  const a = on(from), b = on(to);
  return a && b ? b / a - 1 : null;
}
// A currency's change over the period against the map's own currency (base 'usd' / 'rub'): null -- no rate
export function cashChange(fx, currency, from, to, base = 'usd') {
  if (currency === base.toUpperCase()) return 0;
  const own = currency === 'USD' ? 0 : fxChange(fx, currency, from, to);
  if (base !== 'rub') return own;
  const rub = fxChange(fx, 'RUB', from, to);
  return own === null || rub === null ? null : (1 + own) / (1 + rub) - 1;
}
// The flat's change in the map's currency: its index is in roubles, so in dollars the rouble's change is in it too
export function realEstateIn(e, fx, from, to, base = 'usd') {
  if (base === 'rub' || e.change == null) return e;
  const rub = fxChange(fx, 'RUB', from, to);
  if (rub === null) return { state: 'nodata', change: null };
  const change = (1 + e.change) * (1 + rub) - 1;
  return change === 0 ? { state: 'zero', change: 0 } : { state: 'known', change };
}
// The constituents' prices (dollars, one per day of `days`) in roubles, each at its own day's rate
// (rates: [[day, usd_per_unit]] ascending); a day before the first rate: null
export function pricesInRub(prices, days, rates) {
  const k = days.map(d => { let v = null; for (const [day, u] of rates) { if (day > d) break; v = u; } return v > 0 ? 1 / v : null; });
  return Object.fromEntries(Object.entries(prices).map(([t, ps]) => [t, (ps || []).map((p, i) => (p == null || k[i] == null ? null : Number(p) * k[i]))]));
}

function wireTreemap() {
  const $ = id => document.getElementById(id);
  const box = $('lt_treemap');
  if (!box) return;
  const tip = $('lt_tip'), status = $('lt_status');
  const g = name => (typeof window[name] === 'function' ? window[name] : null);
  let data = null, loading = null, run = 0;
  const earnedCache = new Map();
  const bondEnds = {};   // a bond -> { mat, offer }
  const earnedSnap = new Map();   // the snapshot's periods (migration ...267)
  let period = '1d';
  let method = 'contrib';
  try { const v = localStorage.getItem('lt_method'); if (METHODS.includes(v)) method = v; } catch { /* no storage */ }
  if ($('lt_method')) $('lt_method').value = method;
  // what a tile's label says: the method's % / pp, or what it earned in dollars or roubles
  let showIn = '%';
  try { const v = localStorage.getItem('lt_show'); if (SHOW_UNITS.includes(v)) showIn = v; } catch { /* no storage */ }
  if ($('lt_show')) $('lt_show').value = showIn;
  // the currency the whole map is counted in (the user, 24.12.2026): what was earned, the %, the colours
  let ccyIn = 'usd';
  try { if (localStorage.getItem('lt_ccy') === 'rub') ccyIn = 'rub'; } catch { /* no storage */ }
  if ($('lt_ccy')) $('lt_ccy').value = ccyIn;
  const today = () => new Date().toISOString().slice(0, 10);

  // the constituents' company (its name: share classes of one company merge) and the name as written
  // (a numbered share, 2330, is shown by it: TSMC), from [fund, ticker, weight %, name] rows
  function holdingsOf(list) {
    const companyOf = new Map(), nameOf = new Map(), fundHoldings = {};
    for (const [fund, t, weight, name] of list) {
      if (name) {
        // the company: France's loyalty shares ("L'OREAL SA - PF - 2028") are its ordinary ones
        companyOf.set(t, String(name).trim().toLowerCase().replace(/\s-\spf\s-\s\d{4}$/, '').replace(/\s+eur[\d.]+.*$/, '').replace(/\s*\(.*$/, '')
          .replace(/\s+(sa|se|nv|ag|plc)$/, '').replace(/^rio tinto ltd$/, 'rio tinto'));   // a dual-listed group: plc and Ltd, one
        nameOf.set(t, String(name).trim());
      }
      (fundHoldings[fund] = fundHoldings[fund] || []).push({ ticker: t, weight: Number(weight) / 100 });
    }
    return { fundHoldings, companyOf, nameOf };
  }

  // the rows the map draws: the portfolio's (the page's own, loaded once for all its tabs)
  async function portfolioRows(frozen) {
    // eslint-disable-next-line no-undef
    const base = await mpLoadPortfolioBase();
    // eslint-disable-next-line no-undef
    return [...await mpSplitFundsCash(base.data), ...base.cashRows, ...base.realEstateRows]
      .filter(r => r.value_usd !== null && !frozen.has(String(r.ticker || '').toUpperCase()));
  }

  // everything else at once, built by the capital refresh when the prices or the deals change
  // (treemap_snapshots, migration ...267); none yet -- the old way, piece by piece
  async function loadData() {
    // eslint-disable-next-line no-undef
    const { data: snap } = await sb.from('treemap_snapshots').select('built_on, data').maybeSingle();
    if (!snap?.data) return loadDataLive();
    const d = snap.data;
    const frozen = new Set((d.frozen || []).map(t => String(t).toUpperCase()));
    const { links, periods } = buildSavingsLinks(d.savings || []);
    const fx = new Map(Object.entries(d.fx || {}).map(([c, pts]) => [c, pts.map(([day, k]) => [day, Number(k)])]));
    // the periods' earnings: good for today only (their first days are counted back from it)
    if (snap.built_on === today()) for (const [p, e] of Object.entries(d.earned || {})) earnedSnap.set(p, e);
    return { rows: await portfolioRows(frozen), frozen, ...holdingsOf(d.holdings || []), savingsLinks: links, savingsPeriods: periods,
      firstDay: d.first_day || '2000-01-01', reIndex: d.re_index || [], fx };
  }

  async function loadDataLive() {
    // eslint-disable-next-line no-undef
    const base = await mpLoadPortfolioBase();
    // eslint-disable-next-line no-undef
    // blocked securities (price_freezes) are left out: nothing can be done with them, and their
    // loss from the freeze would swamp every period that covers it
    // eslint-disable-next-line no-undef
    const { data: frz, error: frzErr } = await sb.from('price_freezes').select('ticker');
    if (frzErr) throw new Error(frzErr.message);
    const frozen = new Set((frz || []).map(r => String(r.ticker).toUpperCase()));
    const rows = [...await mpSplitFundsCash(base.data), ...base.cashRows, ...base.realEstateRows]
      .filter(r => r.value_usd !== null && !frozen.has(String(r.ticker || '').toUpperCase()));
    // fund constituents: weight as a fraction, the market_prices ticker where the security has one
    // eslint-disable-next-line no-undef
    const fh = await mpFetchAll(() => sb.from('fund_holdings').select('fund, security_id, weight').order('fund').order('security_id'));
    const ids = [...new Set(fh.map(r => r.security_id))].filter(id => id !== 'OTHER');
    const sec = new Map();
    const companyOf = new Map();   // a constituent's company (its name): share classes of one company merge
    const nameOf = new Map();      // its name as written: a numbered share (2330) is shown by it (TSMC)
    for (let i = 0; i < ids.length; i += 200) {
      // eslint-disable-next-line no-undef
      const { data: s, error } = await sb.from('securities').select('id, ticker, market_ticker, name').in('id', ids.slice(i, i + 200));
      if (error) throw new Error(error.message);
      for (const r of s) {
        sec.set(r.id, r.market_ticker || r.ticker);
        if (r.name) {
          // the company: France's loyalty shares ("L'OREAL SA - PF - 2028") are its ordinary ones
          companyOf.set(r.market_ticker || r.ticker, String(r.name).trim().toLowerCase().replace(/\s-\spf\s-\s\d{4}$/, '').replace(/\s+eur[\d.]+.*$/, '').replace(/\s*\(.*$/, '')
            .replace(/\s+(sa|se|nv|ag|plc)$/, '').replace(/^rio tinto ltd$/, 'rio tinto'));   // a dual-listed group: plc and Ltd, one
          nameOf.set(r.market_ticker || r.ticker, String(r.name).trim());
        }
      }
    }
    const fundHoldings = {};
    for (const r of fh) {
      const t = sec.get(r.security_id);
      if (!t) continue;
      (fundHoldings[r.fund] = fundHoldings[r.fund] || []).push({ ticker: t, weight: Number(r.weight) / 100 });
    }
    // eslint-disable-next-line no-undef
    const savings = await mpFetchAll(() => sb.from('trades').select('ticker, side, quantity, price, trade_date, currency, note, id')
      .or('ticker.like.SAVINGS:%,ticker.like.DEPOSIT:%,ticker.like.ВКЛАД:%').in('side', ['buy', 'sell']).order('trade_date').order('id'));
    const { links, periods } = buildSavingsLinks(savings);
    // 'all': counted from the first purchase in the trades table
    // eslint-disable-next-line no-undef
    const { data: first } = await sb.from('trades').select('trade_date').eq('side', 'buy').order('trade_date').limit(1);
    // eslint-disable-next-line no-undef
    const { data: reIndex } = await sb.from('real_estate_index').select('month, price_per_m2').eq('city', 'nizhny_novgorod').order('month');
    // the rates of the currencies held in cash (fx_history, the page's rates): their change is the cash tile's colour
    // (and the rouble's always: the labels in roubles)
    const ccys = [...new Set([...rows.map(r => r.currency), 'RUB'].filter(c => c && c !== 'USD'))];
    const fx = new Map();
    if (ccys.length) {
      // eslint-disable-next-line no-undef
      const fxRows = await mpFetchAll(() => sb.from('fx_history').select('currency, day, usd_per_unit').in('currency', ccys).order('day'));
      for (const r of fxRows) {
        if (!fx.has(r.currency)) fx.set(r.currency, []);
        fx.get(r.currency).push([r.day, Number(r.usd_per_unit)]);
      }
    }
    return { rows, frozen, fundHoldings, companyOf, nameOf, savingsLinks: links, savingsPeriods: periods, firstDay: first?.[0]?.trade_date || '2000-01-01', reIndex: reIndex || [], fx };
  }

  // ccy: the map's currency; the snapshot has dollars only. In roubles every put-in and taken-out is at its own day's rate
  async function earnedFor(p, ccy) {
    const key = `${p}|${ccy}`;
    if (!earnedCache.has(key)) {
      const from = periodStart(p, today()) ?? data.firstDay;
      const snapped = ccy === 'usd' ? earnedSnap.get(p) : null;
      if (snapped && snapped.from === from) {
        earnedCache.set(key, snapped.rows.filter(r => !data.frozen.has(String(r.asset).toUpperCase())));
        return earnedCache.get(key);
      }
      // eslint-disable-next-line no-undef
      const { data: rows, error } = await sb.rpc('investment_by_asset', { p_from: from, p_to: today(), p_ccy: ccy.toUpperCase() });
      if (error) throw new Error(error.message);
      earnedCache.set(key, rows.filter(r => !data.frozen.has(String(r.asset).toUpperCase())));
    }
    return earnedCache.get(key);
  }

  // stablecoins are dollars (the page's SNOWBALL_STABLECOINS); anything else by assetKey
  const stable = typeof SNOWBALL_STABLECOINS !== 'undefined' ? SNOWBALL_STABLECOINS : new Set();
  const assetOf = t => (stable.has(String(t).toUpperCase()) ? 'USD' : assetKey(t));

  // the last drawn tiles are redrawn whenever the box changes size (a page scrollbar appearing
  // changed its width after the layout was done: the tiles ran 10px past the box)
  let last = null;
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => { if (last) drawTreemap(box, ...last); }).observe(box);
  }
  // the constituents' prices on the days the expanded colour needs (prices_on, migration ...221), cached by the days
  const priceCache = new Map();
  let rubRates = null;   // the rouble's whole rate history: the constituents' prices in roubles
  async function expandedRows(tiles, rowsIn, from, assetOfT, ccy) {
    const to = today();
    const funds = new Set();
    for (const t of tiles) for (const s of t.sources || []) if (s.from !== 'direct' && (data.fundHoldings?.[s.from] || []).length) funds.add(s.from);
    const byAsset = new Map(rowsIn.map(r => [String(r.asset).toUpperCase(), r]));
    const days = [...new Set([from, to, ...[...funds].flatMap(F => (byAsset.get(String(assetOfT(F)).toUpperCase())?.cash || [])
      .map(([d]) => String(d).slice(0, 10)).filter(d => d > from && d <= to))])].sort();
    const tickers = [...new Set([...funds].flatMap(F => data.fundHoldings[F].map(c => c.ticker)))];
    const key = `${days.join(',')}|${tickers.length}`;
    if (!priceCache.has(key)) {
      const prices = {};
      for (let i = 0; i < tickers.length; i += 400) {
        // eslint-disable-next-line no-undef
        const { data: rows, error } = await sb.rpc('prices_on', { p_tickers: tickers.slice(i, i + 400), p_days: days }).range(0, 999);
        if (error) throw new Error(error.message);
        for (const r of rows || []) prices[r.ticker] = r.prices;
      }
      priceCache.set(key, prices);
    }
    let prices = priceCache.get(key);
    if (ccy === 'rub') {
      // eslint-disable-next-line no-undef
      rubRates = rubRates || (await mpFetchAll(() => sb.from('fx_history').select('day, usd_per_unit').eq('currency', 'RUB').order('day'))).map(r => [r.day, Number(r.usd_per_unit)]);
      prices = pricesInRub(prices, days, rubRates);
    }
    return constituentRows({ tiles, earnedRows: rowsIn, fundHoldings: data.fundHoldings, prices, days, from, to, assetOf: assetOfT });
  }

  async function redraw() {
    const my = ++run;
    status.textContent = 'Loading…';
    try {
      if (!data) data = await (loading = loading || loadData());
      // the map's currency; roubles at today's rate (the latest in fx_history), none -- dollars
      const rub = data.fx.get('RUB');
      const rubPerUsd = rub?.length && rub[rub.length - 1][1] > 0 ? 1 / rub[rub.length - 1][1] : null;
      const base = ccyIn === 'rub' && rubPerUsd ? 'rub' : 'usd', perUsd = base === 'rub' ? rubPerUsd : 1;
      const earnedRows = await earnedFor(period, base);
      if (my !== run) return;
      // the cushion: 'merged' -- one tile, the money moved out of its accounts into it; 'accounts' -- the rows
      // as they are, the cushion not drawn; 'total' -- the cushion moved out of its accounts and computed, but
      // neither drawn nor in the total
      const cushionMode = $('lt_cushion').value;
      const cushion = cushionMode === 'merged';
      let rows = data.rows;
      // the cushion's money per asset, taken out of the asset's capital below (its earnings stay)
      const cushionOf = new Map();
      // the day-to-day money (mpWithCushion's 'spending', 27.11.2026) the same three ways, out of the
      // total by default; its money, like the cushion's, idle -- out of its asset's capital
      const spendingMode = $('lt_spending').value;
      if ((cushionMode !== 'accounts' || spendingMode !== 'accounts') && g('mpWithCushion')) {
        if (g('mpCushionEnsure')) await window.mpCushionEnsure().catch(() => {});
        rows = [...window.mpWithCushion(rows.filter(r => r.account !== 'real estate'), { cushion: cushionMode !== 'accounts', spending: spendingMode !== 'accounts' }),
          ...rows.filter(r => r.account === 'real estate')];
        for (const r of rows) if (r.instrument_type === 'cushion' || r.instrument_type === 'spending') cushionOf.set(assetKey(r.ticker), (cushionOf.get(assetKey(r.ticker)) || 0) + Number(r.value_usd) * perUsd);
        rows = rows.map(r => (r.instrument_type === 'cushion' ? { ...r, ticker: 'CUSHION' } : r.instrument_type === 'spending' ? { ...r, ticker: 'SPENDING' } : r));
        if (spendingMode === 'total') rows = rows.filter(r => r.instrument_type !== 'spending');
      }
      // 'total': the cash in the currencies is out of the total with the cushion (not drawn, not counted)
      if (cushionMode === 'total') rows = rows.filter(r => r.instrument_type !== 'cash');
      const tileRows = withoutCushion(earnedRows, cushionOf);
      const fundsMode = $('lt_funds').value;
      // expanded: one company's classes and listings always as one tile (no expanded mode without it: the user, 21.11.2026)
      const tiles = aggregate({ rows, fundHoldings: data.fundHoldings, expandFunds: fundsMode === 'expand',
        mergeFunds: fundsMode === 'merge', classOf: fundsMode === 'expand' ? data.companyOf : null, includeCushion: cushion,
        mergeGold: $('lt_gold').checked, mergeSavings: $('lt_savings').checked, savingsLinks: data.savingsLinks, savingsPeriods: data.savingsPeriods,
        includeRealEstate: $('lt_re').checked });
      // the box keeps its proportions in CSS (aspect-ratio), so the layout is always for its real size
      const from = periodStart(period, today()) ?? data.firstDay;
      const realEstate = realEstateIn(reEstateChange(data.reIndex, period, today()), data.fx, from, today(), base);
      const cap = portfolioCapital(earnedRows, from, today());
      // a savings product of an exchange in dollars (SAVINGS:Bybit USD: its Earn) has no row of its own: it
      // is the exchanges' dollars, the 'USD' row of investment_by_asset
      const tileAsset = t => (/^SAVINGS:.* USD$/i.test(String(t)) && !tileRows.some(r => String(r.asset).toUpperCase() === assetKey(t)) ? 'USD' : assetOf(t));
      // expanded funds: the constituents coloured by their own positions (constituentRows), their prices on the days needed
      let colourRows = tileRows;
      if (fundsMode === 'expand') {
        try { colourRows = await expandedRows(tiles, tileRows, from, tileAsset, base); } catch (e) { console.warn('expanded funds colour:', e); }
        if (my !== run) return;
      }
      const ctx = { earnedRows: colourRows, cap, from, to: today(), assetOf: tileAsset };
      // a cash tile in a currency: the currency's change against the map's own over the period; real
      // estate: its index's. By every method that change, as a contribution what it gained.
      const bare = tile => {
        if (/^CASH [A-Z]{3}$/.test(tile.ticker)) {
          const ch = cashChange(data.fx, tile.ticker.slice(5), from, today(), base);
          return ch == null ? earnedRatio(null) : ch === 0 ? { state: 'zero', change: 0 } : { state: 'known', change: ch };
        }
        if (String(tile.ticker).startsWith('REAL_ESTATE')) return realEstate;
        if (String(tile.ticker).startsWith('CASH ') || /^CUSHION( |$)/.test(String(tile.ticker))) return earnedRatio(null);
        return null;
      };
      const by = (m, tile) => {
        const b = bare(tile);
        if (b) return m === 'contrib' ? changeAsContribution(b, tile.value_usd * perUsd, cap) : b;
        const kept = tileEarned(tile, colourRows, { assetOf: tileAsset, realEstate });
        if (m === 'kept') return kept;
        // a share given for nothing has no money in to judge a method by: its 100% is the same in each method
        const v = tileMetric(m, tile, ctx);
        return kept.gift && (!v || v.state === 'nodata') ? kept : v;
      };
      const colour = tile => {
        const all = Object.fromEntries(METHODS.map(m => [m, by(m, tile)]));
        return { ...all[method], all, method };
      };
      // the colour scale is this period's largest change on the map (so a one-day map is not all pale); a share
      // given for nothing is 100% by definition and would set the scale alone, so it is left out of the scale;
      // so is one on under a dollar of capital (CRO: 1 cent at the start, then cashback in CRO = +14 908%)
      const changes = tiles.filter(t => !t.isGroup).map(colour)
        .filter(e => e.state === 'known' && e.change != null && !e.gift && !(e.base != null && Math.abs(e.base) < perUsd))
        .map(e => Math.abs(e.change));
      const scale = Math.max(...changes, 0.001);
      // human names: Revolut's funds, and the bonds by MOEX's name (cached in the browser) instead of the ISIN
      let bondNames = {};
      try { bondNames = g('mpBondNames') ? await window.mpBondNames(tiles.map(t => t.ticker)) : {}; } catch { /* ISINs then */ }
      // the bonds' maturities and offers (moex_bonds, daily from MOEX), asked once for each
      const newBonds = tiles.map(t => t.ticker).filter(t => /^(SU|RU)[0-9A-Z]{10}$/.test(t) && !(t in bondEnds));
      if (newBonds.length) {
        // eslint-disable-next-line no-undef
        const { data: ends } = await sb.from('moex_bonds').select('secid, mat:info->>mat, offer:info->>offer').in('secid', newBonds);
        for (const b of ends || []) bondEnds[b.secid] = { mat: b.mat, offer: b.offer };
      }
      if (my !== run) return;
      // the labels' money: the earned (in the map's currency) in the unit chosen, at today's rate
      const unit = showIn === 'rub' && rubPerUsd ? 'rub' : showIn === 'usd' ? 'usd' : base;
      const money = { ccy: unit, rate: (unit === 'rub' ? rubPerUsd : 1) / perUsd, label: showIn !== '%', base, perUsd };
      // a tile's click: its price chart (index.html's mpOpenPriceDialog) -- merged gold as XAU;
      // cash, the cushion and real estate have no price history ("check" asks only whether it opens)
      const onTileClick = (tile, name, check = false) => {
        const t = String(tile.ticker);
        if (!g('mpOpenPriceDialog') || /^(CASH|CUSHION|REAL_ESTATE)/.test(t)) return false;
        // merged gold: XAU's price, the deals of both (Revolut's XAU and the exchanges' XAUT); merged
        // funds of one index: the biggest one's price, the deals of all of them
        if (check) return true;
        // a constituent of an expanded fund: the funds' buys and sales marked as its own (via: each
        // fund and the paper's weight in it -- one company's classes' weights together)
        const via = tile.isFund ? [] : (tile.sources || []).filter(s => s.from !== 'direct' && data.fundHoldings?.[s.from]?.length).map(s => ({
          fund: s.from,
          weight: data.fundHoldings[s.from].filter(c => [t, ...(tile.parts || []).map(p => p.ticker)].includes(c.ticker)).reduce((a, c) => a + (Number(c.weight) || 0), 0),
        })).filter(v => v.weight > 0);
        if (t === 'GOLD') window.mpOpenPriceDialog('XAU', name, { also: ['XAUT'] });
        // a coin with its staked form: the coin's price (GRAM's history goes on from TON's), the deals of both
        else if (tile.isStaked) window.mpOpenPriceDialog(t, name, { also: [...STAKED_COINS[t], ...(t === 'GRAM' ? ['TON'] : [])] });
        else if (tile.parts && tile.isFund) window.mpOpenPriceDialog(tile.parts[0].ticker, name, { also: tile.parts.slice(1).map(p => p.ticker) });
        else if (tile.parts) window.mpOpenPriceDialog(tile.parts[0].ticker, name, { also: tile.parts.slice(1).map(p => p.ticker), via });
        else window.mpOpenPriceDialog(t, name, { via });
        return true;
      };
      // a numbered share (Taiwan's 2330, Seoul's 005930, Tokyo's 8306): its name (TSMC, Samsung Electronics, MUFG), never the number
      const shortNames = {};
      // (only where it found a name: a code it can't name -- Revolut's funds by ISIN -- keeps the names below)
      if (g('mpShortName')) for (const t of tiles) if (/^\d+[A-Z]?$|^[A-Z]{2}[A-Z0-9]{9}\d$/.test(String(t.ticker))) {
        const n = window.mpShortName(t.ticker, data.nameOf?.get(t.ticker));
        if (n && n !== t.ticker) shortNames[t.ticker] = n;
      }
      last = [tiles, colour, { tip, group: $('lt_small').checked, scale, names: { ...bondNames, ...shortNames, ...(fundsMode === 'separate' ? {} : ETF_NAMES), ...FUND_NAMES }, bondEnds, money, onTileClick }];
      drawTreemap(box, ...last);
      drawLegend($('lt_legend'), scale, method === 'contrib' ? 'pp' : '%');
      const earnedAll = earnedRows.reduce((s, r) => s + earnedOf(r), 0);
      status.textContent = `${tiles.length} tiles, total ${worth(tiles.reduce((s, t) => s + t.value_usd, 0), money)}`
        + (cap > 0 ? ` · the portfolio earned ${formatMoney(earnedAll * money.rate, money.ccy)}, ${formatChange(earnedAll / cap)} on ${worth(cap / perUsd, money)} at work on average` : '');
    } catch (e) {
      if (my === run) status.textContent = e.message || String(e);
      loading = null;
    }
  }

  for (const b of document.querySelectorAll('#lt_periods [data-period]')) {
    b.addEventListener('click', () => {
      period = b.dataset.period;
      document.querySelectorAll('#lt_periods [data-period]').forEach(x => x.classList.toggle('primary', x === b));
      redraw();
    });
  }
  // funds: as held, one tile per index, or expanded into what they hold -- not remembered: every
  // load starts at "merged" (the user, 21.11.2026); the old remembered choice is dropped
  try { localStorage.removeItem('lt_funds'); } catch { /* no storage */ }
  $('lt_funds').value = 'merge';
  for (const id of ['lt_funds', 'lt_cushion', 'lt_spending', 'lt_gold', 'lt_savings', 'lt_re', 'lt_small']) $(id).addEventListener('change', redraw);
  $('lt_show')?.addEventListener('change', e => {
    showIn = SHOW_UNITS.includes(e.target.value) ? e.target.value : '%';
    try { localStorage.setItem('lt_show', showIn); } catch { /* no storage */ }
    redraw();
  });
  $('lt_ccy')?.addEventListener('change', e => {
    ccyIn = e.target.value === 'rub' ? 'rub' : 'usd';
    // labels in money follow it
    if (showIn !== '%') { showIn = ccyIn; if ($('lt_show')) $('lt_show').value = showIn; }
    try { localStorage.setItem('lt_ccy', ccyIn); localStorage.setItem('lt_show', showIn); } catch { /* no storage */ }
    redraw();
  });
  $('lt_method')?.addEventListener('change', e => {
    method = METHODS.includes(e.target.value) ? e.target.value : 'contrib';
    try { localStorage.setItem('lt_method', method); } catch { /* no storage */ }
    redraw();
  });
  let width = 0;
  new ResizeObserver(() => { if (box.clientWidth && box.clientWidth !== width && data) { width = box.clientWidth; redraw(); } }).observe(box);

  // Load when the tab is shown while signed in; forget everything on sign-out.
  const signedIn = $('lookthrough_signed_in');
  const show = () => { if ($('lookthrough').classList.contains('active') && signedIn.style.display !== 'none') redraw(); };
  document.querySelector('.tab[data-tab="lookthrough"]')?.addEventListener('click', () => setTimeout(show, 0));
  new MutationObserver(() => {
    if (signedIn.style.display === 'none') { data = null; loading = null; earnedCache.clear(); earnedSnap.clear(); box.textContent = ''; status.textContent = ''; }
    else show();
  }).observe(signedIn, { attributes: true, attributeFilter: ['style'] });
  show();
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireTreemap);
  else wireTreemap();
}
