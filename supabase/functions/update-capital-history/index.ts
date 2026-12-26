// Supabase Edge Function: update-capital-history
//
// Keeps the capital-history tables (migrations/20250101000031_capital_history.sql)
// up to date and rebuilds every user's capital_daily:
//   1. fx_history: USD per unit of every currency seen in trades / bank
//      statements, daily -- RUB from the Bank of Russia (CBR XML_dynamic),
//      the rest from Yahoo's <CCY>USD=X, at the day's end (_shared/fx_days.js);
//   2. price_history: the daily close in USD of every ticker ever held --
//      (not deposits / savings / money-market funds: 1 unit of their currency)
//      MOEX ISS history (shares / funds; bonds as face x price% + accrued),
//      Yahoo chart history (US stocks, UCITS ETFs, crypto / gold);
//      stablecoins and ЦФА at a constant; deposits / savings / blocked need
//      none (refresh_capital_daily prices them by currency / at 0);
//   3. request_capital_refresh(user) for every user: the database rebuilds
//      capital_daily in the background (pg_cron, run_capital_refresh_step,
//      migration 040) -- the internal-transfer pairs, then every day from
//      the first transaction in 30-day slices.
// Each ticker's source is resolved once (market_prices' classification when
// it's held, else by trying MOEX, then Yahoo) and cached in price_sources.
// Only what's missing is fetched: from the day after the last stored close
// (a few days' overlap for late corrections), back to the ticker's first
// trade on the first run. A run stops fetching after TIME_BUDGET_MS and
// picks up where it left off next time (pg_cron daily; call again to finish
// a first backfill).
// Deployed with --no-verify-jwt: it only writes public data and the users'
// own history, with the service role.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { fromCron, notFromCron } from '../_shared/cron_auth.ts';
import { ruFetch } from '../_shared/russian_root_ca.ts';
import { fxClosingDays } from '../_shared/fx_days.js';

// Price fetching stops here (the function has ~150 s in all).
const TIME_BUDGET_MS = 100_000;
const PARALLEL = 6;
const OVERLAP_DAYS = 5;
const UA = { 'User-Agent': 'Mozilla/5.0 (erp-portfolio capital history)' };
const YAHOO = 'https://query1.finance.yahoo.com/v8/finance/chart';
const ISS = 'https://iss.moex.com/iss';
// Same Yahoo symbols as update-market-prices uses for these.
const CRYPTO_YAHOO: Record<string, string> = {
  XAU: 'PAXG-USD', XAUT: 'PAXG-USD', TAO: 'TAO22974-USD', ADI: 'ADI38185-USD', MON: 'MON30495-USD', MEW: 'MEW30126-USD',
};
const ETF_SUFFIXES = ['.L', '.DE', '.AS', '.SW', '.MI', '.PA'];
// Coins whose Yahoo history is someone else's: Gram (prev. Toncoin) -- Yahoo's
// GRAM-USD before the rename (June 2026) is another coin at ~$0.003. Bybit's
// GRAMUSDT carries Toncoin's whole history on.
const CRYPTO_BYBIT: Record<string, string> = { GRAM: 'GRAMUSDT' };
// Securities held under a name Yahoo no longer uses: Royal Dutch Shell A ->
// Shell plc (one share for one, January 2022).
const RENAMED_YAHOO: Record<string, string> = { 'RDS.A': 'SHEL' };
const ETF_OVERRIDE: Record<string, string> = { XSX6: '.DE' };
// A stock of the quality rating listed outside the US: its Yahoo symbol (as update-market-prices'
// FOREIGN_STOCK_YAHOO). The bare ticker was another company (ROG = Rogers Corp, not Roche; RR = Richtech
// Robotics, not Rolls-Royce) or nothing (NOVO, TENCENT: source 'none'), 11.12.2026.
const FOREIGN_STOCK_YAHOO: Record<string, string> = {
  AI: 'AI.PA', GIVN: 'GIVN.SW', SHINETSU: '4063.T', SAMSUNG: '005930.KS', HSBA: 'HSBA.L', ROG: 'RO.SW',
  SKHYNIX: '000660.KS', NOVN: 'NOVN.SW', AZN: 'AZN.L', NESN: 'NESN.SW', SIE: 'SIE.DE', SAP: 'SAP.DE',
  SAN: 'SAN.MC', SU: 'SU.PA', ALV: 'ALV.DE', TTE: 'TTE.PA', RR: 'RR.L', BBVA: 'BBVA.MC', UBSG: 'UBSG.SW',
  TENCENT: '0700.HK', ABBN: 'ABBN.SW', IBE: 'IBE.MC', UCG: 'UCG.MI', SAF: 'SAF.PA', ULVR: 'ULVR.L', NOVO: 'NOVO-B.CO',
};
const NO_PRICE = /^(DEPOSIT|ВКЛАД|SAVINGS|BLOCKED):/i;
// Valued at 1 USD / not priced by refresh_capital_daily (exchange balances).
const STABLE_OR_FIAT = new Set(['USDT', 'USDC', 'DAI', 'USDS', 'USDE', 'FDUSD', 'PYUSD', 'TUSD', 'BUSD', 'USDP',
  'EUR', 'USD', 'GBP', 'CHF', 'RUB', 'TRY', 'AUD', 'CAD', 'BRL', 'SGD']);

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const today = () => iso(new Date());
const started = Date.now();
const timeLeft = () => TIME_BUDGET_MS - (Date.now() - started);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
// Every outside call gives up after 15 s: one that hung kept the run going
// past the platform's 150 s, and it was killed with nothing reported.
const UA_TIMED = () => ({ headers: UA, signal: AbortSignal.timeout(15_000) });
async function getJson(url: string) {
  try {
    // (MOEX: its certificate is the Russian root's since 23.11.2026)
    const res = await (url.startsWith(ISS) ? ruFetch : fetch)(url, UA_TIMED());
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

// ---- Yahoo daily closes: [[day, close]], quote currency (minor units folded in) ----
async function yahooHistory(symbol: string, from: string): Promise<{ closes: [string, number][]; currency: string } | null> {
  const p1 = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000);
  const p2 = Math.floor(Date.now() / 1000) + 86400;
  const j = await getJson(`${YAHOO}/${encodeURIComponent(symbol)}?period1=${p1}&period2=${p2}&interval=1d`);
  const r = j?.chart?.result?.[0];
  if (!r?.timestamp) return null;
  let currency = String(r.meta?.currency || 'USD');
  let scale = 1;
  if (currency === 'GBp' || currency === 'GBX') { currency = 'GBP'; scale = 0.01; }
  if (currency === 'ILA') { currency = 'ILS'; scale = 0.01; }
  if (currency === 'ZAc') { currency = 'ZAR'; scale = 0.01; }
  const close = r.indicators?.quote?.[0]?.close ?? [];
  const closes: [string, number][] = [];
  r.timestamp.forEach((t: number, i: number) => {
    if (close[i] !== null && close[i] !== undefined) closes.push([iso(new Date(t * 1000)), close[i] * scale]);
  });
  return { closes, currency: currency.toUpperCase() };
}

// ---- A currency's closing rates from Yahoo: the daily bars, and the latest hourly rate for the last day ----
async function yahooFxHistory(ccy: string, from: string): Promise<[string, number][]> {
  const url = `${YAHOO}/${encodeURIComponent(`${ccy}USD=X`)}`;
  const p1 = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000);
  const points = (j: any): [number, number][] => {
    const r = j?.chart?.result?.[0];
    const close = r?.indicators?.quote?.[0]?.close ?? [];
    return (r?.timestamp ?? []).map((t: number, i: number) => [t, close[i]]).filter((x: [number, number]) => x[1] > 0);
  };
  const [daily, hourly] = await Promise.all([
    getJson(`${url}?period1=${p1}&period2=${Math.floor(Date.now() / 1000) + 86400}&interval=1d`),
    getJson(`${url}?range=5d&interval=1h`),
  ]);
  const bars = points(daily);
  return bars.length ? fxClosingDays(bars, points(hourly).pop() ?? null) as [string, number][] : [];
}

// ---- Bybit spot daily closes (USDT ~ USD), oldest first ----
async function bybitHistory(symbol: string, from: string): Promise<{ day: string; price: number; currency: string }[]> {
  const out = new Map<string, number>();
  const end = Date.now();
  for (let start = Date.parse(`${from}T00:00:00Z`); start < end && timeLeft() > 5000; start += 900 * 86400_000) {
    const j = await getJson(`https://api.bybit.com/v5/market/kline?category=spot&symbol=${encodeURIComponent(symbol)}`
      + `&interval=D&start=${start}&end=${Math.min(start + 900 * 86400_000, end)}&limit=1000`);
    for (const k of j?.result?.list ?? []) out.set(iso(new Date(Number(k[0]))), Number(k[4]));
  }
  return [...out].sort((a, b) => a[0].localeCompare(b[0])).map(([day, price]) => ({ day, price, currency: 'USD' }));
}

// ---- Yahoo split events over a range: [{day, ratio}] (null: no answer) ----
async function yahooSplits(symbol: string, from: string): Promise<{ day: string; ratio: number }[] | null> {
  const p1 = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000);
  const p2 = Math.floor(Date.now() / 1000) + 86400;
  const j = await getJson(`${YAHOO}/${encodeURIComponent(symbol)}?period1=${p1}&period2=${p2}&interval=3mo&events=split`);
  const r = j?.chart?.result?.[0];
  if (!r) return null;
  return Object.values(r.events?.splits ?? {}).map((e: any) => ({
    day: iso(new Date(e.date * 1000)), ratio: Number(e.numerator) / Number(e.denominator),
  })).filter(x => x.ratio > 0 && x.ratio !== 1);
}

// ---- MOEX ISS history: per trading day the most-traded board's close. A bond: of the boards in its face's
// currency -- ACCINT is in the board's (a yuan bond on the rouble board TQCB: 230.58 for TQOY's 21.04 CNY);
// only another board that day: its % of the face, without the accrued ----
async function moexHistory(secid: string, market: 'shares' | 'bonds', from: string) {
  const best = new Map<string, { vol: number; price: number; currency: string; own: boolean }>();
  const ccyOf = (x: unknown) => { const v = String(x ?? 'RUB'); return v === 'SUR' || v === 'RUR' ? 'RUB' : v; };
  for (let start = 0; start < 20000 && timeLeft() > 5000; start += 100) {
    const j = await getJson(`${ISS}/history/engines/stock/markets/${market}/securities/${encodeURIComponent(secid)}.json`
      + `?from=${from}&start=${start}&iss.meta=off`);
    const cols: string[] = j?.history?.columns ?? [];
    const rows: unknown[][] = j?.history?.data ?? [];
    if (!rows.length) break;
    const c = (n: string) => cols.indexOf(n);
    for (const row of rows) {
      const day = String(row[c('TRADEDATE')]);
      const close = (row[c('CLOSE')] ?? row[c('LEGALCLOSEPRICE')] ?? row[c('WAPRICE')]) as number | null;
      if (close === null || close === undefined) continue;
      const vol = Number(row[c('VOLUME')] ?? 0);
      let price = Number(close);
      let currency = ccyOf(row[c('CURRENCYID')] ?? row[c('FACEUNIT')]);
      let own = true;
      if (market === 'bonds') {
        const face = Number(row[c('FACEVALUE')] ?? 0);
        if (!face) continue;
        const faceCcy = ccyOf(row[c('FACEUNIT')] ?? row[c('CURRENCYID')]);
        own = currency === faceCcy;
        price = face * price / 100 + (own ? Number(row[c('ACCINT')] ?? 0) : 0);
        currency = faceCcy;
      }
      const cur = best.get(day);
      if (!cur || (own && !cur.own) || (own === cur.own && vol > cur.vol)) best.set(day, { vol, price, currency, own });
    }
    if (rows.length < 100) break;
    await sleep(80);
  }
  return [...best].sort((a, b) => a[0].localeCompare(b[0])).map(([day, v]) => ({ day, price: v.price, currency: v.currency }));
}

// ---- MOEX code of an ISIN (bonds are traded under their own secid:
// RU000A0JX0H6 is SU29012RMFS0) and its market ----
async function moexByIsin(isin: string): Promise<{ secid: string; market: 'shares' | 'bonds' } | null> {
  const j = await getJson(`${ISS}/securities.json?q=${encodeURIComponent(isin)}&iss.meta=off&securities.columns=secid,isin,group`);
  const hit = (j?.securities?.data ?? []).find((r: string[]) => r[1] === isin);
  if (!hit) return null;
  return { secid: hit[0], market: /bond/.test(hit[2] ?? '') ? 'bonds' : 'shares' };
}

// ---- FX: USD per unit ----
async function cbrRubHistory(from: string): Promise<[string, number][]> {
  const dm = (day: string) => day.split('-').reverse().join('/');
  const res = await fetch(`https://www.cbr.ru/scripts/XML_dynamic.asp?date_req1=${dm(from)}&date_req2=${dm(addDays(today(), 1))}&VAL_NM_RQ=R01235`, UA_TIMED());
  if (!res.ok) return [];
  const text = new TextDecoder('windows-1251').decode(await res.arrayBuffer());
  return [...text.matchAll(/<Record Date="(\d{2})\.(\d{2})\.(\d{4})"[^>]*>[\s\S]*?<Value>([\d,]+)<\/Value>/g)]
    .map(m => [`${m[3]}-${m[2]}-${m[1]}`, 1 / parseFloat(m[4].replace(',', '.'))] as [string, number]);
}

// The lari: Yahoo has no history for GELUSD=X (today's price only), so the
// National Bank of Georgia's official rate -- one day a request (it takes no
// range), 25 at a time. The rate is GEL per USD.
async function nbgGelHistory(from: string): Promise<[string, number][]> {
  const days: string[] = [];
  for (let d = from; d <= today(); d = addDays(d, 1)) days.push(d);
  const out: [string, number][] = [];
  for (let i = 0; i < days.length; i += 25) {
    const got = await Promise.all(days.slice(i, i + 25).map(async day => {
      try {
        const res = await fetch(`https://nbg.gov.ge/gw/api/ct/monetarypolicy/currencies/en/json/?currencies=USD&date=${day}`, UA_TIMED());
        if (!res.ok) return null;
        const rate = Number((await res.json())?.[0]?.currencies?.[0]?.rate);
        return rate > 0 ? [day, 1 / rate] as [string, number] : null;
      } catch { return null; }
    }));
    for (const g of got) if (g) out.push(g);
  }
  return out;
}

// MKD: the National Bank of North Macedonia's middle rates (its USD rate, MKD
// per dollar), 60 days a request. Yahoo's MKDUSD ran ~0.7% off the official
// rate (EUR 61.09 against 61.55, October 2025) -- a card payment made in denars
// looked converted better than the market.
async function nbrmMkdHistory(from: string): Promise<[string, number][]> {
  const dmy = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  const out: [string, number][] = [];
  for (let d = from; d <= today(); d = addDays(d, 60)) {
    const to = addDays(d, 59) < today() ? addDays(d, 59) : today();
    try {
      const res = await fetch(`https://www.nbrm.mk/KLServiceNOV/GetExchangeRate?StartDate=${dmy(d)}&EndDate=${dmy(to)}&format=json`, UA_TIMED());
      if (!res.ok) continue;
      // deno-lint-ignore no-explicit-any
      for (const r of (await res.json()) as any[]) {
        const rate = Number(r?.sreden) / (Number(r?.nomin) || 1);
        if (r?.oznaka === 'USD' && rate > 0) out.push([String(r.datum).slice(0, 10), 1 / rate]);
      }
    } catch { /* the next chunk */ }
  }
  return out;
}

// ALL: fawazahmed0's daily currency-api (from March 2024; the Bank of Albania
// has no machine-readable archive) -- 96.7 lek per euro on 27.10.2025, as the
// official October average 96.74, where Yahoo's ALLUSD gave 94.1.
async function fawazHistory(ccy: string, from: string): Promise<[string, number][]> {
  const days: string[] = [];
  for (let d = from < '2024-03-02' ? '2024-03-02' : from; d <= today(); d = addDays(d, 1)) days.push(d);
  const out: [string, number][] = [];
  for (let i = 0; i < days.length; i += 25) {
    const got = await Promise.all(days.slice(i, i + 25).map(async day => {
      try {
        const res = await fetch(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${day}/v1/currencies/usd.json`, UA_TIMED());
        if (!res.ok) return null;
        const rate = Number((await res.json())?.usd?.[ccy.toLowerCase()]);
        return rate > 0 ? [day, 1 / rate] as [string, number] : null;
      } catch { return null; }
    }));
    for (const g of got) if (g) out.push(g);
  }
  return out;
}

// deno-lint-ignore no-explicit-any
async function selectAll(q: () => any) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

Deno.serve(async (req) => {
  // Only the daily job, with the cron secret.
  if (!(await fromCron(req))) return notFromCron();
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const report: Record<string, unknown> = {};
  try {
    // What's needed, and from when.
    const trades = await selectAll(() => db.from('trades').select('user_id, ticker, trade_date, currency'));
    const banks = await selectAll(() => db.from('bank_transactions').select('currency, tx_date').order('tx_date').limit(1));
    const walletBal = await selectAll(() => db.from('wallet_balances').select('ticker').not('ticker', 'is', null));
    const firstTx = await selectAll(() => db.from('wallet_transactions').select('tx_time').order('tx_time').limit(1));
    const since = new Map<string, string>();   // ticker -> first day needed
    const note = (t: string, day: string) => { if (!since.has(t) || day < since.get(t)!) since.set(t, day); };
    for (const t of trades) if (!NO_PRICE.test(t.ticker)) note(t.ticker, t.trade_date);
    const walletStart = firstTx[0] ? String(firstTx[0].tx_time).slice(0, 10) : today();
    for (const w of walletBal) note(w.ticker, walletStart);
    // Every coin ever on a custodial exchange, held today or not
    // (refresh_capital_daily rebuilds their history from the rows, 045) --
    // priced as crypto first: "ETH" alone is also a US stock ticker.
    const exchRows = await selectAll(() => db.from('wallet_transactions').select('symbol, tx_time')
      .in('chain', ['binance', 'bybit', 'cryptocom', 'telegram']).not('symbol', 'is', null));
    const cryptoFirst = new Set<string>();
    for (const r of exchRows) {
      if (STABLE_OR_FIAT.has(r.symbol)) continue;
      cryptoFirst.add(r.symbol);
      note(r.symbol, String(r.tx_time).slice(0, 10));
    }
    const allDays = [...trades.map(t => t.trade_date), banks[0] ? String(banks[0].tx_date).slice(0, 10) : today(), walletStart].sort();
    const start = allDays[0] || today();

    // 1. FX
    const bankCcy = await db.rpc('distinct_bank_currencies').then(r => (r.data ?? []) as { currency: string }[], () => []);
    // MKD, ALL: card payments in North Macedonia and Albania, made in them from a
    // euro account -- no account holds them, the exchange fee wants their rate
    // (migration ...151)
    // ...and the currencies the funds hold (chart 1's "other": CAD, KRW, HKD...), whose rate charts open from
    // it (22.11.2026) -- Yahoo's <CCY>USD=X
    const FUND_CCYS = ['CAD', 'KRW', 'HKD', 'AUD', 'INR', 'BRL', 'ZAR', 'SGD', 'SAR', 'MXN', 'MYR', 'THB', 'IDR', 'CLP', 'QAR',
      'KWD', 'NZD', 'PHP', 'COP', 'EGP', 'JPY', 'CHF', 'TWD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK'];
    // AMD: card payments in Armenia from a ruble account (Ozon, 11.01.2026)
    const ccys = new Set<string>(['RUB', 'EUR', 'GBP', 'CNY', 'MKD', 'ALL', 'AMD', ...FUND_CCYS, ...trades.map(t => (t.currency || '').toUpperCase()), ...bankCcy.map(r => r.currency)]);
    ccys.delete(''); ccys.delete('USD');
    for (const x of ['XAU', 'XAG', 'XPT', 'XPD']) ccys.delete(x);
    const fxDone: string[] = [];
    for (const ccy of ccys) {
      if (timeLeft() < 20000) break;
      // GEL from its own source, back to its first day in the history (a
      // Yahoo price of today alone doesn't count as having it)
      const { data: last } = await db.from('fx_history').select('day').eq('currency', ccy).order('day', { ascending: false }).limit(1);
      const { count: had } = ccy === 'GEL'
        ? await db.from('fx_history').select('day', { count: 'exact', head: true }).eq('currency', ccy) : { count: 2 };
      const from = last?.[0] && (had ?? 0) > 1 ? addDays(last[0].day, -OVERLAP_DAYS) : addDays(start, -7);
      let rows: [string, number][] = [];
      if (ccy === 'RUB') rows = await cbrRubHistory(from);
      else if (ccy === 'MKD') rows = await nbrmMkdHistory(from);
      else if (ccy === 'ALL' || ccy === 'AMD') rows = await fawazHistory(ccy, from);
      else if (ccy === 'GEL') {
        const { data: first } = await db.from('bank_transactions').select('tx_date').eq('currency', 'GEL').order('tx_date').limit(1);
        rows = await nbgGelHistory(first?.[0] && addDays(String(first[0].tx_date).slice(0, 10), -7) > from
          ? addDays(String(first[0].tx_date).slice(0, 10), -7) : from);
      }
      else rows = await yahooFxHistory(ccy, from);
      for (let i = 0; i < rows.length; i += 1000) {
        const { error } = await db.from('fx_history').upsert(rows.slice(i, i + 1000).map(([day, v]) => ({ currency: ccy, day, usd_per_unit: v })));
        if (error) throw new Error(error.message);
      }
      if (rows.length) fxDone.push(`${ccy}:${rows.length}`);
    }
    report.fx = fxDone;
    // Yahoo's dinar has bad quotes on some days: those of the last weeks set back to RSD/EUR's median (migration ...250)
    const { error: rsdErr } = await db.rpc('clean_rsd_fx', { p_from: addDays(today(), -40) });
    if (rsdErr) console.error(`clean_rsd_fx: ${rsdErr.message}`);   // not worth losing the day's prices over
    // FX in memory for converting prices (LOCF).
    const fx = new Map<string, [string, number][]>();
    const fxOn = async (ccy: string, day: string) => {
      if (ccy === 'USD') return 1;
      if (!fx.has(ccy)) {
        const rows = await selectAll(() => db.from('fx_history').select('day, usd_per_unit').eq('currency', ccy).order('day'));
        fx.set(ccy, rows.map(r => [r.day, Number(r.usd_per_unit)]));
      }
      const rows = fx.get(ccy)!;
      let lo = 0, hi = rows.length - 1, ans: number | null = null;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (rows[mid][0] <= day) { ans = rows[mid][1]; lo = mid + 1; } else hi = mid - 1; }
      return ans;
    };

    // 2. Prices
    const { data: mpRows } = await db.from('market_prices').select('ticker, source, asset_class, currency, price_usd');
    const mp = new Map((mpRows ?? []).map(r => [r.ticker, r]));
    // A target list's share not held yet (VKCO, added 29.11.2026 at 0.5%): its chart had today's price alone --
    // five years of its history, as a held one's
    const fiveYears = new Date(Date.now() - 5 * 365 * 86400_000).toISOString().slice(0, 10);
    const targetOnly = new Set<string>();
    // A security held or once held had its history from its first deal only (SBCN, bought 24.12.2026: an empty chart),
    // less than one never bought: now the same -- a bond a year, the rest five
    const deal = new Map(since);
    for (const r of mpRows ?? []) if (since.has(r.ticker) && (r.source === 'moex_iss' || ['us_stock', 'western_etf'].includes(r.asset_class)))
      note(r.ticker, /^moex_(ofz|bond)$/.test(r.asset_class) ? new Date(Date.now() - 365 * 86400_000).toISOString().slice(0, 10) : fiveYears);
    for (const r of mpRows ?? []) if (['moex_share_or_etf', 'us_stock'].includes(r.asset_class) && !since.has(r.ticker)) { note(r.ticker, fiveYears); targetOnly.add(r.ticker); }
    // ...and every bond the Bonds & deposits tab may recommend (moex_bond_lists: the OFZ, the yuan ones), held or not
    // (02.12.2026: ОФЗ 26241, recommended, not bought -- its chart had nothing): a year of it
    const oneYear = new Date(Date.now() - 365 * 86400_000).toISOString().slice(0, 10);
    const { data: bondLists } = await db.from('moex_bond_lists').select('list');
    for (const l of bondLists ?? []) for (const b of (Array.isArray(l.list) ? l.list : [])) {
      const t = String(b?.secid ?? '');
      if (/^(SU|RU)[0-9A-Z]{10}$/.test(t) && !since.has(t)) { note(t, oneYear); targetOnly.add(t); }
    }
    const { data: srcRows } = await db.from('price_sources').select('*');
    const sources = new Map((srcRows ?? []).map(r => [r.ticker, r]));
    // Yahoo's closes are split-adjusted back in time; trades hold the
    // quantities actually traded -- so a close is multiplied back by the
    // ratios of the splits after its day (stock_splits, migration 034).
    const splits = new Map<string, { day: string; ratio: number }[]>();
    for (const r of await selectAll(() => db.from('stock_splits').select('ticker, day, ratio'))) {
      splits.set(r.ticker, [...(splits.get(r.ticker) ?? []), { day: r.day, ratio: Number(r.ratio) }]);
    }
    const unsplit = (ticker: string, day: string) =>
      (splits.get(ticker) ?? []).reduce((f, s) => (s.day > day ? f * s.ratio : f), 1);
    // Priced by currency / at 0 in refresh_capital_daily: no history needed.
    // MOEX money-market funds (SBMM, AKMM, AMNY) trade at a price per unit: they need it.
    for (const [t, r] of mp) {
      if (r.asset_class === 'money_market_fund' && r.source === 'moex_iss') continue;
      if (['deposit', 'savings_account', 'money_market_fund', 'blocked'].includes(r.asset_class)) since.delete(t);
    }
    const done: string[] = [], failed: string[] = [], splitsFound: string[] = [];
    // Least recently tried first, so a partial run moves on next time: by the
    // last price it got, or the last try (price_sources.updated_at) when that's
    // later -- ordered by the last price alone, the tickers that never get one
    // (delisted: ICPT, DISCA, ...) came first every night and took the whole
    // run; nothing else was priced from 26.10.2026 on.
    const lastDay = new Map<string, string>();
    const backfill = new Set<string>();
    const earlier = new Map<string, string>();   // backfilled before its first deal only: ticker -> the first day stored
    for (const t of since.keys()) {
      const { data } = await db.from('price_history').select('day').eq('ticker', t).order('day', { ascending: false }).limit(1);
      if (data?.[0]) lastDay.set(t, data[0].day);
      // ...whose history is only update-market-prices' days of late (a week at most): those go, the five
      // years come from the start (fetched on from the last day stored, it never went back)
      if (data?.[0]) {
        const { data: f } = await db.from('price_history').select('day').eq('ticker', t).order('day').limit(1);
        const first = f?.[0]?.day;
        const recentOnly = !!first && Date.parse(data[0].day) - Date.parse(first) <= 7 * 86400_000;
        // a US stock wanted for its chart alone (the Stock quality tab's companies) with only its last weeks or
        // months -- update-market-prices' days, the constituents' loader's from 08.2025: fetched from the
        // five years' start (over the days stored), a day at a time (once a day: one listed since, SNDK, GEV,
        // has nothing earlier)
        if (targetOnly.has(t) && !recentOnly && mp.get(t)?.asset_class === 'us_stock' && first > addDays(since.get(t)!, 30)) backfill.add(t);
        if (targetOnly.has(t) && recentOnly && first > addDays(since.get(t)!, 30)) {
          await db.from('price_history').delete().eq('ticker', t);
          lastDay.delete(t);
        } else if (!targetOnly.has(t) && !recentOnly && first > addDays(since.get(t)!, 30) && first >= addDays(deal.get(t)!, -10)) {
          // fetched from its first deal: the time before it too, once (then it starts earlier than the deal)
          backfill.add(t);
          earlier.set(t, first);
        } else if (!targetOnly.has(t) && recentOnly && first > since.get(t)!) {
          // A security just bought has the same (ОФЗ 29019, 26242, 26254, bought 30.11.2026: today's price
          // alone, and today's day stored made the run skip it): its history from its first deal, the days
          // stored overwritten
          lastDay.delete(t);
        }
      }
    }
    // ...or a hole in the middle (a fetch that stopped part way -- a MOEX page that failed -- and
    // update-market-prices' days after it: ELFV had 2023, then 03.12.2026 on): fetched again from
    // the hole's start, run after run until it's filled. One the source has nothing for either -- a real
    // pause in trading (TEUR, TUSD from 29.08.2024) -- is kept in price_sources.real_gap_from and left be.
    const { data: holes, error: holesErr } = await db.rpc('price_history_holes', { tickers: [...lastDay.keys()] });
    if (holesErr) console.warn('price_history_holes:', holesErr.message);   // the run goes on without
    const holed = new Map<string, string>();   // ticker -> the day its hole starts after
    const newest = new Map(lastDay);   // the last day stored, whatever hole lastDay goes back to
    for (const h of holes ?? []) {   // (by ticker, then day: the first hole not known to be real)
      const src = sources.get(h.ticker);
      if (holed.has(h.ticker) || !lastDay.has(h.ticker) || h.hole_from < since.get(h.ticker)!) continue;
      if (!['moex_shares', 'moex_bonds', 'yahoo', 'bybit'].includes(src?.source)) continue;
      if ((src?.real_gap_from ?? []).includes(h.hole_from)) continue;
      lastDay.set(h.ticker, h.hole_from);
      holed.set(h.ticker, h.hole_from);
    }
    // prices made at rates since corrected (migration ...321): taken again from that day, once
    const refetch = new Map<string, string>((srcRows ?? []).filter(r => r.refetch_from).map(r => [r.ticker, r.refetch_from]));
    const tried =(t: string) => {
      const a = lastDay.get(t) ?? '', b = String(sources.get(t)?.updated_at ?? '').slice(0, 10);
      return a > b ? a : b;
    };
    // A dead security -- no source of its prices found (the delisted ICPT,
    // DISCA, ATVI, ...) -- not held any more is left out: each was looked for
    // every week, a dozen requests apiece, for nothing. Sold live ones stay
    // (their prices are wanted on), after the held ones.
    const held = new Set<string>(walletBal.map(w => w.ticker));
    for (const r of await selectAll(() => db.from('portfolio_value_usd').select('ticker, quantity'))) {
      if (Number(r.quantity) > 0) held.add(r.ticker);
    }
    for (const r of exchRows) held.add(r.symbol);
    const dead = (t: string) => !held.has(t) && sources.get(t)?.source === 'none';
    // held first, then the ones whose prices are oldest (the last day we have a close for):
    // ordering by the last try let a ticker tried yesterday wait behind all the others for days
    // (a MOEX bond stopped at 03.11.2026 while the run got through only part of the list)
    // A liquid-staking token is its coin at the pool's exchange rate, which
    // moves a few % a year: tsTON (Tonstakers) is Gram x ~1.18. Its own market
    // price (update-market-prices) is stored from 12.11.2026 on; the days it
    // was held before -- from its first movement in a wallet -- are the coin's
    // close that day x the rate of tsTON's earliest own price (to the coin's
    // the same day). Without them the first day held had no price: 0.
    const STAKED_ON: Record<string, string> = { TSTON: 'GRAM' };
    const derived: string[] = [];
    for (const [ticker, coin] of Object.entries(STAKED_ON)) {
      const { data: own } = await db.from('price_history').select('day, price_usd').eq('ticker', ticker).neq('source', 'derived').order('day').limit(1);
      const { data: held } = await db.from('wallet_transactions').select('tx_time').eq('symbol', ticker).order('tx_time').limit(1);
      if (!own?.[0] || !held?.[0]) continue;
      const first = String(held[0].tx_time).slice(0, 10);
      if (first >= own[0].day) continue;
      const { data: anchor } = await db.from('price_history').select('price_usd').eq('ticker', coin).eq('day', own[0].day).maybeSingle();
      if (!anchor || !(Number(anchor.price_usd) > 0)) continue;
      const rate = Number(own[0].price_usd) / Number(anchor.price_usd);
      const coinDays = await selectAll(() => db.from('price_history').select('day, price_usd').eq('ticker', coin)
        .gte('day', first).lt('day', own[0].day).order('day'));
      const rows = coinDays.map(r => ({ ticker, day: r.day, price_usd: Math.round(Number(r.price_usd) * rate * 1e6) / 1e6, source: 'derived' }));
      if (rows.length) {
        const { error } = await db.from('price_history').upsert(rows);
        if (error) throw new Error(error.message);
        derived.push(`${ticker}:${rows.length}`);
      }
    }
    report.derived_prices = derived;

    const queue = [...since.keys()].filter(t => !dead(t))
      .sort((a, b) => Number(!refetch.has(a)) - Number(!refetch.has(b)) || Number(!held.has(a)) - Number(!held.has(b)) || (backfill.has(a) ? since.get(a)! : lastDay.get(a) ?? '').localeCompare(backfill.has(b) ? since.get(b)! : lastDay.get(b) ?? '') || tried(a).localeCompare(tried(b)));
    // Six tickers at a time (05.11.2026): one by one, a run got through some
    // 40 of ~250 in its budget. More would have Yahoo throttle.
    let next = 0;
    const one = async (ticker: string) => {
      let from = lastDay.has(ticker) && !backfill.has(ticker) ? addDays(lastDay.get(ticker)!, -OVERLAP_DAYS) : addDays(since.get(ticker)!, -7);
      const again = refetch.get(ticker);
      if (again) from = again;
      if (lastDay.get(ticker) === today() && !backfill.has(ticker) && !again) return;
      // tried already today by an earlier run of the night (the job runs every
      // 10 minutes, migration ...170): one run gets through some 40 tickers
      // (a hole is filled on: a run gets some 270 days of a share, its years take a few)
      if (String(sources.get(ticker)?.updated_at ?? '').slice(0, 10) === today() && !holed.has(ticker) && !again) return;
      // a foreign listing under another symbol than the one it has: its closes (another company's, or none)
      // go, and it's fetched from the start on the right one
      const own = mp.get(ticker)?.asset_class === 'us_stock' ? FOREIGN_STOCK_YAHOO[ticker.toUpperCase()] : undefined;
      if (own && (sources.get(ticker)?.source !== 'yahoo' || sources.get(ticker)?.symbol !== own)) {
        await db.from('price_history').delete().eq('ticker', ticker);
        await db.from('stock_splits').delete().eq('ticker', ticker);
        splits.delete(ticker);
        const fresh = { ticker, source: 'yahoo', symbol: own, currency: null, splits_checked_at: null, real_gap_from: [] as string[] };
        await db.from('price_sources').upsert({ ...fresh, updated_at: new Date().toISOString() });
        sources.set(ticker, fresh);
        lastDay.delete(ticker); newest.delete(ticker);
        from = addDays(since.get(ticker)!, -7);
      }
      // Found nowhere: try again once a week, not every run.
      const cached = sources.get(ticker);
      if (cached?.source === 'none' && Date.now() - Date.parse(cached.updated_at) < 7 * 86400_000) { failed.push(ticker); return; }
      let src = sources.get(ticker);
      const m = mp.get(ticker);
      let points: { day: string; price: number; currency: string }[] = [];
      const tryYahoo = async (symbol: string, start = from) => {
        const h = await yahooHistory(symbol, start);
        if (h && h.closes.length) { points = h.closes.map(([day, price]) => ({ day, price: price * unsplit(ticker, day), currency: h.currency })); return true; }
        return false;
      };
      if (src?.source === 'constant' || (!src && m && ['usd_peg', 'cfa_nominal'].includes(m.source))) {
        src = { ticker, source: 'constant', symbol: null, currency: 'USD' };
        points = [{ day: since.get(ticker)!, price: Number(m?.price_usd ?? 1), currency: 'USD' }];
      } else if (src?.source === 'bybit') {
        points = await bybitHistory(src.symbol, from);
      } else if (src?.source === 'moex_shares' || src?.source === 'moex_bonds') {
        points = await moexHistory(src.symbol, src.source === 'moex_bonds' ? 'bonds' : 'shares', from);
      } else if (src?.source === 'yahoo') {
        // Splits, weekly; a changed list means the stored closes are off by
        // it -- they're dropped and fetched again from the start.
        let start = from;
        if (!src.splits_checked_at || Date.now() - Date.parse(src.splits_checked_at) > 7 * 86400_000) {
          const found = await yahooSplits(src.symbol, addDays(since.get(ticker)!, -7));
          if (found) {
            const key = (l: { day: string; ratio: number }[]) => l.map(x => `${x.day}:${x.ratio}`).sort().join(',');
            if (key(found) !== key(splits.get(ticker) ?? [])) {
              await db.from('stock_splits').delete().eq('ticker', ticker);
              if (found.length) await db.from('stock_splits').insert(found.map(x => ({ ticker, ...x })));
              splits.set(ticker, found);
              await db.from('price_history').delete().eq('ticker', ticker);
              start = addDays(since.get(ticker)!, -7);
              splitsFound.push(`${ticker}:${found.map(x => `${x.day}x${x.ratio}`).join('+') || 'none'}`);
            }
            await db.from('price_sources').update({ splits_checked_at: new Date().toISOString() }).eq('ticker', ticker);
          }
        }
        await tryYahoo(src.symbol, start);
      } else if (!src || src.source === 'none') {
        // Resolve: market_prices' own classification first, then guesses.
        const cls = m ? `${m.source}:${m.asset_class}` : '';
        const moexBond = /moex_iss:moex_(ofz|bond)$/.test(cls) || (!m && /^(RU|SU)[0-9A-Z]{10}$/.test(ticker) && /^(SU|RU000A)/.test(ticker));
        const candidates: (() => Promise<boolean>)[] = [];
        // An ISIN: MOEX knows it under its own code.
        if (/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(ticker)) {
          candidates.push(async () => {
            const hit = await moexByIsin(ticker);
            if (!hit) return false;
            points = await moexHistory(hit.secid, hit.market, from);
            if (points.length) { src = { ticker, source: hit.market === 'bonds' ? 'moex_bonds' : 'moex_shares', symbol: hit.secid, currency: points[0].currency }; return true; }
            return false;
          });
        }
        const viaMoex = (market: 'shares' | 'bonds') => async () => {
          points = await moexHistory(ticker, market, from);
          if (points.length) { src = { ticker, source: market === 'bonds' ? 'moex_bonds' : 'moex_shares', symbol: ticker, currency: points[0].currency }; return true; }
          return false;
        };
        const viaYahoo = (symbol: string) => async () => {
          if (await tryYahoo(symbol)) { src = { ticker, source: 'yahoo', symbol, currency: points[0].currency }; return true; }
          return false;
        };
        const crypto = CRYPTO_YAHOO[ticker.toUpperCase()] ?? `${ticker.toUpperCase()}-USD`;
        // T-Bank renames a security after a corporate action ("BYNDold",
        // "BTAI_old", "OZONold"): its prices before it are the base ticker's;
        // a few were renamed outright (RENAMED_YAHOO).
        const base = RENAMED_YAHOO[ticker.toUpperCase()] ?? (/_?old$/i.test(ticker) ? ticker.replace(/_?old$/i, '').toUpperCase() : null);
        if (base) candidates.push(viaYahoo(base));
        // Crypto: Bybit's spot USDT pair first (its daily closes), Yahoo behind it for what Bybit doesn't list
        const bybitSymbol = CRYPTO_BYBIT[ticker.toUpperCase()] ?? (m?.asset_class === 'crypto' ? `${ticker.toUpperCase()}USDT` : null);
        if (bybitSymbol && m?.asset_class === 'crypto') { candidates.push(async () => {
          points = await bybitHistory(bybitSymbol, from);
          if (points.length) { src = { ticker, source: 'bybit', symbol: bybitSymbol, currency: 'USD' }; return true; }
          return false;
        }, viaYahoo(crypto)); }
        else if (CRYPTO_BYBIT[ticker.toUpperCase()]) candidates.push(async () => {
          const symbol = CRYPTO_BYBIT[ticker.toUpperCase()];
          points = await bybitHistory(symbol, from);
          if (points.length) { src = { ticker, source: 'bybit', symbol, currency: 'USD' }; return true; }
          return false;
        });
        else if (cryptoFirst.has(ticker) && !m) candidates.push(viaYahoo(crypto));
        else if (moexBond) candidates.push(viaMoex('bonds'));
        else if (m?.source === 'moex_iss') candidates.push(viaMoex('shares'));
        else if (m && /crypto|gold/.test(m.asset_class)) candidates.push(viaYahoo(crypto));
        else if (m?.asset_class === 'western_etf') {
          const o = ETF_OVERRIDE[ticker.toUpperCase()];
          for (const s of o ? [o] : ETF_SUFFIXES) candidates.push(viaYahoo(`${ticker}${s}`));
        } else if (m?.asset_class === 'us_stock') candidates.push(viaYahoo(FOREIGN_STOCK_YAHOO[ticker.toUpperCase()] ?? ticker));
        else {
          candidates.push(viaMoex('shares'), viaYahoo(ticker), viaYahoo(crypto));
          for (const s of ETF_SUFFIXES) candidates.push(viaYahoo(`${ticker}${s}`));
        }
        for (const c of candidates) { if (await c()) break; await sleep(100); }
        if (!src) src = { ticker, source: 'none', symbol: null, currency: null };
        await db.from('price_sources').upsert({ ...src, updated_at: new Date().toISOString() });
      }
      if (!points.length) {
        failed.push(ticker);
        // a source that gave nothing for a month, for a security not held: delisted -- dead from now on
        // (by the newest day stored, not a hole's start: a hole's fetch cut short by the run's time
        // took LSNGP and SGZH, priced daily, for dead -- 11.12.2026)
        const gone = !held.has(ticker) && (!newest.has(ticker) || newest.get(ticker)! < addDays(today(), -30));
        if (src && src.source !== 'none') await db.from('price_sources').update({ updated_at: new Date().toISOString(), ...(gone ? { source: 'none' } : {}) }).eq('ticker', ticker);
        return;
      }
      // a hole refetched and still empty: a real pause, not asked for again
      const hole = holed.get(ticker);
      if (hole && !points.some(p => p.day > hole && p.day <= addDays(hole, 46))) {
        await db.from('price_sources').update({ real_gap_from: [...(src?.real_gap_from ?? sources.get(ticker)?.real_gap_from ?? []), hole] }).eq('ticker', ticker);
      }
      const rows = [];
      // (the days stored since its first deal stay as they are, but for the last ones)
      const had = newest.has(ticker) ? earlier.get(ticker) : undefined, upTo = had ? addDays(newest.get(ticker)!, -OVERLAP_DAYS) : '';
      for (const p of points) {
        if (had && p.day >= had && p.day < upTo) continue;
        const rate = await fxOn(p.currency, p.day);
        // where the price came from: MOEX (shares or bonds), Yahoo, Bybit, or a constant
        const source = src.source.startsWith('moex') ? 'moex' : src.source;
        if (rate) rows.push({ ticker, day: p.day, price_usd: Math.round(p.price * rate * 1e6) / 1e6, source });
      }
      for (let i = 0; i < rows.length; i += 1000) {
        const { error } = await db.from('price_history').upsert(rows.slice(i, i + 1000));
        if (error) throw new Error(error.message);
      }
      done.push(`${ticker}:${rows.length}`);
      // all of it, not a fetch the run's time cut short
      if (again && timeLeft() > 5000) await db.from('price_sources').update({ refetch_from: null }).eq('ticker', ticker);
      await db.from('price_sources').update({ updated_at: new Date().toISOString() }).eq('ticker', ticker);
    };
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (next < queue.length && timeLeft() >= 8000) await one(queue[next++]);
    }));
    report.prices = done;
    report.no_price = failed;
    report.splits_changed = splitsFound;
    report.tickers_left = queue.length - done.length - failed.length;
    // Yahoo / Bybit / MOEX gave no history for these in this run (kept for the response and the function's log)
    if (failed.length) console.warn(`capital history: no price from Yahoo/Bybit/MOEX for ${failed.length}: ${failed.join(', ')}`);

    // 3. Ask the database to rebuild every user's history: pg_cron's
    // run_capital_refresh_step (migration 040) does it in the background,
    // a few minutes -- the whole history doesn't fit this function's time.
    // The report shows the previous rebuild's status.
    const users = [...new Set(trades.map(t => t.user_id))];
    const status: Record<string, unknown> = {};
    for (const u of users) {
      const { data: prev } = await db.from('capital_refresh_queue').select('*').eq('user_id', u).maybeSingle();
      const { error } = await db.rpc('request_capital_refresh', { p_user: u });
      status[u.slice(0, 8)] = error ? `error: ${error.message}`
        : { queued: true, previous: prev && { finished_at: prev.finished_at, rows: prev.rows_total, today_usd: prev.today_usd, running_from: prev.next_from } };
    }
    report.capital_refresh = status;
    report.seconds = Math.round((Date.now() - started) / 1000);
    return json(report);
  } catch (err) {
    return json({ ...report, error: String(err) }, 500);
  }
});
