// Supabase Edge Function: update-market-prices
//
// Daily fetcher for the `market_prices` table -- current, USD-converted
// prices for every ticker that can appear in ANY user's imported broker
// trades (see supabase/functions/import-trades-csv/index.ts and the
// `current_holdings` view in supabase/migrations/20250101000003_holdings_view.sql).
//
// This is a TypeScript port of the former erp_valuation/fetch_portfolio_prices.py
// script. That script (and the GitHub Actions workflow that ran it,
// .github/workflows/market_prices_update.yml) have been deleted -- this
// function is now the ONLY thing that updates market_prices, and it is
// triggered entirely from within Supabase via pg_cron + pg_net (see
// supabase/migrations/20250101000005_schedule_market_prices.sql), not
// GitHub Actions. The frontend (index.html) only ever reads the finished
// `portfolio_value_usd` view via supabase-js.
//
// Ticker universe
// ----------------
// Rather than hardcode the ticker list, this function first asks Supabase
// for the DISTINCT tickers actually present across all users' `trades`
// (via a service-role client, which bypasses RLS -- this is the one place
// in the repo that is allowed to see cross-user data, and it only ever
// reads the `ticker` column, never quantities/prices/user_id). That makes
// the function self-updating: any ticker in any future CSV import gets
// picked up automatically, with no code change.
//
// If that query fails or comes back empty, it falls back to SEED_TICKERS
// below -- the tickers observed in a real sample export, kept here only as
// a reasonable bootstrap/offline-dev set, not as the supported universe.
//
// Asset classes
// -------------
// Each ticker is classified into one of:
//   - moex: Russian shares, MOEX-listed ETFs/BPIFs, corporate bonds (ISIN
//     prefix RU000A...) and OFZ government bonds (ISIN prefix SU...).
//     Priced via the MOEX ISS API (iss.moex.com, free, no auth).
//   - crypto: BTC, ETH, or any other symbol that isn't conclusively MOEX
//     and resolves against Yahoo's <TICKER>-USD symbol (XAU/XAUT are
//     classified as gold instead, see isGold below).
//   - western_etf: UCITS ETFs (VUAA, VWCE, VWRA, CSPX, XSX6, ...) that
//     don't resolve on the plain Yahoo US endpoint -- resolved best-effort
//     by trying a handful of common exchange suffixes.
//   - us_stock: anything else, fetched from the plain Yahoo Finance chart
//     endpoint.
//
// Any ticker that fails to resolve anywhere is simply skipped (with a
// logged reason) -- it will show up in `current_holdings` with a quantity
// but no matching row in `market_prices`, and `portfolio_value_usd` already
// handles that gracefully (null price/value via a left join).
//
// Currency conversion
// --------------------
// MOEX prices in RUB are converted to USD using the latest official
// Bank of Russia (CBR) USD/RUB rate, fetched fresh from CBR's XML API on
// every run (an Edge Function has no access to this repo's
// data/usd_rub_history.csv, which is what the Python version reused --
// so this hits the same ultimate data source, CBR, directly instead). Any
// other native currency (EUR for most Western ETFs, but also e.g. CNY for
// some MOEX-listed corporate bonds) is converted generically via Yahoo's
// <CCY>USD=X pair, fetched on demand and cached per run.
//
// Invocation
// ----------
// Two ways, both handled identically (no end-user JWT is required or
// checked -- there is no per-user context for a market-data refresh):
//   (a) pg_cron, on a daily schedule, via net.http_post with the service
//       role key as a bearer token (see the scheduling migration). This
//       function is deployed with --no-verify-jwt (see
//       .github/workflows/supabase_deploy.yml), so Supabase's
//       platform-level JWT gate doesn't reject the cron caller, which has
//       no end-user session to present.
//   (b) Manually, e.g. `supabase functions invoke update-market-prices`,
//       for testing -- also with the service role (or anon) key as bearer.
//
// This function ALWAYS uses its own service-role client (from the
// SUPABASE_SERVICE_ROLE_KEY env var Supabase injects automatically into
// every Edge Function) to read trades and write market_prices, regardless
// of which key the caller authenticated with -- this table is not
// per-user data, and the anon key cannot write to it (see the migration's
// RLS policy).

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { fromCron, notFromCron } from '../_shared/cron_auth.ts';
import { ruFetch } from '../_shared/russian_root_ca.ts';
import { requestCapitalRefreshAll } from '../_shared/capital_refresh.ts';

const MOEX_ISS_BASE = 'https://iss.moex.com/iss';
const YAHOO_CHART_BASE = 'https://query1.finance.yahoo.com/v8/finance/chart';
const CBR_DYNAMIC_URL = 'https://www.cbr.ru/scripts/XML_dynamic.asp';
const CBR_USD_CODE = 'R01235';

// A MOEX request from Supabase's servers now and then hangs and the retry
// answers at once: 20 s a hang put the run past the function's 150 s
// (27.10.2026 on, a hang every few tickers over 107). Every source answers in well
// under a second otherwise.
const REQUEST_TIMEOUT_MS = 6_000;
const CBR_TIMEOUT_MS = 20_000;
const HTTP_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
};

// The "My Portfolio" tab's target-weight tickers (US_STOCK_TICKERS /
// RU_STOCK_TICKERS in index.html) -- kept in sync manually, same as
// SEED_TICKERS below. Always fetched in addition to whatever's actually in
// `trades`, so a ticker that's in the target allocation but not yet held
// (e.g. current=$0, waiting to be bought) still gets a real price instead
// of showing "n/a" in the Price / share column and being unbuyable by the
// lot-aware allocator.
const TARGET_UNIVERSE_TICKERS = [
  'SBER', 'YDEX', 'T', 'DOMRF', 'TRND', 'OZON', 'AKME', 'AKFN', 'ROSN', 'VTBR', 'GMKN', 'PLZL', 'IRAO', 'VKCO',
  'GOOGL', 'NVDA', 'LLY', 'CAT', 'LIN', 'GE', 'AMZN', 'WMT', 'XOM', 'NEE', 'PLD',
  'JPM', 'BRK-B', 'JNJ', 'META', 'V', 'MA', 'HOOD', 'MSFT', 'AAPL', 'ABBV',
  'TSLA', 'HD', 'PG', 'KO', 'SHEL', 'CVX', 'SHW', 'DUK', 'AMT', 'SOFI', 'XYZ',
  'INTC', 'SPCX', 'FCX', 'SO', 'EQIX',
  // Alfa's yuan funds, for the salary plan's brokers' cash (index.html MP_RU_BROKER_FUNDS)
  'AKGP', 'AKMC',
  // every company of the quality rating (data/quality_inputs.json): the Stock quality tab's selections can make
  // any of them a base (the US / RU Stocks tabs' checkboxes) -- Russian ones on MOEX:
  'MDMG', 'GEMC', 'PRMD', 'OZPH', 'APTK', 'HEAD', 'ASTR', 'CHMF', 'PHOR', 'NLMK', 'MOEX', 'NVTK',
  'POSI', 'LKOH', 'CNRU', 'NMTP', 'ELFV', 'LSNGP', 'MRKC', 'SNGSP', 'X5', 'MTSS', 'MGNT', 'GAZP',
  'TRNFP', 'SMLT', 'AFKS', 'RUAL', 'MTLR', 'SGZH', 'ETLN', 'RTKM', 'LSRG', 'AFLT',
  // and foreign ones on Yahoo (a listing outside the US through FOREIGN_STOCK_YAHOO):
  'CPRT', 'VEEV', 'ASML', 'TSM', 'COST', 'VRTX', 'MNST', 'ANET', 'MEDP', 'ODFL', 'PAYC', 'ADBE',
  'MCO', 'FAST', 'ISRG', 'FTNT', 'IBKR', 'UI', 'REGN', 'GRMN', 'SPGI', 'BKNG', 'MSCI', 'FICO',
  'NBIS', 'PSA', 'AEP', 'ADI', 'ECL', 'AI', 'GIVN', 'SHINETSU', 'ANT', 'AVGO', 'MU', 'AMD',
  'CSCO', 'PLTR', 'BAC', 'WFC', 'MS', 'GS', 'C', 'LRCX', 'AMAT', 'KLAC', 'MRK', 'UNH',
  'NFLX', 'PANW', 'PM', 'RTX', 'ORCL', 'GEV', 'TXN', 'CRWD', 'SNDK', 'TMO', 'AMGN', 'IBM',
  'CRM', 'VZ', 'APH', 'MRVL', 'STX', 'DIS', 'PEP', 'ABT', 'MCD', 'GILD', 'SAMSUNG', 'HSBA',
  'ROG', 'SKHYNIX', 'NOVN', 'TSEM', 'AZN', 'NESN', 'SIE', 'SAP', 'SAN', 'SU', 'ALV', 'TTE',
  'RR', 'BBVA', 'UBSG', 'TENCENT', 'ABBN', 'IBE', 'UCG', 'SAF', 'ULVR', 'NOVO', 'KSPI',
];

// Bootstrap/offline-dev ticker set only -- used solely as a fallback when
// the Supabase distinct-ticker query is unavailable or empty. NOT the
// supported universe; see module docstring.
const SEED_TICKERS = [
  'AKFN', 'AKMB', 'AKME', 'AKMM', 'AMNY', 'CSPX', 'DOMRF', 'GMKN', 'GOOGL',
  'IRAO', 'META', 'MSFT', 'MU', 'NVDA', 'OZON', 'PLZL', 'ROSN',
  'RU000A1008Y3', 'RU000A103661', 'RU000A1043K9', 'RU000A105104',
  'RU000A1057D4', 'RU000A105L27', 'RU000A1069P3', 'RU000A10AAQ4',
  'RU000A10ANZ8', 'RU000A10AZ45', 'RU000A10C5L7', 'RU000A10CKZ0',
  'RU000A10CMT9', 'RU000A10D2Y6', 'RU000A10D3S6', 'RU000A10D616',
  'RU000A10DD30', 'RU000A10DDR0', 'RU000A10DT08', 'RU000A10E6D0',
  'RU000A10EA08', 'RU000A10EF52', 'RU000A10EMU3', 'RU000A10EYG7',
  'RU000A10EYY0', 'RU000A10F7L0', 'RU000A10F827', 'SAFE', 'SBBY', 'SBER',
  'SBMM', 'SNAP', 'SPCX', 'SU26212RMFS9', 'SU26237RMFS6', 'SU26244RMFS2',
  'SU26246RMFS7', 'SU26247RMFS5', 'SU26248RMFS3', 'SU26251RMFS7',
  'SU29007RMFS0', 'SU29008RMFS8', 'SU29015RMFS3', 'SU29020RMFS3',
  'SU29021RMFS1', 'T', 'TBRU', 'TLCB', 'TRND', 'TSEM', 'VTBR', 'VUAA',
  'VWCE', 'VWRA', 'WMT', 'XSX6', 'YDEX',
  'BTC', 'ETH', 'XAU', 'XAUT',
];

// ISIN prefixes that identify MOEX-traded debt instruments generically.
const MOEX_OFZ_ISIN_PREFIX = 'SU';
const MOEX_CORP_BOND_ISIN_PREFIX = 'RU000A';

// Yahoo suffixes tried, in order, for Western-exchange ETFs that don't
// resolve on the plain (US) Yahoo symbol. Best-effort: whichever responds
// first with a real price wins -- but a UCITS ETF often lists on several
// of these exchanges at once in different currencies (e.g. XSX6 trades on
// both LSE in GBp and Xetra in EUR), and this list has no way to know
// which specific listing a given user actually holds; it just picks
// whichever exchange happens to be tried first (.L) and answers fastest.
// WESTERN_ETF_EXCHANGE_OVERRIDE lets a specific ticker skip the generic
// suffix search entirely and go straight to the listing the user actually
// holds -- user-confirmed, same pattern as UNDERLYING_CURRENCY_BY_TICKER.
const WESTERN_ETF_SUFFIXES = ['.L', '.DE', '.AS', '.SW', '.MI', '.PA'];
const WESTERN_ETF_EXCHANGE_OVERRIDE: Record<string, string> = { XSX6: '.DE' };

// Yahoo symbol overrides for crypto/metal tickers that don't follow the
// plain <TICKER>-USD convention.
const CRYPTO_YAHOO_OVERRIDES: Record<string, string> = {
  // Gold spot has no Yahoo FX symbol ("XAUUSD=X" returns nothing). COMEX
  // futures (GC=F) were used before, but that's the next delivery month --
  // ~1% above today's price (carry to e.g. December). PAX Gold is a token
  // backed 1:1 by a troy ounce, so it trades at spot (26.09.2026: PAXG
  // 4279.28, XAUT 4280.21, GC=F 4321.20).
  XAU: 'PAXG-USD',
  TAO: 'TAO22974-USD', // Bittensor; plain "TAO-USD" doesn't exist on Yahoo
  ADI: 'ADI38185-USD', // ADI Chain token (Telegram Wallet); plain "ADI" is Analog Devices
  MON: 'MON30495-USD', // Monad (Revolut crypto); plain "MON-USD" is an unrelated coin
  MEW: 'MEW30126-USD', // cat in a dogs world (Revolut crypto)
};
const KNOWN_CRYPTO_TICKERS = new Set([
  'BTC', 'ETH', 'XAU', 'XAUT', 'SOL', 'USDT', 'USDC', 'BNB', 'XRP', 'DOGE', 'ADA', 'TON',
  // TRON (Trust Wallet, synced by sync-crypto-wallets). Must be listed here:
  // unlisted, "TRX" would resolve to TRX Gold Corp on NYSE American.
  'TRX',
  // Stablecoins that pass through Bybit (import-bybit).
  'DAI', 'USDS',
  // Crypto.com (import-crypto-com): Bittensor (staked) and Cronos.
  'TAO', 'CRO',
  // Telegram Wallet (import-telegram-wallet): Gram (prev. Toncoin, Yahoo
  // "GRAM-USD"), ADI, and Flare / Stellar that passed through it. Unlisted,
  // "ADI" and "FLR" would resolve to NYSE stocks.
  'GRAM', 'ADI', 'FLR', 'XLM',
  // Binance (import-binance): EthereumPoW, airdropped in 2022. Unlisted,
  // "ETHW" would resolve to the Bitwise Ethereum ETF.
  'ETHW',
  // Revolut crypto (import-revolut-crypto): Learn rewards. Unlisted, "MON"
  // would resolve to a US stock.
  'MON', 'ZKJ', 'MEW', 'VET',
]);

// Only these ISS "group" values represent an instrument actually traded on
// a real cash equities/bonds market (as opposed to an index/iNAV
// calculation, an OTC/repo quote board, an FX cross, a derivative, etc.).
// The free-text `q=` search matches loosely (e.g. searching "GOOGL" also
// turns up an unrelated OTC quote board entry, "MU" turns up an RTSI index
// basket) -- restricting to these groups plus an exact SECID match is what
// keeps that noise from being mistaken for a real MOEX-traded instrument.
const MOEX_TRADEABLE_GROUPS = new Set(['stock_shares', 'stock_ppif', 'stock_bonds']);

// MOEX's CURRENCYID/FACEUNIT uses 'SUR' as its internal code for Russian
// rubles (a holdover from the pre-1998 ruble); normalized to the standard
// ISO code 'RUB' before storing/displaying it.
function normalizeCurrency(currency: string | null | undefined): string | null {
  if (!currency) return currency ?? null;
  return currency.toUpperCase() === 'SUR' ? 'RUB' : currency;
}

// Yahoo quotes some exchanges in a minor unit rather than the major
// currency unit, and marks that with a lowercase second letter in the
// currency code (its normal codes are all-uppercase ISO-4217, e.g. "USD",
// "EUR"). Confirmed via a real fetch: XSX6 on the LSE (XSX6.L) comes back
// as currency "GBp" (pence, 1/100 GBP) with a price in the thousands, NOT
// "GBP" -- treating that as whole pounds would inflate the USD value
// ~100x. Divide by 100 and use the major-unit ISO code for the FX lookup.
const MINOR_UNIT_CURRENCIES: Record<string, string> = { GBp: 'GBP', ZAc: 'ZAR', ILa: 'ILS' };

// Maps a possibly-minor-unit Yahoo currency code to its major-unit ISO
// equivalent for STORAGE/display purposes (e.g. in market_prices.currency
// and .underlying_currency) -- distinct from toUsd()'s own normalization,
// which additionally rescales the price by /100. Without this, the same
// underlying currency (GBP) could be written as two different strings
// ("GBP" for one ticker, "GBp" for another) depending on which exchange
// quoted it, splitting what should be one currency bucket into two in any
// grouping/breakdown (e.g. the "broker x currency" summary table).
function normalizeMinorUnitCurrency(currency: string | null): string | null {
  if (currency === null) return null;
  return MINOR_UNIT_CURRENCIES[currency] ?? currency;
}

function log(msg: string): void {
  console.log(msg);
}

// When this run started (runUpdate): the MOEX search stops taking new
// tickers past MOEX_SEARCH_BUDGET_MS, so a slow MOEX day (its requests
// hanging, 29.10.2026) still writes every price found -- the rest keep
// yesterday's -- instead of the function being killed at 150 s with none.
let runStarted = Date.now();
// (60 s: a search in flight then may still take its ~20 s of retries, and
// Yahoo and the writes come after)
const MOEX_SEARCH_BUDGET_MS = 60_000;
// The leftover Yahoo loop starts no ticker past this (one takes up to ~12 s,
// then the last write): the function is killed at 150 s.
const LEFTOVER_BUDGET_MS = 115_000;

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchText(url: string, retries = 2): Promise<string | null> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      // (the timer runs on through the body: MOEX sends the headers and then,
      // now and then, nothing -- with it cleared here a read hung for good and
      // the run was killed at 150 s, 29.10.2026)
      // (MOEX: its certificate is the Russian root's since 23.11.2026)
      const resp = await (url.startsWith(MOEX_ISS_BASE) ? ruFetch : fetch)(url, { headers: HTTP_HEADERS, signal: controller.signal });
      if (!resp.ok) {
        lastErr = new Error(`HTTP ${resp.status}`);
        await resp.body?.cancel();
      } else {
        return await resp.text();
      }
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(timer);
    }
    await sleep(500);
  }
  log(`  fetch failed for ${url}: ${String(lastErr)}`);
  return null;
}

// deno-lint-ignore no-explicit-any
async function fetchJson(url: string): Promise<any | null> {
  const text = await fetchText(url);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch (e) {
    log(`  bad JSON from ${url}: ${String(e)}`);
    return null;
  }
}

// ---------------------------------------------------------------------------
// USD/RUB conversion -- fetched live from the Bank of Russia (CBR) XML API,
// the same ultimate data source usd_rub_tracker/scripts/update_usd_rub.py
// uses to build data/usd_rub_history.csv. An Edge Function can't read that
// CSV (it isn't part of this deployment), so this hits CBR directly and
// takes the single most recently published rate.
// ---------------------------------------------------------------------------

function ddmmyyyy(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

async function latestUsdRubRate(): Promise<number | null> {
  const today = new Date();
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 10);
  const end = new Date(today);
  end.setUTCDate(end.getUTCDate() + 1);

  const url = `${CBR_DYNAMIC_URL}?date_req1=${ddmmyyyy(start)}&date_req2=${ddmmyyyy(end)}&VAL_NM_RQ=${CBR_USD_CODE}`;
  const controller = new AbortController();
  // (cbr.ru is slow, not hanging: 6 s missed it and every rouble price was
  // skipped, 29.10.2026 -- it keeps its 20 s)
  const timer = setTimeout(() => controller.abort(), CBR_TIMEOUT_MS);
  let buf: ArrayBuffer;
  try {
    const resp = await fetch(url, { headers: HTTP_HEADERS, signal: controller.signal });
    if (!resp.ok) {
      log(`  CBR fetch failed: HTTP ${resp.status}`);
      return null;
    }
    buf = await resp.arrayBuffer();
  } catch (e) {
    log(`  CBR fetch failed: ${String(e)}`);
    return null;
  } finally {
    clearTimeout(timer);
  }

  // CBR serves windows-1251-encoded XML.
  const text = new TextDecoder('windows-1251').decode(buf);
  const records = [...text.matchAll(/<Record Date="(\d{2})\.(\d{2})\.(\d{4})"[^>]*>[\s\S]*?<Value>([\d,]+)<\/Value>/g)];
  if (!records.length) return null;
  // The rate in force today: the last record dated on or before today (UTC).
  // CBR publishes the next business day's rate in advance, dated that day;
  // using it for today made market_prices disagree with fx_history (which
  // values the same day with the rate dated on or before it, the weekend's
  // rate for a Monday).
  const todayIso = new Date().toISOString().slice(0, 10);
  const inForce = records.filter((m) => `${m[3]}-${m[2]}-${m[1]}` <= todayIso);
  const last = (inForce.length ? inForce : records)[(inForce.length ? inForce : records).length - 1];
  const rate = parseFloat(last[4].replace(',', '.'));
  return Number.isNaN(rate) ? null : rate;
}

// ---------------------------------------------------------------------------
// Ticker classification
// ---------------------------------------------------------------------------

type TickerClass = 'moex_ofz' | 'moex_bond' | 'moex_share_or_etf_or_other' | 'crypto' | 'deposit' | 'savings' | 'stablecoin' | 'money_market_fund' | 'cfa' | 'blocked';

// A bank deposit/savings account is represented as a synthetic ticker,
// not an ISIN or a real listed instrument -- e.g. "DEPOSIT:Revolut" for
// Revolut Instant Access Savings. `DEPOSIT_PREFIX_LEGACY_CYRILLIC` covers
// an older ticker convention ("ВКЛАД:Т16%13", bank name/rate/term) already
// present in this user's existing trades from Snowball -- kept working
// rather than requiring a data migration, but new imports use the English
// prefix. Either way, the actual currency lives in that trade's own
// `currency` column, not encoded into the ticker string, since `trades`
// already has a column for exactly that (see fetchDepositCurrencies
// below). `quantity` in `trades` is not a share count -- it's already the
// balance itself, in whatever currency that trade recorded -- so there is
// no per-unit "price" to look up; it just needs an FX conversion factor to
// USD. See how this is used below: price_usd is set via
// fxRateToUsd(currency, ...) so quantity * price_usd (the standard formula
// every other asset class uses) yields the correct USD value without any
// special-casing in the `portfolio_value_usd` view.
const DEPOSIT_PREFIX = 'DEPOSIT:';
const DEPOSIT_PREFIX_LEGACY_CYRILLIC = 'ВКЛАД:';
// A savings account -- money withdrawable at any time without losing
// anything (Yandex "Сейв", T-Bank/Alfa/Ozon накопительные счета, Revolut
// Instant Access Savings) -- is the same kind of synthetic ticker, priced
// the same way, but with its own prefix so it gets instrument_type
// 'liquid' ("liquid assets" column) instead of 'deposit' (a term deposit
// whose early withdrawal loses interest). See
// 20250101000012_savings_and_credit_classes.sql.
const SAVINGS_PREFIX = 'SAVINGS:';
// A digital financial asset (ЦФА, e.g. on Atomyze -- import-atomyze) has no
// market to quote it: "CFA:<ticker>" is priced at its nominal (the price of
// its latest buy in `trades`) plus accrued income, like a bond's NKD: the
// latest payout per unit (its `dividend` trade's price) x days since that
// payout / days of the last payout period (30 until there are two payouts),
// never more than one payout. A debt ЦФА is bond-like (fixed nominal,
// periodic payouts), so it's a bond.
const CFA_PREFIX = 'CFA:';
// Blocked securities (T-Bank's blocked-assets agreement -- import-tbank-broker
// writes them as "BLOCKED:<ticker>") count at zero (user's rule): price 0,
// so they're valued, just at nothing.
const BLOCKED_PREFIX = 'BLOCKED:';
// US-dollar stablecoins count as plain US dollars wherever they're held
// (exchange, on-chain wallet, Snowball -- user's rule): priced exactly 1 USD,
// instrument_type 'cash', underlying currency USD, so they land in the USD
// column and the cash column rather than under crypto. Stablecoins earning
// interest are recorded under a SAVINGS:<account> USD ticker instead (see
// import-bybit), which makes them liquid assets.
const STABLECOIN_TICKERS = new Set(['USDT', 'USDC', 'DAI', 'USDS', 'USDE', 'FDUSD', 'PYUSD', 'TUSD', 'BUSD', 'USDP']);

// Revolut's Flexible Cash Funds are money-market funds (Fidelity
// Institutional Liquidity Fund plc share classes) whose ticker is the
// fund's own ISIN -- not a MOEX or Yahoo-listed instrument, so the generic
// "everything else" resolution path below would spend requests searching
// for it as a US stock/ETF and never find it. Its per-unit price is
// pinned at ~1.00 in its own currency by design (a money-market fund keeps
// its NAV stable, unlike a bond whose price floats with rates), so like a
// bank deposit it only needs an FX conversion, not a real price lookup --
// see the money-market handling below, which mirrors the deposit one.
// User-confirmed list of the three share classes actually held (USD/GBP/
// EUR Class R); a new share class would need to be added here.
const MONEY_MARKET_FUND_ISINS = new Set(['IE000H9J0QX4', 'IE0002RUHW32', 'IE000AZVL3K0']);

// MOEX-listed bond/money-market ETFs (BPIFs) whose holdings are bonds/cash
// instruments, not equities -- but which the generic MOEX group classifier
// (stock_ppif) can't distinguish from an equity ETF like AKME/AKFN/TRND,
// since MOEX's API only exposes an instrument-type code, not the fund's
// underlying asset class. User-confirmed list (from their broker's own
// bond-portfolio breakdown) rather than guessed from fund names, since
// name-based heuristics (e.g. matching "облигации") miss cases like SBBY
// ("БПИФ Фонд Инструменты в юанях" -- no "bond" in the name at all, but
// it's a bond fund) and would need constant upkeep as new funds list.
const MOEX_BOND_ETF_TICKERS = new Set(['TBRU', 'SAFE', 'SBMM', 'AKMB', 'AKMM', 'TLCB', 'SBBY', 'AMNY', 'AKGP', 'AKMC', 'SBCN']);

// Of those, the money-market ones -- withdrawable at any time without loss,
// so they go to the "liquid assets" column (instrument_type 'liquid',
// asset_class 'money_market_fund', same as Revolut's funds) instead of
// 'bond'. User-confirmed: SBMM (Первая Сберегательный), AKMM (Альфа
// Денежный рынок), AMNY (АТОН Накопительный в юанях), AKMC (Альфа-Капитал
// Денежный рынок Юани); SBCN (Первая Сберегательный в юанях) as SBMM. SAFE / TBRU / AKMB / TLCB / SBBY / AKGP stay bonds.
const MOEX_MONEY_MARKET_ETF_TICKERS = new Set(['SBMM', 'AKMM', 'AMNY', 'AKMC', 'SBCN']);

// MOEX gold funds -- gold, wherever it's counted (user's rule, 23.11.2026): T-Capital's TGLD.
const MOEX_GOLD_ETF_TICKERS = new Set(['TGLD']);

function moexFundAssetClass(ticker: string): string {
  const t = ticker.toUpperCase();
  if (MOEX_GOLD_ETF_TICKERS.has(t)) return 'gold';
  if (MOEX_MONEY_MARKET_ETF_TICKERS.has(t)) return 'money_market_fund';
  return MOEX_BOND_ETF_TICKERS.has(t) ? 'moex_bond_etf' : 'moex_share_or_etf';
}

// Of the bond ETFs above, SBBY, TLCB and AMNY specifically hold CNY/foreign-
// currency bonds even though MOEX quotes their per-unit price in RUB.
// `currency` always stores the honest MOEX quote currency (RUB for all);
// this maps a ticker to what its holdings are actually denominated in,
// written to the separate `underlying_currency` column instead, so
// RUB-vs-non-RUB groupings downstream (e.g. the My Portfolio "CNY weight"
// chart) can tell the two apart without `currency` itself lying about the
// quote. User-confirmed list. AKGP (Альфа-Капитал Управляемые валютные
// облигации -- replacement bonds in dollars / euros and yuan bonds) and AKMC
// count as yuan too: Alfa's yuan side (30.10.2026).
const UNDERLYING_CURRENCY_BY_TICKER: Record<string, string> = { SBBY: 'CNY', TLCB: 'CNY', AMNY: 'CNY', AKGP: 'CNY', AKMC: 'CNY', SBCN: 'CNY' };

function classifyTicker(ticker: string): TickerClass {
  const t = ticker.toUpperCase();
  if (t.startsWith(SAVINGS_PREFIX)) return 'savings';
  if (t.startsWith(CFA_PREFIX)) return 'cfa';
  if (t.startsWith(BLOCKED_PREFIX)) return 'blocked';
  if (STABLECOIN_TICKERS.has(t)) return 'stablecoin';
  if (t.startsWith(DEPOSIT_PREFIX) || t.startsWith(DEPOSIT_PREFIX_LEGACY_CYRILLIC)) return 'deposit';
  if (MONEY_MARKET_FUND_ISINS.has(t)) return 'money_market_fund';
  if (KNOWN_CRYPTO_TICKERS.has(t)) return 'crypto';
  if (t.startsWith(MOEX_CORP_BOND_ISIN_PREFIX)) return 'moex_bond';
  if (t.startsWith(MOEX_OFZ_ISIN_PREFIX) && t.length >= 10 && /\d/.test(t)) return 'moex_ofz';
  // Everything else: try MOEX shares/ETFs first (cheap, single request per
  // batch), fall back to US/crypto/Western-ETF resolution via Yahoo.
  return 'moex_share_or_etf_or_other';
}

// ---------------------------------------------------------------------------
// MOEX ISS fetching
// ---------------------------------------------------------------------------

interface MoexPriceInfo {
  price_rub: number;
  currency: string | null;
  as_of: string | null;
  lot_size?: number | null;   // TQBR's LOTSIZE (shares and funds)
}

// MOEX ISS responses are columnar (parallel `columns`/`data` arrays whose
// per-row values can be string | number | null depending on the column) --
// there is no fixed shape known ahead of time, so a loosely-typed row
// object is used throughout this section rather than `any`.
type MoexRow = Record<string, string | number | null>;

function rowsToObjects(cols: string[], rows: unknown[][]): MoexRow[] {
  return rows.map((row) => Object.fromEntries(cols.map((c, i) => [c, row[i]])) as MoexRow);
}

async function moexFetchSharesBatchOnBoard(tickers: string[], board: string): Promise<Record<string, MoexPriceInfo>> {
  if (!tickers.length) return {};
  const out: Record<string, MoexPriceInfo> = {};
  const joined = tickers.join(',');
  const url =
    `${MOEX_ISS_BASE}/engines/stock/markets/shares/boards/${board}/securities.json` +
    `?securities=${encodeURIComponent(joined)}&iss.meta=off&iss.only=securities,marketdata`;
  const data = await fetchJson(url);
  if (!data) return out;

  const secCols: string[] = data.securities?.columns ?? [];
  const secRows: unknown[][] = data.securities?.data ?? [];
  const secs = rowsToObjects(secCols, secRows);
  const secBySecid: Record<string, MoexRow> = Object.fromEntries(secs.map((s) => [s.SECID, s]));

  const mdCols: string[] = data.marketdata?.columns ?? [];
  const mdRows: unknown[][] = data.marketdata?.data ?? [];
  const mds = rowsToObjects(mdCols, mdRows);
  const mdBySecid: Record<string, MoexRow> = Object.fromEntries(mds.map((m) => [m.SECID, m]));

  for (const [secid, sec] of Object.entries(secBySecid)) {
    const md = mdBySecid[secid] ?? {};
    const price = md.LAST ?? sec.PREVLEGALCLOSEPRICE ?? sec.PREVPRICE;
    if (price === null || price === undefined) continue;
    out[secid] = {
      price_rub: Number(price),
      currency: String(sec.CURRENCYID ?? 'RUB'),
      as_of: sec.PREVDATE === null || sec.PREVDATE === undefined ? null : String(sec.PREVDATE),
      lot_size: Number(sec.LOTSIZE) || null,
    };
  }
  return out;
}

function moexFetchSharesBatch(tickers: string[]): Promise<Record<string, MoexPriceInfo>> {
  // Covers ordinary shares AND MOEX-listed ETFs/BPIFs, which also trade on
  // TQBR (confirmed via ISS securities search, e.g. AKFN/AKMB/TRND).
  return moexFetchSharesBatchOnBoard(tickers, 'TQBR');
}

interface MoexSearchHit {
  secid: string;
  group: string;
  type?: string;
  primary_boardid?: string;
  marketprice_boardid?: string;
}

async function moexResolveViaSearch(ticker: string): Promise<MoexSearchHit | null> {
  // Generic fallback: /iss/securities.json?q=TICKER tells us which
  // engine/market/board this instrument actually trades on (SECID may
  // differ from the query, e.g. bonds are keyed by ISIN). Deliberately
  // strict: requires an exact (case-insensitive) SECID match AND a real
  // tradeable group -- a loose/fuzzy match on an index/OTC/repo board is
  // rejected outright rather than risking a wrong price for an unrelated
  // instrument (e.g. US tickers like GOOGL/MSFT/NVDA/MU/META/SNAP
  // superficially "match" unrelated MOEX OTC quote boards or index
  // baskets and must NOT be treated as MOEX securities).
  const data = await fetchJson(`${MOEX_ISS_BASE}/securities.json?q=${encodeURIComponent(ticker)}&iss.meta=off`);
  if (!data) return null;
  const cols: string[] = data.securities?.columns ?? [];
  const rows: unknown[][] = data.securities?.data ?? [];
  const candidates = rowsToObjects(cols, rows);
  const exact = candidates.filter(
    (c) =>
      String(c.secid ?? '').toUpperCase() === ticker.toUpperCase() &&
      MOEX_TRADEABLE_GROUPS.has(String(c.group ?? '')) &&
      c.primary_boardid,
  );
  const hit = exact[0];
  if (!hit) return null;
  return {
    secid: String(hit.secid),
    group: String(hit.group ?? ''),
    type: hit.type === undefined || hit.type === null ? undefined : String(hit.type),
    primary_boardid: hit.primary_boardid === undefined || hit.primary_boardid === null ? undefined : String(hit.primary_boardid),
    marketprice_boardid: hit.marketprice_boardid === undefined || hit.marketprice_boardid === null ? undefined : String(hit.marketprice_boardid),
  };
}

async function moexListTradedBoards(secid: string): Promise<string[]> {
  // /iss/securities/{secid}.json lists EVERY board a security has ever
  // been listed on, across every market -- this narrows that down to
  // boards worth trying for a price: still-tradeable (is_traded=1), on
  // the actual "shares" market, ordered so the primary board is tried
  // first. Needed because `primary_boardid` from the search endpoint is
  // sometimes stale/wrong for an instrument that has since moved its main
  // liquidity to a different board (e.g. a CNY-denominated BPIF whose
  // real board is TQTY, not TQBR).
  const data = await fetchJson(`${MOEX_ISS_BASE}/securities/${encodeURIComponent(secid)}.json?iss.meta=off&iss.only=boards`);
  if (!data) return [];
  const cols: string[] = data.boards?.columns ?? [];
  const rows: unknown[][] = data.boards?.data ?? [];
  const boards = rowsToObjects(cols, rows);
  const tradeable = boards.filter((b) => b.is_traded === 1 && b.market === 'shares');
  tradeable.sort((a, b) => (a.is_primary === 1 ? 0 : 1) - (b.is_primary === 1 ? 0 : 1));
  return tradeable.map((b) => b.boardid as string);
}

async function moexFetchBond(secid: string, board: string): Promise<MoexPriceInfo | null> {
  // Bonds are quoted as a % of face value, not an absolute price, so the
  // value per unit is FACEVALUE * price_pct / 100 plus the accrued coupon
  // (NKD -- ACCRUEDINT, or ACCINT on a history row), the "dirty" price a
  // sale would actually fetch (user's choice: count NKD for every bond).
  // Coupons already paid are separate cash flows; NKD is the part not yet
  // paid, so nothing is counted twice.
  const market = 'bonds';
  const url =
    `${MOEX_ISS_BASE}/engines/stock/markets/${market}/boards/${board}/securities/${encodeURIComponent(secid)}.json` +
    `?iss.meta=off&iss.only=securities,marketdata`;
  const data = await fetchJson(url);

  let pricePct: string | number | null = null;
  let facevalue: string | number | null = null;
  let currency: string | number | null = 'RUB';
  let asOf: string | number | null = null;
  let accrued: string | number | null = null;

  if (data) {
    const secCols: string[] = data.securities?.columns ?? [];
    const secRows: unknown[][] = data.securities?.data ?? [];
    const mdCols: string[] = data.marketdata?.columns ?? [];
    const mdRows: unknown[][] = data.marketdata?.data ?? [];
    if (secRows.length) {
      const sec = rowsToObjects(secCols, secRows)[0];
      facevalue = sec.FACEVALUE;
      currency = sec.FACEUNIT ?? sec.CURRENCYID ?? 'RUB';
      asOf = sec.PREVDATE ?? null;
      pricePct = sec.PREVPRICE;
      accrued = sec.ACCRUEDINT ?? null;
    }
    if (mdRows.length) {
      const md = rowsToObjects(mdCols, mdRows)[0];
      if (md.LAST !== null && md.LAST !== undefined) {
        pricePct = md.LAST;
      }
    }
  }

  if (pricePct === null || pricePct === undefined || facevalue === null || facevalue === undefined) {
    // Not currently traded (matured/delisted/illiquid) -- fall back to
    // the most recent historical session on this board.
    const histUrl =
      `${MOEX_ISS_BASE}/history/engines/stock/markets/${market}/boards/${board}` +
      `/securities/${encodeURIComponent(secid)}.json?iss.meta=off&sort_order=desc&limit=1`;
    const hist = await fetchJson(histUrl);
    if (!hist) return null;
    const cols: string[] = hist.history?.columns ?? [];
    const rows: unknown[][] = hist.history?.data ?? [];
    if (!rows.length) return null;
    const row = rowsToObjects(cols, rows)[0];
    facevalue = facevalue ?? row.FACEVALUE;
    currency = row.FACEUNIT ?? currency;
    asOf = row.TRADEDATE ?? null;
    pricePct = row.LEGALCLOSEPRICE ?? row.CLOSE ?? row.MARKETPRICE2 ?? row.MARKETPRICE3;
    accrued = accrued ?? row.ACCINT ?? null;
  }

  if (pricePct === null || pricePct === undefined || facevalue === null || facevalue === undefined) {
    return null;
  }

  // ACCRUEDINT is in the board's settlement currency (CURRENCYID), not the
  // face's: a yuan bond on a rouble board (РУСАЛ БО05 on TQCB) gave 264.95
  // roubles of NKD, added to a yuan price as yuan -- 1262.87 CNY for a bond
  // at 100.12% (01.11.2026). Then the NKD is the one of a board settling in
  // the face's currency (TQOY: 21.92 CNY), or none.
  const ccyOf = (c: unknown) => (String(c ?? '').toUpperCase() === 'SUR' ? 'RUB' : String(c ?? '').toUpperCase());
  const settle = data?.securities?.data?.length
    ? ccyOf(rowsToObjects(data.securities.columns, data.securities.data)[0].CURRENCYID) : '';
  if (accrued !== null && settle && settle !== ccyOf(currency)) {
    const all = await fetchJson(`${MOEX_ISS_BASE}/engines/stock/markets/${market}/securities/${encodeURIComponent(secid)}.json` +
      '?iss.meta=off&iss.only=securities&securities.columns=BOARDID,CURRENCYID,ACCRUEDINT');
    const same = all ? rowsToObjects(all.securities?.columns ?? [], all.securities?.data ?? [])
      .find((r) => ccyOf(r.CURRENCYID) === ccyOf(currency) && r.ACCRUEDINT !== null) : undefined;
    accrued = same ? same.ACCRUEDINT : null;
  }

  const priceNative = Number(facevalue) * Number(pricePct) / 100.0 + (Number(accrued) || 0);
  return { price_rub: priceNative, currency: currency === null ? null : String(currency), as_of: asOf === null ? null : String(asOf) };
}

interface MoexResolved extends MoexPriceInfo {
  secid: string;
  asset_class: string;
}

async function fetchMoexPrices(tickers: string[]): Promise<Record<string, MoexResolved>> {
  // Resolves a mixed list of MOEX candidate tickers (shares, ETFs, corp
  // bonds, OFZ) to {price_rub, currency, as_of, secid, asset_class}. Tries
  // the cheap batched shares/ETF lookup first, then falls back to the
  // generic securities search (which reveals the correct
  // engine/market/board) for anything left over, including all bonds.
  const results: Record<string, MoexResolved> = {};

  log(`MOEX: batch share/ETF lookup for ${tickers.length} candidates...`);
  const shareHits = await moexFetchSharesBatch(tickers);
  for (const [t, info] of Object.entries(shareHits)) {
    const assetClass = moexFundAssetClass(t);
    results[t] = { ...info, secid: t, asset_class: assetClass };
  }
  const remaining = tickers.filter((t) => !(t in results));

  log(`MOEX: resolving ${remaining.length} remaining candidates via securities search...`);
  // Eight at a time: one by one, 2-3 requests each with MOEX hanging now and
  // then, the ~45 bonds alone ran past the function's 150 s (29.10.2026).
  const resolveOne = async (ticker: string) => {
    const info = await moexResolveViaSearch(ticker);
    if (info === null) {
      log(`  ${ticker}: not found on MOEX`);
      return;
    }
    const secid = info.secid;
    const board = info.marketprice_boardid || info.primary_boardid;
    const group = info.group ?? '';
    if (group === 'stock_bonds') {
      if (!board) {
        log(`  ${ticker}: MOEX bond found (${secid}) but no board`);
        return;
      }
      const bond = await moexFetchBond(secid, board);
      if (bond === null) {
        log(`  ${ticker}: MOEX bond found (${secid}/${board}) but no price data`);
        return;
      }
      const assetClass = info.type === 'ofz_bond' ? 'moex_ofz' : 'moex_bond';
      results[ticker] = { ...bond, secid, asset_class: assetClass };
    } else if (group === 'stock_shares' || group === 'stock_ppif' || group === 'stock_index') {
      // The board reported by the search endpoint isn't always where the
      // instrument actually has live/last-close data (e.g. a
      // CNY-denominated BPIF whose real liquidity is on TQTY, not the
      // nominal primary board TQBR) -- try every currently-tradeable
      // shares-market board for this secid until one returns a price.
      const otherBoards = (await moexListTradedBoards(secid)).filter((b) => b !== board);
      const boardsToTry = [...(board ? [board] : []), ...otherBoards];
      let hit: Record<string, MoexPriceInfo> | null = null;
      for (const candidateBoard of boardsToTry) {
        hit = await moexFetchSharesBatchOnBoard([secid], candidateBoard);
        if (hit[secid]) break;
        hit = null;
        await sleep(100);
      }
      if (!hit) {
        log(`  ${ticker}: MOEX security found (${secid}) but no market data on any board`);
        return;
      }
      const assetClass = moexFundAssetClass(ticker);
      results[ticker] = { ...hit[secid], secid, asset_class: assetClass };
    } else {
      log(`  ${ticker}: MOEX group '${group}' not handled, skipping`);
    }
    await sleep(150);
  };
  const queue = [...remaining];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let t = queue.shift(); t !== undefined; t = queue.shift()) {
      if (Date.now() - runStarted > MOEX_SEARCH_BUDGET_MS) { queue.unshift(t); break; }
      await resolveOne(t);
    }
  }));
  if (queue.length) log(`MOEX: out of time, ${queue.length} left at yesterday's price: ${queue.join(', ')}`);

  return results;
}

// ---------------------------------------------------------------------------
// Yahoo Finance fetching (US stocks, crypto/metals, Western ETFs)
// ---------------------------------------------------------------------------

interface YahooHit {
  price: number;
  currency: string | null;
  as_of: string | null;
  symbol?: string;
}

async function yahooFetchSymbol(symbol: string): Promise<YahooHit | null> {
  // Fetches meta (currency, regularMarketPrice, regularMarketTime) for a
  // single Yahoo chart symbol -- only needs the latest quote (meta
  // block), not the full daily series.
  const url = `${YAHOO_CHART_BASE}/${encodeURIComponent(symbol)}?range=5d&interval=1d`;
  const data = await fetchJson(url);
  if (!data) return null;
  const result = data.chart?.result?.[0];
  if (!result) return null;
  const meta = result.meta ?? {};
  const price = meta.regularMarketPrice;
  if (price === null || price === undefined) return null;
  const ts = meta.regularMarketTime;
  const asOf = ts ? new Date(ts * 1000).toISOString().slice(0, 10) : null;
  return { price: Number(price), currency: meta.currency ?? null, as_of: asOf, symbol: meta.symbol };
}

// a stock listed outside the US: its Yahoo symbol (the quality rating's, data/quality_inputs.json "yahoo"); a bare
// ticker would be another company there (AI is C3.ai, Air Liquide is AI.PA). The currency is converted below.
const FOREIGN_STOCK_YAHOO: Record<string, string> = {
  AI: 'AI.PA',
  GIVN: 'GIVN.SW',
  SHINETSU: '4063.T',
  SAMSUNG: '005930.KS',
  HSBA: 'HSBA.L',
  ROG: 'RO.SW',
  SKHYNIX: '000660.KS',
  NOVN: 'NOVN.SW',
  AZN: 'AZN.L',
  NESN: 'NESN.SW',
  SIE: 'SIE.DE',
  SAP: 'SAP.DE',
  SAN: 'SAN.MC',
  SU: 'SU.PA',
  ALV: 'ALV.DE',
  TTE: 'TTE.PA',
  RR: 'RR.L',
  BBVA: 'BBVA.MC',
  UBSG: 'UBSG.SW',
  TENCENT: '0700.HK',
  ABBN: 'ABBN.SW',
  IBE: 'IBE.MC',
  UCG: 'UCG.MI',
  SAF: 'SAF.PA',
  ULVR: 'ULVR.L',
  NOVO: 'NOVO-B.CO',
};

function fetchUsStockPrice(ticker: string): Promise<YahooHit | null> {
  return yahooFetchSymbol(FOREIGN_STOCK_YAHOO[ticker.toUpperCase()] ?? ticker);
}

// Crypto: Bybit's spot USDT pair first (its last price), Yahoo only for what Bybit doesn't list. Metals stay on Yahoo.
const METAL_TICKERS = new Set(['XAU', 'XAUT', 'PAXG']);
async function fetchCryptoPrice(ticker: string): Promise<YahooHit | null> {
  const t = ticker.toUpperCase();
  if (!METAL_TICKERS.has(t)) {
    try {
      const r = await fetch(`https://api.bybit.com/v5/market/tickers?category=spot&symbol=${encodeURIComponent(t + 'USDT')}`);
      const j = await r.json();
      const price = Number(j?.result?.list?.[0]?.lastPrice);
      if (j?.retCode === 0 && price > 0) return { price, currency: 'USD', as_of: new Date().toISOString(), symbol: `${t}USDT` };
    } catch { /* Yahoo below */ }
  }
  const symbol = CRYPTO_YAHOO_OVERRIDES[t] ?? `${t}-USD`;
  return yahooFetchSymbol(symbol);
}

async function fetchWesternEtfPrice(ticker: string): Promise<YahooHit | null> {
  const override = WESTERN_ETF_EXCHANGE_OVERRIDE[ticker.toUpperCase()];
  if (override) {
    const hit = await yahooFetchSymbol(`${ticker}${override}`);
    return hit ? { ...hit, symbol: hit.symbol ?? `${ticker}${override}` } : null;
  }
  // Best-effort: try common UCITS-ETF exchange suffixes in turn, use
  // whichever first returns a valid quote.
  for (const suffix of WESTERN_ETF_SUFFIXES) {
    const hit = await yahooFetchSymbol(`${ticker}${suffix}`);
    if (hit !== null) {
      return { ...hit, symbol: hit.symbol ?? `${ticker}${suffix}` };
    }
    await sleep(100);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Currency conversion
// ---------------------------------------------------------------------------

const fxCache: Record<string, number | null> = {};

// RSD per euro from the cleaned history: Yahoo's live RSD comes rounded to 0.0094, about 1% off (migration ...250)
let rsdPerEur: number | null = null;

async function fxRateToUsd(currency: string, usdRubRate: number | null): Promise<number | null> {
  // Returns how many USD one unit of `currency` is worth. RUB uses the
  // freshly-fetched CBR rate. Any other currency (EUR, CNY, GBP, ...) is
  // resolved generically via Yahoo's <CCY>USD=X pair and cached for the
  // rest of this run, so MOEX bonds denominated in currencies other than
  // RUB (e.g. CNY-denominated corporate bonds, seen in real data) convert
  // correctly instead of being silently dropped.
  const c = currency.toUpperCase();
  if (c === 'USD') return 1.0;
  if (c === 'RUB' || c === 'SUR') return usdRubRate ? 1.0 / usdRubRate : null;
  if (c in fxCache) return fxCache[c];
  if (c === 'RSD' && rsdPerEur) {
    const eur = await fxRateToUsd('EUR', usdRubRate);
    if (eur) { fxCache[c] = eur / rsdPerEur; return fxCache[c]; }
  }
  // A single transient failure (network blip, rate limit) shouldn't
  // permanently blank out every asset in this currency for the rest of the
  // run -- only a null result is cached after retrying a few times, not on
  // the first miss.
  let rate: number | null = null;
  for (let attempt = 0; attempt < 3 && rate === null; attempt++) {
    if (attempt > 0) await sleep(300);
    const hit = await yahooFetchSymbol(`${c}USD=X`);
    rate = hit ? hit.price : null;
  }
  fxCache[c] = rate;
  if (rate === null) log(`  no FX rate found for ${c} -> USD after retries`);
  return rate;
}

async function toUsd(price: number, currency: string | null, usdRubRate: number | null): Promise<number | null> {
  if (currency === null) return null;
  let p = price;
  let c = currency;
  if (c in MINOR_UNIT_CURRENCIES) {
    p = p / 100.0;
    c = MINOR_UNIT_CURRENCIES[c];
  }
  const rate = await fxRateToUsd(c, usdRubRate);
  return rate !== null ? p * rate : null;
}

// ---------------------------------------------------------------------------
// Supabase helpers
// ---------------------------------------------------------------------------

// deno-lint-ignore no-explicit-any
async function fetchDistinctTickers(supabase: any): Promise<string[] | null> {
  // Distinct tickers currently HELD across all users (the current_holdings
  // view -- trades net of sales plus wallet balances -- via the service-role
  // client, bypassing RLS). Tickers sold long ago aren't priced: a broker
  // report back to 2020 brings ~150 of them, and resolving each against
  // MOEX / Yahoo pushed the function past its resource limit. Only ever
  // reads the `ticker` column -- no
  // quantities, prices, or user_id leave this function. Returns null on
  // any failure (caller falls back to SEED_TICKERS), or a possibly-empty
  // list.
  //
  // Paged in batches of 1000: PostgREST caps an unbounded select() at 1000
  // rows by default, so a single unpaged query silently truncates once
  // `trades` grows past that (as it now can, since each fund-statement
  // interest row is its own trades row) -- some tickers would then never
  // even reach classification, let alone show up as "unresolved".
  const pageSize = 1000;
  const tickers = new Set<string>();
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('current_holdings')
      .select('ticker')
      .range(from, from + pageSize - 1);
    if (error) {
      log(`  distinct-ticker query failed, will fall back to seed list: ${error.message}`);
      return null;
    }
    // deno-lint-ignore no-explicit-any
    for (const row of data as any[]) {
      if (row.ticker) tickers.add(String(row.ticker).trim());
    }
    if (data.length < pageSize) break;
  }
  // On-chain wallet holdings (sync-crypto-wallets) are priced here too --
  // except 'TOKEN:<chain>:<contract>' tickers, which the sync function
  // prices itself from the explorer's own USD price.
  const { data: walletRows, error: walletErr } = await supabase
    .from('wallet_balances')
    .select('ticker')
    .not('ticker', 'is', null);
  if (walletErr) {
    log(`  wallet-ticker query failed (wallet holdings won't be priced this run): ${walletErr.message}`);
  } else {
    // deno-lint-ignore no-explicit-any
    for (const row of walletRows as any[]) {
      if (row.ticker && !String(row.ticker).startsWith('TOKEN:')) tickers.add(String(row.ticker).trim());
    }
  }
  return [...tickers].sort();
}

// deno-lint-ignore no-explicit-any
async function fetchTickerCurrencies(supabase: any, tickers: string[]): Promise<Record<string, string>> {
  // A deposit or money-market-fund ticker carries no currency of its own --
  // that lives in `trades.currency` for the rows that use it (a deposit
  // ticker has no ISIN/exchange currency at all; a fund ISIN like
  // IE000H9J0QX4 is shared across USD/GBP/EUR Class R share classes, so the
  // ticker string alone doesn't say which). Reads only ticker+currency
  // (same cross-user, service-role, no-PII pattern as fetchDistinctTickers)
  // and takes whichever currency appears first for each ticker; in practice
  // a given user only ever records a specific ticker in one currency, so
  // "first seen" is just "the" currency.
  if (!tickers.length) return {};
  const { data, error } = await supabase
    .from('trades')
    .select('ticker, currency')
    .in('ticker', tickers);
  if (error) {
    log(`  ticker-currency query failed: ${error.message}`);
    return {};
  }
  const out: Record<string, string> = {};
  // deno-lint-ignore no-explicit-any
  for (const row of data as any[]) {
    if (row.ticker && row.currency && !(row.ticker in out)) {
      out[row.ticker] = String(row.currency).toUpperCase();
    }
  }
  return out;
}

type InfraRegion = 'ru' | 'foreign';
type InstrumentType = 'stock' | 'bond' | 'deposit' | 'liquid' | 'cash' | 'gold' | 'crypto' | 'fx_rate';

interface PriceRow {
  ticker: string;
  price_usd: number;
  native_price: number | null;
  currency: string | null;
  asset_class: string;
  infra_region: InfraRegion;
  instrument_type: InstrumentType;
  underlying_currency: string | null;
  source: string;
  as_of: string | null;
  lot_size?: number | null;
}

// deno-lint-ignore no-explicit-any
async function upsertMarketPrices(supabase: any, rows: PriceRow[]): Promise<{ upserted: number; error: string | null }> {
  if (!rows.length) return { upserted: 0, error: null };
  // updated_at defaults to now() only on INSERT -- an upsert against an
  // existing row is an UPDATE under the hood, which does NOT re-run the
  // column default, so it must be set explicitly here on every row for
  // updated_at to actually reflect "when this price was last refreshed".
  const nowIso = new Date().toISOString();
  const withTimestamp = rows.map((r) => ({ ...r, updated_at: nowIso }));
  const batchSize = 200;
  let upserted = 0;
  for (let i = 0; i < withTimestamp.length; i += batchSize) {
    const batch = withTimestamp.slice(i, i + batchSize);
    let { error } = await supabase.from('market_prices').upsert(batch, { onConflict: 'ticker' });
    // the column not there yet (the function deployed before migration ...319): the prices without it
    if (error && /lot_size/.test(error.message)) {
      ({ error } = await supabase.from('market_prices').upsert(batch.map(({ lot_size: _, ...r }) => r), { onConflict: 'ticker' }));
    }
    if (error) {
      return { upserted, error: error.message };
    }
    upserted += batch.length;
  }
  return { upserted, error: null };
}

// ---------------------------------------------------------------------------
// Main pipeline
// ---------------------------------------------------------------------------

async function runUpdate(): Promise<Record<string, unknown>> {
  runStarted = Date.now();
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: rsdRate } = await supabase.rpc('rsd_per_eur');
  rsdPerEur = Number(rsdRate) > 0 ? Number(rsdRate) : null;

  log('Fetching distinct tickers from Supabase trades...');
  let tickers = await fetchDistinctTickers(supabase);
  if (!tickers || !tickers.length) {
    log('Using SEED_TICKERS fallback list (Supabase query unavailable or empty).');
    tickers = [...SEED_TICKERS];
  } else {
    log(`Found ${tickers.length} distinct tickers across all users' trades.`);
  }
  // Always include the target-allocation universe too, regardless of what
  // any user currently holds -- see TARGET_UNIVERSE_TICKERS.
  tickers = [...new Set([...tickers, ...TARGET_UNIVERSE_TICKERS])].sort();

  let usdRubRate = await latestUsdRubRate();
  // CBR down: the last rate fx_history has (a day old at most on a working
  // day) -- else every rouble price is skipped
  if (usdRubRate === null) {
    const { data } = await supabase.from('fx_history').select('usd_per_unit, day').eq('currency', 'RUB').order('day', { ascending: false }).limit(1);
    const per = Number(data?.[0]?.usd_per_unit);
    if (per > 0) { usdRubRate = 1 / per; log(`  CBR unavailable: USD/RUB from fx_history ${data![0].day}`); }
  }
  log(`Latest USD/RUB rate: ${usdRubRate}`);

  // --- classify ---
  const moexCandidates: string[] = [];
  const cryptoCandidates: string[] = [];
  const depositCandidates: string[] = [];
  const moneyMarketCandidates: string[] = [];
  const cfaCandidates: string[] = [];
  for (const t of tickers) {
    const cls = classifyTicker(t);
    if (cls === 'moex_ofz' || cls === 'moex_bond' || cls === 'moex_share_or_etf_or_other') {
      moexCandidates.push(t);
    }
    if (cls === 'crypto') {
      cryptoCandidates.push(t);
    }
    if (cls === 'deposit' || cls === 'savings') {
      depositCandidates.push(t);
    }
    if (cls === 'money_market_fund') {
      moneyMarketCandidates.push(t);
    }
    if (cls === 'cfa') {
      cfaCandidates.push(t);
    }
  }

  const rowsOut: PriceRow[] = [];
  // Writes the rows found since the last write: market_prices, and today's
  // price into price_history, so the portfolio map's 1-day change has a price
  // for today (each run overwrites today's row; update-capital-history,
  // nightly, writes the day's close over it). Called twice, so a run cut short
  // in the leftover loop keeps what it found before it. Totals over the run.
  let written = 0, upsertedTotal = 0;
  let upsertError: string | null = null;
  const writeNew = async () => {
    const rows = rowsOut.slice(written);
    written = rowsOut.length;
    log(`Upserting ${rows.length} rows into market_prices...`);
    const { upserted, error } = await upsertMarketPrices(supabase, rows);
    upsertedTotal += upserted;
    upsertError ??= error;
    const todayUtc = new Date().toISOString().slice(0, 10);
    const histRows = rows
      .filter((r) => r.price_usd > 0 && r.asset_class !== 'blocked')
      .map((r) => ({
        ticker: r.ticker, day: todayUtc, price_usd: r.price_usd,
        // where the price came from: MOEX, Yahoo, or the market-wide fallbacks ('market')
        source: r.source === 'moex_iss' ? 'moex' : r.source === 'yahoo_finance' ? 'yahoo' : 'market',
      }));
    for (let i = 0; i < histRows.length; i += 200) {
      const { error: histErr } = await supabase.from('price_history').upsert(histRows.slice(i, i + 200), { onConflict: 'ticker,day' });
      if (histErr) { log(`price_history: ${histErr.message}`); break; }
    }
    return { upserted: upsertedTotal, error: upsertError };
  };
  const resolved = new Set<string>();

  // --- FX rates (<CCY>->USD), published as their own synthetic tickers
  //     "FX:<CCY>" so the frontend can convert any USD-denominated value
  //     back to its own native currency (or convert a plain cash balance,
  //     e.g. a bank statement's EUR/GBP balance_after, which never
  //     appears in `trades` and so has no ticker of its own) without
  //     needing its own copy of FX logic -- it just reads market_prices
  //     like any other price. CASH_FX_CURRENCIES: the usual currencies
  //     plus whatever the bank accounts hold. ---
  for (const ticker of tickers) {
    if (classifyTicker(ticker) !== 'stablecoin') continue;
    rowsOut.push({
      ticker, price_usd: 1, native_price: 1, currency: 'USD',
      asset_class: 'stablecoin', infra_region: 'foreign', instrument_type: 'cash',
      underlying_currency: 'USD', source: 'usd_peg', as_of: new Date().toISOString().slice(0, 10),
    });
    resolved.add(ticker);
  }

  // Plus every currency a bank account holds (bank_latest_balances), so a
  // new one -- Revolut's AED / HUF / ILS pockets -- gets its rate without
  // editing this list. XAU (Revolut's gold pocket) is gold, priced above.
  const CASH_FX_CURRENCIES = new Set(['USD', 'EUR', 'GBP', 'RUB', 'CNY', 'TRY', 'RSD']);
  const { data: bankCcys, error: bankCcyErr } = await supabase.from('bank_latest_balances').select('currency');
  if (bankCcyErr) log(`  bank_latest_balances: ${bankCcyErr.message}`);
  for (const r of bankCcys ?? []) {
    const c = String(r.currency || '').toUpperCase();
    if (/^[A-Z]{3}$/.test(c) && c !== 'XAU') CASH_FX_CURRENCIES.add(c);
  }
  for (const currency of CASH_FX_CURRENCIES) {
    const rate = await fxRateToUsd(currency, usdRubRate);
    if (rate === null) { log(`  FX rate ${currency}->USD: unavailable, skipping FX:${currency}`); continue; }
    rowsOut.push({
      ticker: `FX:${currency}`,
      price_usd: Math.round(rate * 1e8) / 1e8,
      native_price: 1,
      currency,
      asset_class: 'fx_rate',
      infra_region: 'foreign',
      instrument_type: 'fx_rate',
      underlying_currency: currency,
      source: currency === 'USD' ? 'identity' : currency === 'RUB' ? 'cbr_fx' : 'yahoo_fx',
      as_of: new Date().toISOString().slice(0, 10),
    });
    resolved.add(`FX:${currency}`);
  }

  // --- Bank deposits (quantity in `trades` is already the balance in
  //     that trade's own currency, not a unit count -- see classifyTicker).
  //     Currency is per-ticker (fetched from `trades` itself, not guessed
  //     from the ticker string), so this covers RUB deposits (Snowball's
  //     "ВКЛАД:Т16%13") and non-RUB ones (e.g. "ВКЛАД:Revolut" for EUR/USD
  //     Instant Access Savings) with the same code path. ---
  if (depositCandidates.length) {
    const depositCurrencies = await fetchTickerCurrencies(supabase, depositCandidates);
    for (const ticker of depositCandidates) {
      const isSavings = classifyTicker(ticker) === 'savings';
      // Currency from the trades that use the ticker, else from the ticker
      // itself ("SAVINGS:Bybit USD" comes from wallet balances, not trades).
      const currency = depositCurrencies[ticker] ?? ticker.match(/ ([A-Z]{3})$/)?.[1];
      if (!currency) { log(`  deposit ticker ${ticker}: no currency found in trades, skipping`); continue; }
      const rate = await fxRateToUsd(currency, usdRubRate);
      if (rate === null) { log(`  deposit ticker ${ticker}: no ${currency}->USD rate available, skipping`); continue; }
      rowsOut.push({
        ticker,
        price_usd: Math.round(rate * 1e8) / 1e8,
        native_price: 1,
        currency,
        asset_class: isSavings ? 'savings_account' : 'deposit',
        infra_region: currency === 'RUB' ? 'ru' : 'foreign',
        instrument_type: isSavings ? 'liquid' : 'deposit',
        underlying_currency: currency,
        source: currency === 'RUB' ? 'cbr_fx' : 'yahoo_fx',
        as_of: new Date().toISOString().slice(0, 10),
      });
      resolved.add(ticker);
    }
  }

  // --- Blocked securities (see BLOCKED_PREFIX): price 0. ---
  for (const ticker of tickers) {
    if (classifyTicker(ticker) !== 'blocked') continue;
    rowsOut.push({
      ticker, price_usd: 0, native_price: 0, currency: 'RUB', asset_class: 'blocked', infra_region: 'ru',
      instrument_type: 'stock', underlying_currency: 'RUB', source: 'blocked_zero', as_of: new Date().toISOString().slice(0, 10),
    });
    resolved.add(ticker);
  }

  // --- Digital financial assets (see CFA_PREFIX): nominal = latest buy price. ---
  if (cfaCandidates.length) {
    const { data: buys, error: cfaErr } = await supabase.from('trades')
      .select('ticker, price, currency, trade_date').in('ticker', cfaCandidates).eq('side', 'buy')
      .gt('price', 0).order('trade_date', { ascending: false });
    if (cfaErr) log(`  CFA nominal lookup: ${cfaErr.message}`);
    const { data: payouts } = await supabase.from('trades')
      .select('ticker, price, trade_date').in('ticker', cfaCandidates).eq('side', 'dividend')
      .order('trade_date', { ascending: false });
    const dayMs = 86_400_000;
    for (const ticker of cfaCandidates) {
      const buy = (buys ?? []).find((b: { ticker: string }) => b.ticker === ticker);
      const pays = (payouts ?? []).filter((p: { ticker: string }) => p.ticker === ticker);
      let accrued = 0;
      if (pays.length) {
        const last = Date.parse(`${pays[0].trade_date}T00:00:00Z`);
        const period = pays.length > 1 ? (last - Date.parse(`${pays[1].trade_date}T00:00:00Z`)) / dayMs : 30;
        const since = (Date.now() - last) / dayMs;
        accrued = Math.min(1, Math.max(0, since / (period || 30))) * Number(pays[0].price);
      }
      if (!buy) { log(`  CFA ${ticker}: no buy with a price in trades, skipping`); continue; }
      const currency = String(buy.currency || 'RUB').toUpperCase();
      const rate = await fxRateToUsd(currency, usdRubRate);
      if (rate === null) { log(`  CFA ${ticker}: no ${currency}->USD rate, skipping`); continue; }
      const nominal = Number(buy.price) + accrued;
      rowsOut.push({
        ticker, price_usd: Math.round(nominal * rate * 1e6) / 1e6, native_price: Math.round(nominal * 100) / 100, currency,
        asset_class: 'bond', infra_region: currency === 'RUB' ? 'ru' : 'foreign', instrument_type: 'bond',
        underlying_currency: currency, source: 'cfa_nominal', as_of: new Date().toISOString().slice(0, 10),
      });
      resolved.add(ticker);
    }
  }

  // --- Money-market funds (Revolut Flexible Cash Funds) -- NAV is pinned
  //     at ~1.00 in the fund's own currency by design, so like a deposit
  //     this only needs an FX conversion, not a real price lookup. Unlike
  //     a deposit ticker, the same ISIN can appear in `trades` under more
  //     than one currency in principle (Class R share classes are USD/GBP/
  //     EUR-specific in practice, one currency per ISIN, but the lookup is
  //     still per-ticker rather than assumed). ---
  if (moneyMarketCandidates.length) {
    const fundCurrencies = await fetchTickerCurrencies(supabase, moneyMarketCandidates);
    for (const ticker of moneyMarketCandidates) {
      const currency = fundCurrencies[ticker];
      if (!currency) { log(`  money-market fund ${ticker}: no currency found in trades, skipping`); continue; }
      const rate = await fxRateToUsd(currency, usdRubRate);
      if (rate === null) { log(`  money-market fund ${ticker}: no ${currency}->USD rate available, skipping`); continue; }
      rowsOut.push({
        ticker,
        price_usd: Math.round(rate * 1e8) / 1e8,
        native_price: 1,
        currency,
        asset_class: 'money_market_fund',
        infra_region: 'foreign',
        // withdrawable at any time -> liquid assets, not a term deposit
        instrument_type: 'liquid',
        underlying_currency: currency,
        source: currency === 'RUB' ? 'cbr_fx' : 'yahoo_fx',
        as_of: new Date().toISOString().slice(0, 10),
      });
      resolved.add(ticker);
    }
  }

  // MOEX and Yahoo run side by side and are written separately: one source down
  // or slow must not hold up or lose the other's prices. On 23-24.11.2026 MOEX
  // was unreachable (its new certificate), all ~70 MOEX tickers fell through to
  // the Yahoo loop after it, the run was killed at 150 s, and nothing was
  // written -- the S&P 500 and other Yahoo prices included. Which source a
  // ticker belongs to is the one that priced it last (market_prices.source):
  // a MOEX ticker is never asked of Yahoo, a Yahoo one never of MOEX; only a
  // ticker neither has priced yet is tried on MOEX and then on Yahoo.
  const { data: lastSources } = await supabase.from('market_prices').select('ticker, source');
  const onYahoo = new Set<string>(), onMoex = new Set<string>();
  for (const r of (lastSources ?? []) as { ticker: string; source: string }[]) {
    if (r.source === 'yahoo_finance') onYahoo.add(r.ticker);
    if (r.source === 'moex_iss') onMoex.add(r.ticker);
  }

  // --- everything left over: try as a plain US stock, then as a
  //     Western-exchange ETF with common suffixes; none started past
  //     LEFTOVER_BUDGET_MS, so the write after it still happens ---
  const yahooLeftover = async (leftover: string[]) => {
    for (const [n, ticker] of leftover.entries()) {
      if (Date.now() - runStarted > LEFTOVER_BUDGET_MS) {
        log(`Yahoo: out of time, ${leftover.length - n} left at their last price: ${leftover.slice(n).join(', ')}`);
        break;
      }
      let hit = await fetchUsStockPrice(ticker);
      let assetClass = 'us_stock';
      let sourceSymbol = ticker;
      if (hit === null) {
        hit = await fetchWesternEtfPrice(ticker);
        assetClass = 'western_etf';
        if (hit !== null) sourceSymbol = hit.symbol ?? ticker;
      }
      if (hit === null) {
        log(`  ${ticker}: no price found on MOEX or Yahoo (US/Western-ETF) -- skipping`);
        await sleep(150);
        continue;
      }
      const priceUsd = await toUsd(hit.price, hit.currency ?? 'USD', usdRubRate);
      if (priceUsd === null) {
        log(`  ${ticker}: found ${sourceSymbol} but could not convert ${hit.currency} -> USD`);
        await sleep(150);
        continue;
      }
      const leftoverCurrency = normalizeMinorUnitCurrency(hit.currency);
      rowsOut.push({
        ticker,
        price_usd: Math.round(priceUsd * 1e6) / 1e6,
        native_price: hit.price,
        currency: leftoverCurrency,
        asset_class: assetClass,
        infra_region: 'foreign',
        instrument_type: 'stock',
        underlying_currency: leftoverCurrency,
        source: 'yahoo_finance',
        as_of: hit.as_of,
      });
      resolved.add(ticker);
      await sleep(150);
    }
  };
  const leftoverCandidates = () => tickers!.filter((t) => !resolved.has(t) && classifyTicker(t) === 'moex_share_or_etf_or_other');

  const moexPart = (async () => {
    // --- MOEX (shares, ETFs, corp bonds, OFZ) ---
    // A ticker already priced by Yahoo (AAPL, VWCE, ...) isn't searched on MOEX
    // again: one search each, ~90 of them, with MOEX hanging now and then, was
    // most of the run and put it past the function's 150 s (27.10.2026).
    const moexHits = await fetchMoexPrices(moexCandidates.filter((t) => !onYahoo.has(t)));
    for (const [ticker, info] of Object.entries(moexHits)) {
      const priceNative = info.price_rub;
      const quoteCurrency = normalizeCurrency(info.currency) ?? 'RUB';
      const priceUsd = await toUsd(priceNative, quoteCurrency, usdRubRate);
      if (priceUsd === null) {
        log(`  ${ticker}: MOEX price found but could not convert ${quoteCurrency} -> USD, skipping`);
        continue;
      }
      // `currency` is always the honest MOEX quote currency. MOEX prices
      // some funds' units in RUB even though the fund's actual holdings are
      // foreign-currency bonds (e.g. SBBY/TLCB hold CNY bonds but their
      // per-unit price on MOEX is quoted in RUB) -- that distinction is
      // captured separately in `underlying_currency`, not by changing
      // `currency` itself.
      const instrumentType: InstrumentType =
        info.asset_class === 'money_market_fund' ? 'liquid'
        : info.asset_class === 'gold' ? 'gold'
        : (info.asset_class === 'moex_bond' || info.asset_class === 'moex_ofz' || info.asset_class === 'moex_bond_etf')
          ? 'bond'
          : 'stock';
      const underlyingCurrency = UNDERLYING_CURRENCY_BY_TICKER[ticker.toUpperCase()] ?? quoteCurrency;
      rowsOut.push({
        ticker,
        price_usd: Math.round(priceUsd * 1e6) / 1e6,
        native_price: priceNative,
        currency: quoteCurrency,
        asset_class: info.asset_class,
        infra_region: 'ru',
        instrument_type: instrumentType,
        underlying_currency: underlyingCurrency,
        source: 'moex_iss',
        as_of: info.as_of,
        lot_size: info.lot_size ?? null,
      });
      resolved.add(ticker);
    }
    await writeNew();
    return moexHits;
  })();

  const yahooPart = (async () => {
    // --- crypto / metals ---
    for (const ticker of cryptoCandidates) {
      const hit = await fetchCryptoPrice(ticker);
      if (hit === null) {
        log(`  ${ticker}: no Bybit or Yahoo quote found -- no price for it today`);
        continue;
      }
      const priceUsd = await toUsd(hit.price, hit.currency ?? 'USD', usdRubRate);
      if (priceUsd === null) {
        await sleep(150);
        continue;
      }
      const cryptoCurrency = normalizeMinorUnitCurrency(hit.currency);
      const isGold = ticker.toUpperCase() === 'XAU' || ticker.toUpperCase() === 'XAUT';
      rowsOut.push({
        ticker,
        price_usd: Math.round(priceUsd * 1e6) / 1e6,
        native_price: hit.price,
        currency: cryptoCurrency,
        asset_class: isGold ? 'gold' : 'crypto',
        infra_region: 'foreign',
        instrument_type: isGold ? 'gold' : 'crypto',
        underlying_currency: cryptoCurrency,
        source: 'yahoo_finance',
        as_of: hit.as_of,
      });
      resolved.add(ticker);
      await sleep(150);
    }

    // --- tsTON (Tonstakers, on TON): median of three keyless sources (GeckoTerminal, CoinGecko, and the
    //     deepest pool on DEX Screener, so a thin pool can't set the price). Used by the wallet sync. ---
    const TSTON = 'EQC98_qAmNEptUtPc7W6xdHh_ZHrBUFpw5Ft_IzNU20QAJav';
    const [tstonGecko, tstonCg, tstonDex] = await Promise.all([
      fetchJson(`https://api.geckoterminal.com/api/v2/networks/ton/tokens/${TSTON}`),
      fetchJson('https://api.coingecko.com/api/v3/simple/price?ids=tonstakers&vs_currencies=usd'),
      fetchJson(`https://api.dexscreener.com/latest/dex/tokens/${TSTON}`),
    ]);
    const tstonPrices: number[] = [];
    const g = Number(tstonGecko?.data?.attributes?.price_usd);
    if (Number.isFinite(g) && g > 0) tstonPrices.push(g);
    const c = Number(tstonCg?.tonstakers?.usd);
    if (Number.isFinite(c) && c > 0) tstonPrices.push(c);
    // the pool with the most liquidity: its price, not an average over thin pools
    const deepest = (tstonDex?.pairs ?? []).filter((p: any) => p.baseToken?.address === TSTON)
      .sort((a: any, b: any) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
    const d = Number(deepest?.priceUsd);
    if (Number.isFinite(d) && d > 0) tstonPrices.push(d);
    if (tstonPrices.length) {
      tstonPrices.sort((x, y) => x - y);
      const mid = Math.floor(tstonPrices.length / 2);
      const tstonUsd = tstonPrices.length % 2 ? tstonPrices[mid] : (tstonPrices[mid - 1] + tstonPrices[mid]) / 2;
      rowsOut.push({
        ticker: 'TSTON', price_usd: Math.round(tstonUsd * 1e6) / 1e6, native_price: tstonUsd, currency: 'USD',
        asset_class: 'crypto', infra_region: 'foreign', instrument_type: 'crypto', underlying_currency: 'tsTON',
        source: `median(${tstonPrices.length})`, as_of: new Date().toISOString().slice(0, 10),
      });
      resolved.add('TSTON');
    } else {
      log('  TSTON: no price from any source');
    }
    // the tickers Yahoo priced last time
    await yahooLeftover(leftoverCandidates().filter((t) => onYahoo.has(t)));
    await writeNew();
  })();

  const [moexHits] = await Promise.all([moexPart, yahooPart]);
  // new tickers neither source has priced yet that MOEX didn't find: Yahoo
  await yahooLeftover(leftoverCandidates().filter((t) => !onYahoo.has(t) && !onMoex.has(t) && !(t in moexHits)));

  const unresolved = tickers.filter((t) => !resolved.has(t));
  log(`Resolved ${resolved.size}/${tickers.length} tickers.`);
  if (unresolved.length) {
    log(`Unresolved (${unresolved.length}): ${[...unresolved].sort().join(', ')}`);
    // the summary for the log: those Bybit / Yahoo (and MOEX shares) gave no price for in this run
    const noApiPrice = unresolved.filter((t) => classifyTicker(t) !== 'moex_ofz' && classifyTicker(t) !== 'moex_bond');
    if (noApiPrice.length) console.warn(`market prices: no price from Bybit/Yahoo/MOEX for ${noApiPrice.length}: ${noApiPrice.sort().join(', ')}`);
  }

  const { upserted, error } = await writeNew();
  // today's prices: rebuild the capital history (the 1-day map reads it)
  if (upsertedTotal) await requestCapitalRefreshAll(supabase);

  return {
    total_tickers: tickers.length,
    resolved: resolved.size,
    unresolved: unresolved.sort(),
    upserted,
    upsert_error: error,
    usd_rub_rate: usdRubRate,
  };
}

Deno.serve(async (req: Request) => {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  // Only the daily job, with the cron secret.
  if (!(await fromCron(req))) return notFromCron();

  try {
    const summary = await runUpdate();
    const status = summary.upsert_error ? 500 : 200;
    return new Response(JSON.stringify(summary), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
