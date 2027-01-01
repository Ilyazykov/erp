// Supabase Edge Function: sync-openbanking
//
// Open Banking (PSD2) through Enable Banking for the banks without an API
// of their own -- Revolut, Bank of Cyprus, and Wise (its own API can't read a
// personal account's statements: migration ...121). The user registers an application
// in the Enable Banking Control Panel (restricted mode: only the accounts the
// user links there, free for personal use), and enters its id and private
// key (.pem) on the page (My portfolio -> Revolut & Bank of Cyprus) into
// broker_credentials (migration ...107): the key in Supabase Vault. Every
// API call is signed with it (a JWT, RS256, an hour at most).
//
// A bank is connected from the page ({"action": "connect", "bank": ...}):
// Enable Banking gives the link to the bank's consent page, the page sends
// the user there, the bank sends them back to the page with a code, which
// becomes a session ({"action": "session", "code", "state"}) kept as
// broker_credentials 'eb:<bank>' ('eb:revolut', 'eb:boc', 'eb:wise') with the day the consent ends (the bank's
// maximum, 180 days at most) -- the page shows it, a week before in orange.
//
// Each run takes, for every account (one per currency) of each session, the
// booked transactions after the bank's latest statement (statement_uploads)
// into bank_transactions 'openbanking_<bank>' -- a running balance per
// currency from 0 on top of the statement's, as the app rows of other banks
// have it; a statement uploaded later takes its period back
// (_shared/openbanking_rows.ts). Pending ones (Revolut's PDNG) are written
// too, "PENDING: " in the description -- every run rewrites the rows, so one
// whose amount changes, gets booked or is cancelled follows by the next
// morning. Before anything is written two checks, per bank:
//   - the month before the statement's end: every stored statement row and
//     every booked API transaction pair up (same currency and amount, at most
//     3 days apart); the statement's last 3 days are where an export can end
//     mid-day, so a transaction there found only in the API is written too;
//   - the balance: the statement's own last balance plus what the API adds
//     (and, for an available balance, the pending ones) is the bank's balance
//     now.
// Else nothing of that bank is replaced and the differences come back.
//
// Two ways in, as the other syncs: the page (the user's JWT: Save with
// {"check": true}, connect, session, "Sync now"), or the daily pg_cron job
// with the cron secret (_shared/cron_auth.ts).

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { fromCron, notFromCron } from '../_shared/cron_auth.ts';
import { OPENBANKING_INVEST_SOURCE, OPENBANKING_REPORT_SOURCE, OPENBANKING_SOURCE, OPENBANKING_TRADE_SOURCE, REPORT_METAL_SOURCE, removeOpenBankingCash } from '../_shared/openbanking_rows.ts';
import { isRevolutReport, parseRevolutReport } from '../_shared/revolut_report.ts';

const EB = 'https://api.enablebanking.com';
const REDIRECT = 'https://ilyazykov.github.io/erp/';
// name / country: the bank at Enable Banking; label: the account here; base /
// kind: its statement rows' source and statement_uploads kind
const BANKS: Record<string, { name: string; country: string; label: string; base: string; kind: string }> = {
  revolut: { name: 'Revolut', country: 'LT', label: 'Revolut', base: 'revolut_csv', kind: 'revolut_account' },
  boc: { name: 'Bank of Cyprus', country: 'CY', label: 'Bank of Cyprus', base: 'boc_csv', kind: 'boc_account' },
  // (Wise's own API can't read a personal account's statements: migration ...121)
  wise: { name: 'Wise', country: 'BE', label: 'Wise', base: 'wise_csv', kind: 'wise' },
};
const MAX_CONSENT_S = 180 * 86400;
const CHECK_DAYS = 30, EDGE_DAYS = 3;
// Revolut's metals price over the market: 0.2-1.2% on the gold buys of
// 2025-10..2026-07 against the day's close; the middle of it.
const REVOLUT_METAL_FEE = 1.007;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
// the next Monday-to-Friday after a day
const nextWorkday = (day: string) => {
  let d = addDays(day, 1);
  while ([0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())) d = addDays(d, 1);
  return d;
};
const round2 = (x: number) => Math.round(x * 100) / 100;

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlText = (s: string) => b64url(new TextEncoder().encode(s));

// The application's JWT: RS256 with its private key (PKCS#8 PEM, as the Control Panel exports it).
async function jwtOf(appId: string, pem: string): Promise<string> {
  if (/BEGIN RSA PRIVATE KEY/.test(pem)) throw new Error('The key is PKCS#1 ("BEGIN RSA PRIVATE KEY"); convert it: openssl pkcs8 -topk8 -nocrypt -in key.pem');
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const iat = Math.floor(Date.now() / 1000);
  const head = `${b64urlText(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: appId }))}.${b64urlText(JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp: iat + 3600 }))}`;
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head)));
  return `${head}.${b64url(sig)}`;
}

// The user's own IP and browser when the page asks (Sync now, connect): the
// bank then counts the request as made with the user present -- PSD2 lets a
// bank cap the ones without the user at a few a day per account (Bank of
// Cyprus: ASPSP_RATE_LIMIT_EXCEEDED); the daily job sends none.
let PSU: Record<string, string> = {};

// deno-lint-ignore no-explicit-any
async function eb(jwt: string, method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> {
  const res = await fetch(EB + path, {
    method, headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json', Accept: 'application/json', ...PSU },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let out;
  try { out = JSON.parse(text); } catch { throw new Error(`Enable Banking ${path}: HTTP ${res.status} ${text.slice(0, 200)}`); }
  if (!res.ok) throw new Error(`Enable Banking ${res.status} ${out?.error ?? ''} ${out?.message ?? ''} ${out?.detail ? JSON.stringify(out.detail).slice(0, 200) : ''} (${path})`.trim());
  return out;
}

type Tx = { day: string; made?: string; fx?: number; amount: number; currency: string; ref: string; desc: string; status: string; code: string;
  units?: number };  // a metal purchase's units, when the report's commodity statement has them

// deno-lint-ignore no-explicit-any
async function revolutEndOf(db: any, userId: string, kind: string): Promise<string> {
  const { data } = await db.from('statement_uploads').select('period_to').eq('user_id', userId).eq('account', 'Revolut')
    .eq('kind', kind).not('period_to', 'is', null).order('period_to', { ascending: false }).limit(1);
  // (an upload logged without a period sorted first -- its null end read as no
  // statement at all, and the fund's stand-ins went on over its own rows, 20.11.2026)
  return data?.[0]?.period_to ?? '';
}

// The fund statement: its last day, its own trades (buys / sells: the units;
// dividends: the daily return and fee) and the fund of each currency, as the
// statement names it (its ISIN).
// deno-lint-ignore no-explicit-any
async function revolutFundStatement(db: any, userId: string) {
  const fundEnd = await revolutEndOf(db, userId, 'revolut_fund');
  const fundRows: { ticker: string; currency: string; side: string; quantity: number; trade_date: string; note: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('trades').select('ticker, currency, side, quantity::text, trade_date, note').eq('user_id', userId)
      .eq('external_source', 'revolut_fund_csv').order('trade_date', { ascending: false }).range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) fundRows.push({ ...r, quantity: Number(r.quantity) });
    if (!data || data.length < 1000) break;
  }
  const fundOf = new Map<string, string>();
  for (const f of fundRows) if (!fundOf.has(f.currency)) fundOf.set(f.currency, f.ticker);
  return { fundEnd, fundRows, fundOf };
}

// The days Revolut's combined report gave a fund's return of (its rows 'report:...', written by revolutReport):
// "<ticker>|<day>"
// deno-lint-ignore no-explicit-any
async function reportFundDays(db: any, userId: string): Promise<Set<string>> {
  const { data, error } = await db.from('trades').select('ticker, trade_date').eq('user_id', userId)
    .eq('external_source', OPENBANKING_TRADE_SOURCE.fund).eq('side', 'dividend').like('external_id', 'report:%');
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((r: { ticker: string; trade_date: string }) => `${r.ticker}|${String(r.trade_date).slice(0, 10)}`));
}

// Only the funds' daily return and fee, without the bank (the cron's
// {action: 'estimates'} just after midnight UTC): the day's return is there
// from the day's start, not from the bank sync at 04:00 -- which also may
// not come (the bank's limit). The units after the statement are the stand-in
// buys / sells the last sync wrote; the return / fee rows ('est:...') are
// rewritten, the rest of the stand-ins stay.
// deno-lint-ignore no-explicit-any
async function revolutReturnsOnly(db: any, userId: string): Promise<number> {
  const { fundEnd, fundRows, fundOf } = await revolutFundStatement(db, userId);
  const { data: standIns, error } = await db.from('trades').select('ticker, side, quantity::text, trade_date').eq('user_id', userId)
    .eq('external_source', OPENBANKING_TRADE_SOURCE.fund).in('side', ['buy', 'sell']);
  if (error) throw new Error(error.message);
  // deno-lint-ignore no-explicit-any
  const est = fundReturnRows(userId, fundEnd, fundRows, fundOf, (standIns ?? []).map((r: any) => ({ ...r, quantity: Number(r.quantity) })),
    await reportFundDays(db, userId));
  const { error: dErr } = await db.from('trades').delete().eq('user_id', userId)
    .eq('external_source', OPENBANKING_TRADE_SOURCE.fund).eq('side', 'dividend').like('external_id', 'est:%');
  if (dErr) throw new Error(dErr.message);
  if (est.length) {
    const { error: uErr } = await db.from('trades').upsert(est, { onConflict: 'user_id,external_source,external_id' });
    if (uErr) throw new Error(uErr.message);
  }
  const { error: rq } = await db.rpc('request_capital_refresh', { p_user: userId });
  if (rq) throw new Error(rq.message);
  return est.length;
}

// Each fund's daily return and fee after its statement, through today (the
// day's return counts in the day's change: the treemap's 1d is (yesterday,
// today]): worked out on the units held the day before -- the statement's,
// plus `moves0`, the stand-in buys / sells after it.
// deno-lint-ignore no-explicit-any
// reported: "<ticker>|<day>" of the days Revolut's combined report gave the returns of (no estimate for those)
function fundReturnRows(userId: string, fundEnd: string, fundRows: { ticker: string; side: string; quantity: number; trade_date: string; note: string }[],
  fundOf: Map<string, string>, moves0: any[], reported: Set<string> = new Set()): any[] {
  // deno-lint-ignore no-explicit-any
  const out: any[] = [];
  if (!fundEnd) return out;
  const today = new Date().toISOString().slice(0, 10);
  for (const [ccy, ticker] of fundOf) {
    const moves = [...fundRows.filter(r => r.ticker === ticker && (r.side === 'buy' || r.side === 'sell')),
      ...moves0.filter(r => r.ticker === ticker)] as { side: string; quantity: number; trade_date: string }[];
    const unitsBy = (day: string) => moves.filter(m => m.trade_date <= day).reduce((a, m) => a + (m.side === 'buy' ? m.quantity : -m.quantity), 0);
    // The base is the units held the day before. The service fee is a fixed
    // yearly rate (EUR 0.30%, USD 0.75%, GBP 0.50% when written) -- read off
    // the statement's last day and rounded to 0.01%, it gives the
    // statement's amounts exactly; the return is the fund's own daily yield,
    // which moves, and rounds a cent up one day and down the next (GBP
    // 0.2521 / 0.2621 on the same units): the average over the statement's
    // last 7 days is the best guess.
    let perFee = 0;
    const rets: number[] = [];
    for (let d = fundEnd; d >= addDays(fundEnd, -6); d = addDays(d, -1)) {
      const held = unitsBy(addDays(d, -1));
      if (held <= 0) continue;
      const day = fundRows.filter(r => r.ticker === ticker && r.side === 'dividend' && r.trade_date === d);
      const r = day.filter(x => /Return PAID/i.test(x.note)).reduce((a, x) => a + x.quantity, 0);
      const f = day.filter(x => /Service Fee/i.test(x.note)).reduce((a, x) => a + x.quantity, 0);
      if (!r) continue;
      rets.push(r / held);
      if (!perFee) perFee = Math.round(f / held * 365 * 10000) / 10000 / 365;
    }
    const perRet = rets.length ? rets.reduce((a, x) => a + x, 0) / rets.length : 0;
    if (!perRet) continue;
    for (let d = addDays(fundEnd, 1); d <= today; d = addDays(d, 1)) {
      const held = unitsBy(addDays(d, -1));
      if (held <= 0 || reported.has(`${ticker}|${d}`)) continue;
      for (const [kind, per, label] of [['return', perRet, 'Return PAID'], ['fee', perFee, 'Service Fee Charged']] as [string, number, string][]) {
        const q = Math.round(held * per * 10000) / 10000;
        if (!q) continue;
        out.push({
          user_id: userId, account: 'Revolut', ticker, side: 'dividend', quantity: q, price: 0, trade_date: d, currency: ccy,
          fee_tax: null, fee_currency: null, nkd: null, exchange: null, estimated: true,
          note: kind === 'fee'
            ? `ESTIMATED: ${label} ${ccy} Class ${ticker} -- ${held.toFixed(2)} units x ${(-per * 365 * 100).toFixed(2)}% a year / 365, until the fund statement comes`
            : `ESTIMATED: ${label} ${ccy} Class R ${ticker} -- ${held.toFixed(2)} units x ${(per * 365 * 100).toFixed(4)}% a year / 365 (the fund's average yield over the statement's last week), until the fund statement comes`,
          external_source: OPENBANKING_TRADE_SOURCE.fund, external_id: `est:${ticker}:${d}:${kind}`,
        });
      }
    }
  }
  return out;
}

// Revolut's transfers to / from its Flexible Cash Funds ("To GBP Flexible Cash
// Funds") and Instant Access Savings stand in as the fund's / savings' own
// trades -- a share is 1 of the currency, so the amount is the quantity --
// and each fund's daily return and service fee are worked out on the units
// held the day before (the fee at its fixed yearly rate, the return at the
// fund's average yield over the statement's last week), until their statements come, which take their days back: the
// money leaving the account doesn't drop out of the capital meanwhile, nor
// does the return go missing. All of them estimated = true, "ESTIMATED" in
// the note; only the days after the fund's / savings' own latest statement.
// deno-lint-ignore no-explicit-any
async function revolutStandIns(db: any, userId: string, write: Tx[]): Promise<{ transfers: number; returns: number }> {
  const savingsEnd = await revolutEndOf(db, userId, 'revolut_deposit');
  const { fundEnd, fundRows, fundOf } = await revolutFundStatement(db, userId);

  const { data: lastInvest } = await db.from('bank_transactions').select('tx_date').eq('user_id', userId)
    .eq('external_source', 'revolut_invest_csv').order('tx_date', { ascending: false }).limit(1);
  const investEnd = lastInvest?.[0] ? String(lastInvest[0].tx_date).slice(0, 10) : '';

  // The transfers: the API's after the account's statement, and the
  // statement's own after the fund's / savings' / Invest's -- uploading the
  // account's statement first mustn't take the stand-ins away.
  const since = [fundEnd, savingsEnd, investEnd].filter(Boolean).sort()[0];
  const moves: Tx[] = [...write];
  if (since) {
    const { data: stored, error } = await db.from('bank_transactions').select('tx_date, amount, currency, description')
      .eq('user_id', userId).eq('external_source', 'revolut_csv').gt('tx_date', `${since}T23:59:59.999Z`)
      .or('description.ilike.%Flexible Cash Funds%,description.ilike.%Instant Access Savings%,description.ilike.%investment account%');
    if (error) throw new Error(error.message);
    for (const r of stored ?? [])
      moves.push({ day: String(r.tx_date).slice(0, 10), amount: Number(r.amount), currency: r.currency, ref: '',
        desc: String(r.description ?? ''), status: 'BOOK', code: '' });
  }

  const rows = [];
  const seen = new Map<string, number>();
  // a fund statement's deal stands for one move only (20.11.2026: two "From EUR
  // Flexible Cash Funds" of 220, the statement's one SELL 220 took both)
  const fundUsed = new Set<number>();
  for (const x of moves) {
    const fcf = /^(To|From)\s+(?:[A-Z]{3}\s+)?Flexible Cash Funds/i.exec(x.desc);
    const ias = /^(To|From)\s+Instant Access Savings/i.exec(x.desc);
    if (!fcf && !ias) continue;
    // The fund deals the next working day (a weekend's on the Monday): the
    // fund statement's 20.10 SELL for the account's 19.10 "From Flexible Cash
    // Funds", its 26.10 for 24.10 (a Saturday). Only a move made in the small
    // hours of a working day goes the same day -- the API gives no time, so
    // those come out a day late.
    const day = fcf ? nextWorkday(x.day) : x.day;
    if (fcf && (day <= fundEnd || !fundOf.has(x.currency))) continue;
    if (ias && x.day <= savingsEnd) continue;
    const buy = /^to$/i.test((fcf ?? ias)![1]);
    // ...nor one the fund statement already has: a deal of the same side and amount in that
    // currency from the move's day to the next working day. A move made in the afternoon is
    // dealt the same day too (20.11.2026: "From Flexible Cash Funds" 220 EUR at 15:29, the
    // statement's SELL 220 of that day) -- its stand-in, put on the Monday after the
    // statement's end, counted the 220 twice.
    if (fcf) {
      const fi = fundRows.findIndex((f, n) => !fundUsed.has(n) && f.currency === x.currency && f.side === (buy ? 'buy' : 'sell')
        && Math.abs(f.quantity - Math.abs(x.amount)) < 0.005 && f.trade_date >= x.day && f.trade_date <= day);
      if (fi >= 0) { fundUsed.add(fi); continue; }
    }
    const base = `revolut:${x.ref || `${x.day}:${x.currency}:${x.amount}`}`;
    const n = seen.get(base) ?? 0; seen.set(base, n + 1);
    rows.push({
      // dated the day the money moved, not the fund's dealing day: the money was
      // counted in the fund and where it went both until then (20.11.2026: EUR 1 110
      // to VWCE and gold, the stand-in SELLs on 23.11 -- $1 460 too much for 3 days)
      user_id: userId, account: 'Revolut', ticker: fcf ? fundOf.get(x.currency) : `SAVINGS:Revolut ${x.currency}`,
      side: buy ? 'buy' : 'sell', quantity: Math.abs(x.amount), price: 1, trade_date: x.day, currency: x.currency,
      fee_tax: null, fee_currency: null, nkd: null, exchange: null, estimated: true,
      note: `ESTIMATED: ${x.desc} -- from the account's Open Banking transfer, until the ${fcf ? 'fund' : 'savings'} statement comes`,
      external_source: fcf ? OPENBANKING_TRADE_SOURCE.fund : OPENBANKING_TRADE_SOURCE.savings, external_id: n ? `${base}:dup${n}` : base,
    });
  }

  // A payment in another currency paid straight from the EUR fund: "Exchanged
  // to USD" +X with no leg of its own in another currency that day (20.11.2026:
  // $238 for Claude) -- the fund's SELL of its euro worth on the next working
  // day, as the fund deals the account's transfers; one the statement has
  // (within 2% of the day's rate) stands for it.
  const eurFund = fundOf.get('EUR');
  for (const x of write) {
    const ex = /^Exchanged to ([A-Z]{3})$/i.exec(x.desc);
    if (!ex || !eurFund || x.amount <= 0 || x.currency === 'EUR') continue;
    if (write.some(o => o !== x && o.day === x.day && o.amount < 0 && o.currency !== x.currency && /^Exchanged to /i.test(o.desc))) continue;
    const day = nextWorkday(x.day);
    if (day <= fundEnd) continue;
    const rate = async (c: string) => c === 'USD' ? 1 : Number((await db.from('fx_history').select('usd_per_unit').eq('currency', c)
      .lte('day', x.day).order('day', { ascending: false }).limit(1)).data?.[0]?.usd_per_unit);
    const eur = Math.round(x.amount * (await rate(x.currency)) / (await rate('EUR')) * 100) / 100;
    if (!(eur > 0)) continue;
    const fi = fundRows.findIndex((f, n) => !fundUsed.has(n) && f.currency === 'EUR' && f.side === 'sell'
      && Math.abs(f.quantity - eur) <= eur * 0.02 && f.trade_date >= x.day && f.trade_date <= day);
    if (fi >= 0) { fundUsed.add(fi); continue; }
    const base = `revolut:${x.ref || `${x.day}:${x.currency}:${x.amount}`}:fund`;
    const n = seen.get(base) ?? 0; seen.set(base, n + 1);
    rows.push({
      user_id: userId, account: 'Revolut', ticker: eurFund, side: 'sell', quantity: eur, price: 1, trade_date: x.day, currency: 'EUR',
      fee_tax: null, fee_currency: null, nkd: null, exchange: null, estimated: true,
      note: `ESTIMATED: ${x.desc} ${x.amount} ${x.currency} paid from the EUR fund, at the day's rate -- until the fund statement comes`,
      external_source: OPENBANKING_TRADE_SOURCE.fund, external_id: n ? `${base}:dup${n}` : base,
    });
  }

  // Metal purchases: the account's side of the exchange ("Exchanged to XAU";
  // in the account's own statement it's "Revolut Ltd", so that too when the
  // bank calls it an exchange -- gold is the only metal bought so far) as a
  // buy of the metal at the day's market price in the account's currency.
  // Revolut's own price is some 0.5-1% higher (its fee): REVOLUT_METAL_FEE puts
  // the middle of it on, so the units come out near the metal statement's. Only after the metal pocket's
  // latest statement.
  const { data: lastMetal } = await db.from('trades').select('trade_date').eq('user_id', userId)
    .eq('external_source', 'revolut_metal_csv').order('trade_date', { ascending: false }).limit(1);
  const metalEnd = lastMetal?.[0]?.trade_date ?? '';
  const reported = await reportMetals(db, userId);
  for (const x of write) {
    const m = /^Exchanged to (XAU|XAG|XPT|XPD)\b/i.exec(x.desc);
    const metal = m ? m[1].toUpperCase() : /^Revolut Ltd$/i.test(x.desc) && x.code === 'EXCHANGE' ? 'XAU' : '';
    if (!metal || x.amount >= 0 || x.day <= metalEnd) continue;
    // the report's own trade of it (REPORT_METAL_SOURCE) stands for it
    if (reportMetalOf(reported, x)) continue;
    const base = `revolut:${x.ref || `${x.day}:${x.currency}:${x.amount}`}`;
    // the units the report's commodity statement gives: as they are (27.11.2026: 0.088597 XAU for
    // 300.80 EUR, the market price had made it 0.089572)
    if (x.units && x.units > 0) {
      rows.push({
        user_id: userId, account: 'Revolut', ticker: metal, side: 'buy', quantity: x.units,
        price: Math.round(-x.amount / x.units * 10000) / 10000, trade_date: x.day, currency: x.currency,
        fee_tax: null, fee_currency: null, nkd: null, exchange: null, estimated: true,
        note: `ESTIMATED: ${x.desc} (${x.amount} ${x.currency}), ${x.units} ${metal} by the report's commodity statement, until the metal statement comes`,
        external_source: OPENBANKING_TRADE_SOURCE.metal, external_id: base,
      });
      continue;
    }
    const { data: hist } = await db.from('price_history').select('day, price_usd').eq('ticker', metal).lte('day', x.day)
      .order('day', { ascending: false }).limit(1);
    // the history more than 3 days behind (its nightly fill stood still from
    // 26.10.2026 and the 05.11 buy came out at that price, 0.0057 XAU too
    // much): today's price instead, for a buy of the last days
    let px = hist;
    if (!hist?.[0] || hist[0].day < addDays(x.day, -3)) {
      const { data: live } = await db.from('market_prices').select('price_usd').eq('ticker', metal).maybeSingle();
      if (live?.price_usd && x.day >= addDays(new Date().toISOString().slice(0, 10), -7)) px = [{ day: x.day, price_usd: live.price_usd }];
    }
    const { data: fx } = await db.from('fx_history').select('usd_per_unit').eq('currency', x.currency).lte('day', x.day)
      .order('day', { ascending: false }).limit(1);
    const usd = Number(px?.[0]?.price_usd), perUnit = x.currency === 'USD' ? 1 : Number(fx?.[0]?.usd_per_unit);
    if (!(usd > 0) || !(perUnit > 0)) continue;
    const price = usd / perUnit * REVOLUT_METAL_FEE;
    rows.push({
      user_id: userId, account: 'Revolut', ticker: metal, side: 'buy', quantity: Math.round(-x.amount / price * 1e6) / 1e6,
      price: Math.round(price * 10000) / 10000, trade_date: x.day, currency: x.currency,
      fee_tax: null, fee_currency: null, nkd: null, exchange: null, estimated: true,
      note: `ESTIMATED: ${x.desc} (${x.amount} ${x.currency}) at the day's market price -- from the account's Open Banking row, until the metal statement comes`,
      external_source: OPENBANKING_TRADE_SOURCE.metal, external_id: base,
    });
  }
  const transfers = rows.length;

  // Transfers to / from the brokerage (Invest) account as its cash, after the
  // Invest statement's last row (investEnd above): the money doesn't drop out of the capital
  // until that statement shows what it bought.
  const investBal: Record<string, number> = {};
  // keyed by content, so the same row keeps its key from run to run (estimate_archive, migration ...114)
  const investSeen = new Map<string, number>();
  const dupKey = (k: string) => { const n = investSeen.get(k) ?? 0; investSeen.set(k, n + 1); return n ? `${k}:dup${n}` : k; };
  // ...and the deals a Revolut report stood in with (OPENBANKING_TRADE_SOURCE.invest): what they cost, out of that cash
  const { data: deals, error: dErr } = await db.from('trades').select('ticker, side, quantity, price, trade_date, currency, external_id')
    .eq('user_id', userId).eq('external_source', OPENBANKING_TRADE_SOURCE.invest).gt('trade_date', investEnd || '0000-00-00');
  if (dErr) throw new Error(dErr.message);
  const investMoves = [
    ...moves.filter(x => /^(To|From) investment account/i.test(x.desc) && x.day > investEnd)
      .map(x => ({ day: x.day, order: 0, amount: -x.amount,   // the account's -X is the brokerage's +X
        currency: x.currency, desc: `ESTIMATED: ${x.amount < 0 ? 'CASH TOP-UP' : 'CASH WITHDRAWAL'} (${x.desc})`,
        note: 'ESTIMATED: from the current account\'s Open Banking transfer, until the Invest statement comes',
        key: `revolut:${x.ref || `${x.day}:${x.currency}:${x.amount}`}` })),
    ...(deals ?? []).map((d: { ticker: string; side: string; quantity: number; price: number; trade_date: string; currency: string; external_id: string }) => ({
      day: String(d.trade_date), order: 1,   // a deal after the same day's top-up
      amount: Math.round((d.side === 'buy' ? -1 : 1) * Number(d.quantity) * Number(d.price) * 100) / 100, currency: d.currency,
      // named as the Invest statement names its deals ("BUY - MARKET 17.65196677 VWCE"): the expense
      // rules take that for an investment, not a spending ("BUY VWCE" came out as Other, 20.11.2026)
      desc: `${d.side.toUpperCase()} - MARKET ${Number(d.quantity)} ${d.ticker}`,
      note: 'the deal from the app (Revolut\'s combined report), until the Invest statement comes',
      key: `deal:${d.external_id}` })),
  ];
  const invest = investMoves.sort((p, q) => p.day.localeCompare(q.day) || p.order - q.order).map((x, i) => {
    investBal[x.currency] = Math.round(((investBal[x.currency] ?? 0) + x.amount) * 100) / 100;
    const at = new Date(Date.parse(`${x.day}T12:00:00Z`) + i).toISOString();
    return {
      user_id: userId, account: 'Revolut', tx_date: at, booked_at: at, description: x.desc, counterparty: null,
      amount: x.amount, currency: x.currency, category: null, balance_after: investBal[x.currency], synthetic: false, synthetic_kind: null,
      note: x.note, external_source: OPENBANKING_INVEST_SOURCE, external_id: dupKey(x.key),
    };
  });
  const { error: iDel } = await db.from('bank_transactions').delete().eq('user_id', userId).eq('external_source', OPENBANKING_INVEST_SOURCE);
  if (iDel) throw new Error(iDel.message);
  if (invest.length) {
    const { error } = await db.from('bank_transactions').insert(invest);
    if (error) throw new Error(error.message);
  }

  // Each fund's daily return and fee after its statement, through today.
  const est = fundReturnRows(userId, fundEnd, fundRows, fundOf, rows, await reportFundDays(db, userId));
  rows.push(...est);
  const returns = est.length;

  for (const src of [OPENBANKING_TRADE_SOURCE.fund, OPENBANKING_TRADE_SOURCE.savings, OPENBANKING_TRADE_SOURCE.metal]) {
    // the funds' returns Revolut's combined report gave ('report:...') stay: they're its, not stand-ins
    const { error } = await db.from('trades').delete().eq('user_id', userId).eq('external_source', src).not('external_id', 'like', 'report:%');
    if (error) throw new Error(error.message);
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from('trades').upsert(rows.slice(i, i + 500), { onConflict: 'user_id,external_source,external_id' });
    if (error) throw new Error(error.message);
  }
  return { transfers: transfers + invest.length, returns };
}

// A Revolut top-up from the Bank of Cyprus card (Apple Pay *2749) Revolut
// credits at once; BoC books it 1-4 days later, and its API doesn't list the
// card hold meanwhile -- the capital had the money twice (29.10.2026, the
// salary moved on the day it came). Until BoC books it, a stand-in BoC row
// takes it out: 'openbanking_boc' 'standin:<the top-up>', "PENDING: ...",
// booked in 2999 -- refresh_capital_daily's bank_pending counts it from the
// top-up's day on, the transfer matcher pairs it with the top-up. Every run
// rewrites them after all the banks' syncs, so one goes once BoC's own row
// (the amount, "Revolut", from 2 days before the top-up to a week after) is
// there. Temporary: a stopgap for these card top-ups only.
const TOPUP_RE = /top-?up by \*2749/i;
const STANDIN_DAYS = 7;
// deno-lint-ignore no-explicit-any
async function bocTopUpStandIns(db: any, userId: string): Promise<number> {
  const src = OPENBANKING_SOURCE['Bank of Cyprus'];
  const { data: had, error: hErr } = await db.from('bank_transactions').select('external_id')
    .eq('user_id', userId).eq('external_source', src).like('external_id', 'standin:%');
  if (hErr) throw new Error(hErr.message);
  const from = new Date(Date.now() - STANDIN_DAYS * 86400000).toISOString();
  const { data: tops, error: tErr } = await db.from('bank_transactions').select('external_source, external_id, tx_date, amount, currency, description')
    .eq('user_id', userId).eq('account', 'Revolut').gt('amount', 0).gte('tx_date', from).order('tx_date');
  if (tErr) throw new Error(tErr.message);
  const { data: boc, error: bErr } = await db.from('bank_transactions').select('tx_date, amount, currency')
    .eq('user_id', userId).eq('account', 'Bank of Cyprus').lt('amount', 0).ilike('description', '%revolut%').not('external_id', 'like', 'standin:%')
    .gte('tx_date', new Date(Date.parse(from) - 86400000).toISOString());
  if (bErr) throw new Error(bErr.message);
  const used = new Set<number>();
  const { data: last } = await db.from('bank_transactions').select('balance_after, currency')
    .eq('user_id', userId).eq('external_source', src).not('external_id', 'like', 'standin:%')
    .order('booked_at', { ascending: false }).order('tx_date', { ascending: false });
  const bal: Record<string, number> = {};
  for (const r of last ?? []) if (!(r.currency in bal)) bal[r.currency] = Number(r.balance_after ?? 0);
  const rows = [];
  for (const t of (tops ?? []).filter((x: { description: string }) => TOPUP_RE.test(x.description))) {
    const at = Date.parse(t.tx_date);
    const i = (boc ?? []).findIndex((b: { tx_date: string; amount: number; currency: string }, n: number) => !used.has(n)
      && b.currency === t.currency && Math.abs(Number(b.amount) + Number(t.amount)) < 0.005
      && Date.parse(b.tx_date) >= at - 86400000 * 2 && Date.parse(b.tx_date) <= at + STANDIN_DAYS * 86400000);
    if (i >= 0) { used.add(i); continue; }
    bal[t.currency] = round2((bal[t.currency] ?? 0) - Number(t.amount));
    rows.push({
      user_id: userId, account: 'Bank of Cyprus', tx_date: t.tx_date, booked_at: '2999-12-31T00:00:00Z', authorized_on: String(t.tx_date).slice(0, 10),
      description: `PENDING: Revolut top-up *2749 the bank hasn't booked yet (stand-in for ${t.external_id})`, counterparty: null,
      amount: -Number(t.amount), currency: t.currency, category: null, balance_after: bal[t.currency], synthetic: false, synthetic_kind: null,
      note: null, external_source: src, external_id: `standin:${t.external_source}:${t.external_id}`,
    });
  }
  // the daily job comes every 10 minutes: the same stand-ins stay as they are
  const key = (ids: string[]) => ids.sort().join('|');
  if (key((had ?? []).map((r: { external_id: string }) => r.external_id)) === key(rows.map(r => r.external_id))) return rows.length;
  const { error: dErr } = await db.from('bank_transactions').delete()
    .eq('user_id', userId).eq('external_source', src).like('external_id', 'standin:%');
  if (dErr) throw new Error(dErr.message);
  if (rows.length) {
    const { error } = await db.from('bank_transactions').insert(rows);
    if (error) throw new Error(error.message);
  }
  const { error: rq } = await db.rpc('request_capital_refresh', { p_user: userId });
  if (rq) throw new Error(rq.message);
  return rows.length;
}

// The end of the bank's latest account statement (statement_uploads), or null.
// deno-lint-ignore no-explicit-any
async function latestStatementEnd(db: any, userId: string, bank: { label: string; kind: string }): Promise<string | null> {
  const { data, error } = await db.from('statement_uploads').select('period_to')
    .eq('user_id', userId).eq('account', bank.label).eq('kind', bank.kind).not('period_to', 'is', null)
    .order('period_to', { ascending: false }).limit(1);
  if (error) throw new Error(error.message);
  return data?.[0]?.period_to ?? null;
}

// One currency of a bank, against its statement: the statement's rows of the
// window and the incoming ones (the API's, or a Revolut report's) pair up --
// same amount, the nearest day at most 3 apart (the API's booking date is the
// statement's started date, give or take the time zone, not its completed
// one); what's after the statement's end, or at its very end and not in it,
// goes into `write` (the pending ones too); a row on one side only inside
// the window, or a balance that doesn't add up, into `diffs`. `bal`: the
// bank's own balance now (a report's: its closing balance), when known.
// deno-lint-ignore no-explicit-any
async function reconcileAccount(db: any, userId: string, bank: { label: string; base: string }, ccy: string,
  booked: Tx[], pending: Tx[], bal: { amount: number; type: string; booked: boolean } | null,
  win: { checkFrom: string; edge: string; start: string }, write: Tx[], diffs: string[], balances: Record<string, unknown>,
  side: string): Promise<number> {
  const { checkFrom, edge, start } = win;
  // Revolut's combined report lists settlements (Completed Date). Card
  // authorization can precede settlement by more than the matching window.
  const dateColumn = side === 'report' ? 'booked_at' : 'tx_date';
  const { data: stored, error: sErr } = await db.from('bank_transactions')
    .select(`amount, tx_date:${dateColumn}, description`)
    .eq('user_id', userId).eq('external_source', bank.base).eq('currency', ccy).is('synthetic_kind', null)
    .gte(dateColumn, `${checkFrom}T00:00:00Z`);
  if (sErr) throw new Error(sErr.message);
  const { data: lastRow, error: lErr } = await db.from('bank_transactions').select('balance_after')
    .eq('user_id', userId).eq('external_source', bank.base).eq('currency', ccy)
    .order('booked_at', { ascending: false, nullsFirst: false }).order('tx_date', { ascending: false }).limit(1);
  if (lErr) throw new Error(lErr.message);
  const storedBalance = Number(lastRow?.[0]?.balance_after ?? 0);

  let matched = 0;
  const used = new Set<number>();
  for (const r of (stored ?? []).sort((p: { tx_date: string }, q: { tx_date: string }) => p.tx_date.localeCompare(q.tx_date))) {
    const day = String(r.tx_date).slice(0, 10);
    let i = -1, best = Infinity;
    booked.forEach((x, n) => {
      const gap = Math.abs(Date.parse(x.day) - Date.parse(day));
      if (!used.has(n) && Math.abs(x.amount - Number(r.amount)) < 0.005 && gap <= EDGE_DAYS * 86400000 && gap < best) { i = n; best = gap; }
    });
    if (i >= 0) { used.add(i); matched++; continue; }
    if (day <= edge && day >= start) diffs.push(`${ccy} statement ${day} ${r.amount} "${String(r.description ?? '').slice(0, 30)}" not in the ${side}`);
  }
  const before = write.length;
  booked.forEach((x, n) => {
    if (used.has(n) || x.day < checkFrom) return;
    if (x.day > edge) { write.push(x); return; }   // after the statement, or at its very end and not in it
    if (x.day >= start) diffs.push(`${ccy} ${side} ${x.day} ${x.amount} "${x.desc.slice(0, 30)}" not in the statement`);
  });
  const today = new Date().toISOString().slice(0, 10);
  for (const x of pending) write.push({ ...x, day: x.day || today });

  // The balance: the statement's plus what's written now (plus the pending, for an available balance).
  const added = round2(write.slice(before).filter(x => x.currency === ccy && x.status !== 'PDNG').reduce((a, x) => a + x.amount, 0));
  const expected = round2(storedBalance + added + (bal && !bal.booked ? pending.reduce((a, x) => a + x.amount, 0) : 0));
  balances[ccy] = { statement: storedBalance, added, expected, bank: bal?.amount ?? null, type: bal?.type ?? null };
  if (bal && Math.abs(bal.amount - expected) > 0.011)
    diffs.push(`${ccy} balance: statement ${storedBalance} + ${side} ${added}${bal.booked ? '' : ' + pending'} = ${expected}, the bank says ${bal.amount} (${bal.type})`);
  return matched;
}

// ---- Revolut's combined report (_shared/revolut_report.ts) ----

// The report's metal purchases (REPORT_METAL_SOURCE): the money paid, its currency, the day and the time.
type ReportedMetal = { day: string; currency: string; paid: number; at: string };
// deno-lint-ignore no-explicit-any
async function reportMetals(db: any, userId: string): Promise<ReportedMetal[]> {
  const { data, error } = await db.from('trades').select('trade_date, currency, quantity, price, external_id')
    .eq('user_id', userId).eq('external_source', REPORT_METAL_SOURCE);
  if (error) throw new Error(error.message);
  return (data ?? []).map((t: { trade_date: string; currency: string; quantity: number; price: number; external_id: string }) => ({
    day: String(t.trade_date).slice(0, 10), currency: t.currency, paid: round2(Number(t.quantity) * Number(t.price)),
    at: /^report:([^Z]+Z)/.exec(t.external_id)?.[1] ?? `${String(t.trade_date).slice(0, 10)}T00:00:00.000Z`,
  }));
}
// ...the one of an account's row: the same currency and money, a day apart at most (the report's time is UTC,
// the API's day the bank's); the money from the trade's units x price, rounded -- within a cent
const reportMetalOf = (reported: ReportedMetal[], x: { day: string; amount: number; currency: string }) =>
  reported.find(r => r.currency === x.currency && Math.abs(r.paid + x.amount) <= 0.011
    && Math.abs(Date.parse(r.day) - Date.parse(x.day)) <= 86400000);

type ReportStored = { id: number; tx_date: string; amount: number; currency: string; description: string; note?: string | null };
// the same transaction: the currency, the amount, at most 7 days apart -- a card's charge is in
// Open Banking on the day it was made, in the report on the day it settled (Crypto.com's -162 and
// -30 EUR: 18.11.2026 and 22.11.2026; with 3 days they were written twice, 28.11.2026)
const REPORT_MATCH_DAYS = 7;
const sameTx = (a: { day: string; amount: number; currency: string }, b: { day: string; amount: number; currency: string }) =>
  a.currency === b.currency && Math.abs(a.amount - b.amount) < 0.005
  && Math.abs(Date.parse(a.day) - Date.parse(b.day)) <= REPORT_MATCH_DAYS * 86400000;

// deno-lint-ignore no-explicit-any
async function reportRows(db: any, userId: string): Promise<ReportStored[]> {
  const { data, error } = await db.from('bank_transactions').select('id, tx_date, amount, currency, description, note')
    .eq('user_id', userId).eq('external_source', OPENBANKING_REPORT_SOURCE).order('tx_date');
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: ReportStored) => ({ ...r, amount: Number(r.amount) }));
}
// a metal purchase's units, kept in its row's note from the commodity statement ("XAU 0.088597 units")
const METAL_UNITS = /\b(XAU|XAG|XPT|XPD) ([0-9]+(?:\.[0-9]+)?) units\b/;
const reportTx = (r: ReportStored): Tx => {
  const u = METAL_UNITS.exec(String(r.note ?? ''));
  return { day: String(r.tx_date).slice(0, 10), amount: r.amount, currency: r.currency, ref: '',
    desc: String(r.description ?? ''), status: 'BOOK', code: /^Revolut Ltd$/i.test(String(r.description ?? '')) ? 'EXCHANGE' : '',
    ...(u ? { units: Number(u[2]) } : {}) };
};

// the report rows' running balance per currency, from 0, again
// deno-lint-ignore no-explicit-any
async function rebalanceReport(db: any, userId: string): Promise<void> {
  const bal: Record<string, number> = {};
  for (const r of await reportRows(db, userId)) {
    bal[r.currency] = round2((bal[r.currency] ?? 0) + r.amount);
    const { error } = await db.from('bank_transactions').update({ balance_after: bal[r.currency] }).eq('id', r.id);
    if (error) throw new Error(error.message);
  }
}

// The API's rows just written: a report row of the same transaction goes. The rest come back as Tx.
// deno-lint-ignore no-explicit-any
async function dropReportRowsFoundIn(db: any, userId: string, api: Tx[]): Promise<Tx[]> {
  const stored = await reportRows(db, userId);
  if (!stored.length) return [];
  const used = new Set<number>(), gone: number[] = [];
  for (const r of stored) {
    const t = reportTx(r);
    const i = api.findIndex((x, n) => !used.has(n) && sameTx(x, t));
    if (i >= 0) { used.add(i); gone.push(r.id); }
  }
  if (gone.length) {
    const { error } = await db.from('bank_transactions').delete().in('id', gone);
    if (error) throw new Error(error.message);
    await rebalanceReport(db, userId);
  }
  return stored.filter(r => !gone.includes(r.id)).map(reportTx);
}

// A report uploaded on the page: its current accounts' rows checked against
// the statement as the API's are, then written where neither the statement
// nor the API's rows have them (an upload again rewrites them); the metal
// purchases' time onto the rows of them that have none; the stand-ins
// (fund, savings, metal, Invest) rebuilt over the API's rows and these.
// deno-lint-ignore no-explicit-any
async function revolutReport(db: any, userId: string, csv: string): Promise<Record<string, unknown>> {
  if (!isRevolutReport(csv)) throw new Error('Not a Revolut combined report (it starts with "Current Accounts Summaries")');
  const rep = parseRevolutReport(csv);
  if (!rep.to || !rep.from) throw new Error('The report\'s period not found');
  const bank = BANKS.revolut;
  const lastEnd = await latestStatementEnd(db, userId, bank);
  if (!lastEnd) throw new Error('No Revolut statement uploaded yet -- the report\'s rows go on top of one');
  // the window: the statement's last month as far as the report reaches back
  const checkFrom = [addDays(lastEnd, -CHECK_DAYS), rep.from].sort()[1];
  const win = { checkFrom, edge: addDays(lastEnd, -EDGE_DAYS), start: addDays(checkFrom, EDGE_DAYS) };

  const write: Tx[] = [];
  const diffs: string[] = [];
  const balances: Record<string, unknown> = {};
  let matched = 0;
  for (const a of rep.accounts) {
    const booked: Tx[] = a.rows.filter(r => r.amount !== 0).map(r => ({ day: r.day, amount: r.amount, currency: a.currency, ref: '',
      desc: r.desc, status: 'BOOK', code: /^exchange$/i.test(r.category) ? 'EXCHANGE' : '' }));
    // the closing balance is the report's last day's: a check only when the report reaches the statement's end,
    // and begins by it (one from 01.12 over the statement of 20.11: the days between aren't in it)
    matched += await reconcileAccount(db, userId, bank, a.currency, booked, [],
      a.closing !== null && rep.to >= lastEnd && rep.from <= addDays(lastEnd, 1) ? { amount: a.closing, type: 'report closing', booked: true } : null,
      win, write, diffs, balances, 'report');
  }
  if (diffs.length) throw new Error(`Not understood -- nothing written. ${diffs.length} differences (the statement of ${lastEnd}): ${diffs.slice(0, 8).join('; ')}`);

  // The API's rows after the statement: what they have isn't written again.
  const { data: api, error: aErr } = await db.from('bank_transactions').select('tx_date, amount, currency, description')
    .eq('user_id', userId).eq('external_source', OPENBANKING_SOURCE.Revolut);
  if (aErr) throw new Error(aErr.message);
  // ...nor what an earlier report outside this one's days has (an upload
  // again rewrites its own days only: an older report doesn't take a newer one's rows; and
  // its own currencies only: an account's statement alone isn't about the others)
  const { error: dErr } = await db.from('bank_transactions').delete().eq('user_id', userId).eq('external_source', OPENBANKING_REPORT_SOURCE)
    .in('currency', rep.accounts.map(a => a.currency))
    .gte('tx_date', `${rep.from}T00:00:00Z`).lte('tx_date', `${rep.to}T23:59:59.999Z`);
  if (dErr) throw new Error(dErr.message);
  const have = [...(api ?? []).map((r: { tx_date: string; amount: number; currency: string }) =>
    ({ day: String(r.tx_date).slice(0, 10), amount: Number(r.amount), currency: r.currency })),
    ...(await reportRows(db, userId)).map(r => ({ day: String(r.tx_date).slice(0, 10), amount: r.amount, currency: r.currency }))]
    .sort((p, q) => p.day.localeCompare(q.day));
  // both by day, each taking the earliest it can: of several of one amount (Crypto.com's 5 EUR of
  // 27.11, 27.11 and 05.12, settled 01.12, 01.12 and 09.12) none is left without its own
  const used = new Set<number>();
  const fresh = [...write].sort((p, q) => p.day.localeCompare(q.day)).filter(x => {
    const i = have.findIndex((t, n) => !used.has(n) && sameTx(t, x));
    if (i >= 0) { used.add(i); return false; }
    return true;
  });

  // The new rows; the running balance per currency from 0 is worked out over all the report's rows below.
  const seen = new Map<string, number>();
  const metalsLeft = [...rep.metals];
  const rows = fresh.sort((p, q) => p.day.localeCompare(q.day)).map((x, i) => {
    const id = `revolut:${x.day}:${x.currency}:${x.amount}:${x.desc.slice(0, 60)}`;
    const n = seen.get(id) ?? 0; seen.set(id, n + 1);
    // a metal purchase: its own time, from the report's commodity statement
    const mi = x.code === 'EXCHANGE' ? metalsLeft.findIndex(m => m.at.slice(0, 10) === x.day && m.currency === x.currency && Math.abs(m.value - x.amount) < 0.005) : -1;
    const metal = mi >= 0 ? metalsLeft.splice(mi, 1)[0] : null;
    const at = metal ? new Date(metal.at).toISOString() : new Date(Date.parse(`${x.day}T00:00:00Z`) + i).toISOString();
    return {
      user_id: userId, account: bank.label, tx_date: at, booked_at: at, authorized_on: null, fx_rate: null,
      description: x.desc || '(no description)', counterparty: null, amount: x.amount, currency: x.currency, category: null,
      balance_after: 0, synthetic: false, synthetic_kind: null,
      note: `from Revolut's combined report (${rep.from}..${rep.to}): in neither the statement nor Open Banking`
        + (metal ? `; ${metal.metal} ${metal.units} units (the commodity statement)` : ''),
      external_source: OPENBANKING_REPORT_SOURCE, external_id: n ? `${id}:dup${n}` : id,
    };
  });
  if (rows.length) {
    const { error } = await db.from('bank_transactions').insert(rows);
    if (error) throw new Error(error.message);
  }
  await rebalanceReport(db, userId);

  // The metal purchases' time onto the Open Banking rows of them (the API gives the day only).
  let timed = 0;
  for (const m of metalsLeft) {
    const day = m.at.slice(0, 10);
    const { data: hit, error } = await db.from('bank_transactions').select('id, tx_date')
      .eq('user_id', userId).eq('external_source', OPENBANKING_SOURCE.Revolut).eq('currency', m.currency).eq('amount', m.value)
      .gte('tx_date', `${day}T00:00:00Z`).lte('tx_date', `${day}T00:00:01Z`).limit(1);
    if (error) throw new Error(error.message);
    if (!hit?.length) continue;
    const at = new Date(m.at).toISOString();
    const { error: uErr } = await db.from('bank_transactions').update({ tx_date: at, booked_at: at }).eq('id', hit[0].id);
    if (uErr) throw new Error(uErr.message);
    timed++;
  }

  // The metal purchases themselves, after the metal statement: trades of their own (REPORT_METAL_SOURCE); an upload
  // again rewrites its own days
  const { data: lastMetal } = await db.from('trades').select('trade_date').eq('user_id', userId)
    .eq('external_source', 'revolut_metal_csv').order('trade_date', { ascending: false }).limit(1);
  const metalEnd = lastMetal?.[0]?.trade_date ?? '';
  // (one without the metals' section says nothing of them)
  if (rep.hasMetals) {
    const { error: mdErr } = await db.from('trades').delete().eq('user_id', userId).eq('external_source', REPORT_METAL_SOURCE)
      .gte('trade_date', rep.from).lte('trade_date', rep.to);
    if (mdErr) throw new Error(mdErr.message);
  }
  const metalTrades = rep.metals.filter(m => m.at.slice(0, 10) > metalEnd && m.units > 0 && m.value < 0).map(m => ({
    user_id: userId, account: 'Revolut', ticker: m.metal, side: 'buy', quantity: m.units,
    price: Math.round(-m.value / m.units * 10000) / 10000, trade_date: m.at.slice(0, 10), currency: m.currency,
    fee_tax: null, fee_currency: null, nkd: null, exchange: null, estimated: false,
    note: `Exchanged to ${m.metal} (${m.value} ${m.currency}) at ${new Date(m.at).toISOString()} -- Revolut's combined report's commodity statement, until the metal statement comes`,
    external_source: REPORT_METAL_SOURCE, external_id: `report:${new Date(m.at).toISOString()}:${m.metal}:${m.units}`,
  }));
  if (metalTrades.length) {
    const { error } = await db.from('trades').upsert(metalTrades, { onConflict: 'user_id,external_source,external_id' });
    if (error) throw new Error(error.message);
  }

  // Each fund's daily return and service fee, after the fund statement: as the report gives them, not estimated
  // (rows 'report:...' under the stand-ins' source -- what the income counts; the fund statement takes their days
  // back as it does the stand-ins'); an upload again rewrites its own days
  const fundEnd = await revolutEndOf(db, userId, 'revolut_fund');
  // (one without the funds, as the accounts' own statements, leaves them)
  if (rep.funds.length || rep.fundClosing.length) {
    const { error: fdErr } = await db.from('trades').delete().eq('user_id', userId).eq('external_source', OPENBANKING_TRADE_SOURCE.fund)
      .like('external_id', 'report:%').gte('trade_date', rep.from).lte('trade_date', rep.to);
    if (fdErr) throw new Error(fdErr.message);
  }
  const fundTrades = rep.funds.filter(f => f.day > fundEnd).flatMap(f => [
    ['return', round2(f.gross - f.tax), `Return PAID ${f.currency} ${f.isin} -- Revolut's combined report (${rep.from}..${rep.to}), until the fund statement comes`],
    ['fee', -round2(f.fee), `Service Fee Charged ${f.currency} ${f.isin} -- Revolut's combined report (${rep.from}..${rep.to}), until the fund statement comes`],
  ].filter(([, q]) => q).map(([kind, q, note]) => ({
    user_id: userId, account: 'Revolut', ticker: f.isin, side: 'dividend', quantity: q, price: 0, trade_date: f.day, currency: f.currency,
    fee_tax: null, fee_currency: null, nkd: null, exchange: null, estimated: false, note,
    external_source: OPENBANKING_TRADE_SOURCE.fund, external_id: `report:${f.isin}:${f.day}:${kind}`,
  })));
  for (let i = 0; i < fundTrades.length; i += 500) {
    const { error } = await db.from('trades').upsert(fundTrades.slice(i, i + 500), { onConflict: 'user_id,external_source,external_id' });
    if (error) throw new Error(error.message);
  }

  // The brokerage (Invest) deals the report has, after the Invest statement's last row: stand-in trades
  // (their cash goes with the transfers' in revolutStandIns); an upload again rewrites its own days.
  const { data: lastInvest } = await db.from('bank_transactions').select('tx_date').eq('user_id', userId)
    .eq('external_source', 'revolut_invest_csv').order('tx_date', { ascending: false }).limit(1);
  const investEnd = lastInvest?.[0] ? String(lastInvest[0].tx_date).slice(0, 10) : '';
  // only a report with deals rewrites them: one with the section empty (Revolut's own, the deals
  // filled in by hand only meanwhile) took the VWCE buy of 20.11.2026 away and its 1000 EUR came
  // back as cash (28.11.2026)
  if (rep.invest.length) {
    const { error: idErr } = await db.from('trades').delete().eq('user_id', userId).eq('external_source', OPENBANKING_TRADE_SOURCE.invest)
      .gte('trade_date', rep.from).lte('trade_date', rep.to);
    if (idErr) throw new Error(idErr.message);
  }
  const deals = rep.invest.filter(t => t.at.slice(0, 10) > investEnd).map(t => ({
    user_id: userId, account: 'Revolut', ticker: t.ticker, side: /^SELL/.test(t.type) ? 'sell' : 'buy', quantity: t.quantity,
    price: t.price, trade_date: t.at.slice(0, 10), currency: t.currency, fee_tax: null, fee_currency: null, nkd: null, exchange: 'XETRA',
    // the deal as the app shows it -- exact, not an estimate; its own source only so the Invest statement replaces it
    estimated: false, note: `${t.type} at ${t.at} -- from the app (Revolut's combined report), until the Invest statement comes`,
    external_source: OPENBANKING_TRADE_SOURCE.invest, external_id: `report:${t.at}:${t.ticker}:${t.quantity}`,
  }));
  if (deals.length) {
    const { error } = await db.from('trades').upsert(deals, { onConflict: 'user_id,external_source,external_id' });
    if (error) throw new Error(error.message);
  }

  // The stand-ins over the API's rows and the report's.
  const { data: apiRows, error: rErr } = await db.from('bank_transactions').select('tx_date, amount, currency, description')
    .eq('user_id', userId).eq('external_source', OPENBANKING_SOURCE.Revolut).not('description', 'like', 'PENDING:%');
  if (rErr) throw new Error(rErr.message);
  const all: Tx[] = [...(apiRows ?? []).map((r: ReportStored) => reportTx({ ...r, id: 0, amount: Number(r.amount) })), ...(await reportRows(db, userId)).map(reportTx)];
  const standIn = await revolutStandIns(db, userId, all);
  // Each fund's units brought to the report's closing balance (a share is 1 of its currency): the stand-ins after
  // the fund statement follow the account's transfers and miss what the account doesn't show as one -- 20.11.2026,
  // $238 "Exchanged to USD" straight out of the EUR fund, which the API called "From Flexible Cash Funds" (the USD
  // fund 238 short, the EUR one ~217 over), the month's returns reinvested. One row a fund on the report's last day,
  // what's off; kept by the syncs ('report:'), the fund statement takes it back with its period.
  let fundAdjusted = 0;
  for (const f of rep.fundClosing) {
    if (rep.to <= fundEnd) continue;
    let units = 0;
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from('trades').select('side, quantity').eq('user_id', userId).eq('ticker', f.isin)
        .in('side', ['buy', 'sell']).lte('trade_date', rep.to).range(from, from + 999);
      if (error) throw new Error(error.message);
      for (const t of data ?? []) units += (t.side === 'buy' ? 1 : -1) * Number(t.quantity);
      if (!data || data.length < 1000) break;
    }
    const off = round2(f.closing - units);
    if (Math.abs(off) < 0.01) continue;
    const { error } = await db.from('trades').upsert({
      user_id: userId, account: 'Revolut', ticker: f.isin, side: off > 0 ? 'buy' : 'sell', quantity: Math.abs(off), price: 1, trade_date: rep.to,
      currency: f.currency, fee_tax: null, fee_currency: null, nkd: null, exchange: null, estimated: false,
      note: `Brought to Revolut's combined report's closing balance of ${f.closing} ${f.currency} on ${rep.to} (the stand-ins had ${round2(units)}), until the fund statement comes`,
      external_source: OPENBANKING_TRADE_SOURCE.fund, external_id: `report:adjust:${f.isin}:${rep.to}`,
    }, { onConflict: 'user_id,external_source,external_id' });
    if (error) throw new Error(error.message);
    fundAdjusted++;
  }
  const { error: rq } = await db.rpc('request_capital_refresh', { p_user: userId });
  if (rq) throw new Error(rq.message);
  return { report: `${rep.from}..${rep.to}`, after_statement: lastEnd, checked: { window: `${win.checkFrom}..${lastEnd}`, matched },
    balances, in_open_banking: write.length - fresh.length, written: rows.length, metal_times: timed, metal_trades: metalTrades.length, fund_returns: fundTrades.length, funds_adjusted: fundAdjusted, invest_deals: deals.length,
    fund_savings_trades: standIn.transfers, fund_returns_estimated: standIn.returns };
}

// One bank's session: checked against its statements, then its rows replaced.
// deno-lint-ignore no-explicit-any
async function syncBank(db: any, userId: string, jwt: string, bankKey: string, sessionId: string): Promise<Record<string, unknown>> {
  const bank = BANKS[bankKey];
  const src = OPENBANKING_SOURCE[bank.label];
  const s = await eb(jwt, 'GET', `/sessions/${sessionId}`);
  if (s.status !== 'AUTHORIZED') throw new Error(`The consent is ${s.status} -- connect ${bank.label} again`);

  // The latest statement's end.
  let lastEnd: string | null = await latestStatementEnd(db, userId, bank);
  if (!lastEnd) {
    const { data: last } = await db.from('bank_transactions').select('tx_date').eq('user_id', userId)
      .eq('external_source', bank.base).order('tx_date', { ascending: false }).limit(1);
    lastEnd = last?.[0] ? String(last[0].tx_date).slice(0, 10) : null;
  }
  if (!lastEnd) throw new Error(`No ${bank.label} statement uploaded yet -- the API's rows go on top of one`);
  const checkFrom = addDays(lastEnd, -CHECK_DAYS), edge = addDays(lastEnd, -EDGE_DAYS);
  // The window's start has the same give of a few days as its end: a payment
  // the API books on the window's first day and the statement a day before it
  // (or the other way round) is on one side only -- not a difference. The
  // sync after the statement of 19.11.2026 stopped on two such (Bolt, BTA, 20.10).
  const start = addDays(checkFrom, EDGE_DAYS);

  const write: Tx[] = [];
  const diffs: string[] = [];
  const balances: Record<string, unknown> = {};
  let matched = 0, pendingCount = 0;
  for (const uid of s.accounts ?? []) {
    const d = await eb(jwt, 'GET', `/accounts/${uid}/details`);
    const ccy = String(d.currency ?? '').toUpperCase();
    // every transaction since the check window, page by page
    const txs: Tx[] = [];
    let key = '';
    for (let page = 0; page < 50; page++) {
      const r = await eb(jwt, 'GET', `/accounts/${uid}/transactions?date_from=${checkFrom}${key ? `&continuation_key=${encodeURIComponent(key)}` : ''}`);
      // deno-lint-ignore no-explicit-any
      for (const x of r.transactions ?? [] as any[]) {
        const a = Number(x.transaction_amount?.amount);
        if (!Number.isFinite(a)) continue;
        // the day it was made, when the bank gives it (Revolut books a card payment a day or two later)
        const madeDay = x.transaction_date ? String(x.transaction_date).slice(0, 10) : undefined;
        const bookedDay = String(x.booking_date ?? x.value_date ?? x.transaction_date ?? '').slice(0, 10);
        txs.push({
          // a purchase made after the booking day's cut-off (Revolut books a payment made just after midnight
          // on the day before, e.g. made 21.10 00:37 booked 20.10): the day it was made, 21.10
          day: madeDay && madeDay > bookedDay && Date.parse(madeDay) - Date.parse(bookedDay) <= 86400000 ? madeDay : bookedDay,
          made: madeDay,
          // a card payment in another currency: the rate it was converted at, as
          // the other currency per unit of the account's (Revolut: "2.8798... EUR"
          // for 40 GEL paid with 13.89 EUR) -- the expenses take what it cost over
          // the market rate as a fee (migration ...151)
          fx: (() => {
            const r = Number(x.exchange_rate?.exchange_rate);
            if (!Number.isFinite(r) || r <= 0) return undefined;
            const unit = String(x.exchange_rate?.unit_currency ?? '').toUpperCase();
            return !unit || unit === String(x.transaction_amount?.currency ?? ccy).toUpperCase() ? r : 1 / r;
          })(),
          amount: round2(x.credit_debit_indicator === 'DBIT' ? -Math.abs(a) : Math.abs(a)),
          currency: String(x.transaction_amount?.currency ?? ccy).toUpperCase(), ref: String(x.entry_reference ?? ''),
          desc: String((x.remittance_information ?? []).join(' ') || x.creditor?.name || x.debtor?.name || '').trim().slice(0, 500),
          status: String(x.status ?? 'BOOK'), code: String(x.bank_transaction_code?.code ?? ''),
        });
      }
      key = r.continuation_key ?? '';
      if (!key) break;
    }
    // 0.00 rows (card checks) move nothing and the statement leaves them out
    const booked = txs.filter(x => x.status === 'BOOK' && x.day && x.amount !== 0);
    const pending = txs.filter(x => x.status === 'PDNG' && x.amount !== 0);
    pendingCount += pending.length;

    const b = await eb(jwt, 'GET', `/accounts/${uid}/balances`);
    // deno-lint-ignore no-explicit-any
    const pick = (types: string[]) => (b.balances ?? []).find((x: any) => types.includes(x.balance_type));
    const bookedBal = pick(['CLBD', 'ITBD', 'OPBD']);
    const bal = bookedBal ?? pick(['ITAV', 'CLAV', 'XPCD', 'OTHR']);
    matched += await reconcileAccount(db, userId, bank, ccy, booked, pending,
      bal ? { amount: round2(Number(bal.balance_amount?.amount)), type: bal.balance_type, booked: !!bookedBal } : null,
      { checkFrom, edge, start }, write, diffs, balances, 'API');
  }
  if (diffs.length) throw new Error(`Not understood -- nothing replaced. ${diffs.length} differences (after the statement of ${lastEnd}): ${diffs.slice(0, 8).join('; ')}`);

  // A statement uploaded while this ran (the page syncs after each file, and
  // several Revolut files go one after another): its rows stand for its days,
  // so these -- read on top of the older statement -- aren't written; the sync
  // its own upload started does it. Without this, the sync after the fund's
  // file wrote back 16.10-19.11 five seconds after the account's statement of
  // 19.11 had taken those days (20.11.2026): every purchase twice.
  if ((await latestStatementEnd(db, userId, bank)) !== lastEnd)
    return { after_statement: lastEnd, written: 0, superseded: true, period_to: new Date().toISOString().slice(0, 10), valid_until: s.access?.valid_until ?? null };

  // Replace: this bank's API rows, from 0 per currency, in booking order.
  const { error: dErr } = await db.from('bank_transactions').delete().eq('user_id', userId).eq('external_source', src);
  if (dErr) throw new Error(dErr.message);
  const bal: Record<string, number> = {};
  const seen = new Map<string, number>();
  // a metal purchase the report gave the time of (REPORT_METAL_SOURCE): that time, every sync
  const reported = bankKey === 'revolut' ? await reportMetals(db, userId) : [];
  const rows = write.sort((p, q) => p.day.localeCompare(q.day)).map((x, i) => {
    bal[x.currency] = round2((bal[x.currency] ?? 0) + x.amount);
    const pend = x.status === 'PDNG';
    const id = (pend ? 'pending:' : '') + (x.ref ? `${bankKey}:${x.ref}` : `${bankKey}:${x.day}:${x.currency}:${x.amount}:${x.desc.slice(0, 60)}`);
    const n = seen.get(id) ?? 0; seen.set(id, n + 1);
    const metalAt = !pend && x.amount < 0 && (/^Exchanged to (XAU|XAG|XPT|XPD)\b/i.test(x.desc) || /^Revolut Ltd$/i.test(x.desc))
      ? reportMetalOf(reported, x)?.at : undefined;
    const at = metalAt ?? new Date(Date.parse(`${x.day}T00:00:00Z`) + i).toISOString();
    // the day a card payment was made, when the bank books it days later
    // (BoC: "Card 4***7924 2026-10-29 4493.22 EUR ..." booked 02.11.2026) --
    // as import-boc-statement has it: the capital counts it from then, and
    // the transfer matcher pairs a Revolut top-up with it (it took the
    // booking day and found none, 01.11.2026)
    const made = x.desc.match(/\bCard \S+ (\d{4}-\d{2}-\d{2})\b/) ?? x.desc.match(/\bATM Cash (?:Withdrawal|Deposit) (\d{4}-\d{2}-\d{2})\b/);
    return {
      user_id: userId, account: bank.label, tx_date: at, booked_at: at, authorized_on: [made?.[1], x.made].filter((m): m is string => !!m && m < x.day).sort()[0] ?? null, fx_rate: x.fx ?? null,
      description: (pend ? 'PENDING: ' : '') + (x.desc || '(no description)'), counterparty: null,
      amount: x.amount, currency: x.currency, category: null, balance_after: bal[x.currency], synthetic: false, synthetic_kind: null,
      note: null, external_source: src, external_id: n ? `${id}:dup${n}` : id,
    };
  });
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from('bank_transactions').upsert(rows.slice(i, i + 500), { onConflict: 'user_id,external_source,external_id' });
    if (error) throw new Error(error.message);
  }
  // ...and one that came between that check and the writing: its days back, as its import does
  const newEnd = await latestStatementEnd(db, userId, bank);
  if (newEnd && newEnd !== lastEnd) await removeOpenBankingCash(db, userId, src, newEnd);
  // A Revolut report's rows the API now has too go: the API's are the record
  // (its reference, the rate, the day made); the rest stay and stand in with them.
  const reportLeft = bankKey === 'revolut' ? await dropReportRowsFoundIn(db, userId, write) : [];
  const standIn = bankKey === 'revolut' ? await revolutStandIns(db, userId, [...write.filter(x => x.status !== 'PDNG'), ...reportLeft]) : { transfers: 0, returns: 0 };
  if (rows.length || standIn.transfers || standIn.returns) {
    const { error: rq } = await db.rpc('request_capital_refresh', { p_user: userId });
    if (rq) throw new Error(rq.message);
  }
  return { after_statement: lastEnd, written: rows.length, fund_savings_trades: standIn.transfers, fund_returns_estimated: standIn.returns, pending: pendingCount, checked: { window: `${checkFrom}..${lastEnd}`, matched },
    balances, period_to: new Date().toISOString().slice(0, 10), valid_until: s.access?.valid_until ?? null };
}

Deno.serve(async (req) => {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    let userId: string | null = null;
    const authHeader = req.headers.get('Authorization');
    if (authHeader) {
      const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
      userId = (await asUser.auth.getUser()).data.user?.id ?? null;
    }
    // Without a user: only the daily job, with the cron secret.
    if (!userId && !(await fromCron(req))) return notFromCron();

    // Revolut's combined report from the page (?action=revolut_report, the CSV
    // as the body): no Enable Banking needed.
    if (new URL(req.url).searchParams.get('action') === 'revolut_report') {
      if (!userId) return json({ error: 'Sign in to upload a report' }, 401);
      try { return json(await revolutReport(db, userId, await req.text())); }
      catch (err) { return json({ error: String(err) }, 400); }
    }

    let q = db.rpc('enablebanking_credentials');
    if (userId) q = q.eq('user_id', userId);
    const { data: creds, error: cErr } = await q;
    if (cErr) throw new Error(cErr.message);
    const apps = (creds ?? []) as { user_id: string; app_id: string; private_key: string }[];
    if (!apps.length) {
      if (!userId) return json({ users: 0 });
      return json({ error: 'No Enable Banking application: enter its id and key on the page (My portfolio -> Revolut & Bank of Cyprus)' }, 400);
    }
    const body = await req.json().catch(() => ({}));

    PSU = {};
    if (userId) {
      const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
      if (ip) PSU = { 'Psu-Ip-Address': ip, 'Psu-User-Agent': req.headers.get('user-agent') ?? 'Mozilla/5.0' };
      const app = apps[0];
      let jwt: string;
      try { jwt = await jwtOf(app.app_id, app.private_key); } catch (err) { return json({ error: `The key doesn't load: ${String(err)}` }, 400); }
      // Save: the application, as Enable Banking sees it.
      if (body.check) {
        try {
          const a = await eb(jwt, 'GET', '/application');
          return json({ name: a.name, active: a.active, environment: a.environment, countries: a.countries });
        } catch (err) { return json({ error: String(err) }, 400); }
      }
      // Connect a bank: the link to its consent page.
      if (body.action === 'connect') {
        const bank = BANKS[body.bank];
        if (!bank) return json({ error: `Unknown bank ${body.bank}` }, 400);
        try {
          const { aspsps = [] } = await eb(jwt, 'GET', `/aspsps?country=${bank.country}&psu_type=personal&service=AIS`);
          // deno-lint-ignore no-explicit-any
          const a = aspsps.find((x: any) => x.name.toLowerCase() === bank.name.toLowerCase()) ?? aspsps.find((x: any) => x.name.toLowerCase().includes(bank.name.toLowerCase()));
          if (!a) return json({ error: `${bank.name} isn't in Enable Banking's list for ${bank.country}` }, 400);
          const seconds = Math.min(Number(a.maximum_consent_validity) || MAX_CONSENT_S, MAX_CONSENT_S) - 600;
          const r = await eb(jwt, 'POST', '/auth', {
            access: { valid_until: new Date(Date.now() + seconds * 1000).toISOString(), balances: true, transactions: true },
            aspsp: { name: a.name, country: bank.country }, state: body.bank, redirect_url: REDIRECT, psu_type: 'personal',
          });
          return json({ url: r.url });
        } catch (err) { return json({ error: String(err) }, 400); }
      }
      // The rates a bank converted card payments at, as far back as it gives them
      // (03.11.2026: the expenses split such a payment into the purchase and the
      // fee, migration ...151, but the rows from before the daily sync kept it,
      // and the statements' CSV, have none): every transaction with an
      // exchange_rate since body.from, onto the stored row -- the API's own by its
      // reference, a statement's one by the account's currency, the amount and the
      // day (the day before to two after). Run from the page: many pages of
      // transactions, which the bank allows only with the user there.
      if (body.action === 'fx_backfill') {
        const bank = BANKS[body.bank];
        if (!bank) return json({ error: `Unknown bank ${body.bank}` }, 400);
        try {
          const { data: sess } = await db.from('broker_credentials').select('query_id').eq('user_id', userId).eq('broker', `eb:${body.bank}`).maybeSingle();
          if (!sess?.query_id) return json({ error: `${bank.label} isn't connected` }, 400);
          const s = await eb(jwt, 'GET', `/sessions/${sess.query_id}`);
          const from = /^\d{4}-\d{2}-\d{2}$/.test(String(body.from ?? '')) ? String(body.from) : '2023-01-01';
          let api = 0, withFx = 0, updated = 0, earliest = '';
          for (const uid of s.accounts ?? []) {
            const d = await eb(jwt, 'GET', `/accounts/${uid}/details`);
            const ccy = String(d.currency ?? '').toUpperCase();
            let key = '';
            for (let page = 0; page < 200; page++) {
              const r = await eb(jwt, 'GET', `/accounts/${uid}/transactions?date_from=${from}${key ? `&continuation_key=${encodeURIComponent(key)}` : ''}`);
              // deno-lint-ignore no-explicit-any
              for (const x of r.transactions ?? [] as any[]) {
                api++;
                const day = String(x.booking_date ?? x.value_date ?? x.transaction_date ?? '').slice(0, 10);
                if (day && (!earliest || day < earliest)) earliest = day;
                const rate = Number(x.exchange_rate?.exchange_rate);
                const a = Number(x.transaction_amount?.amount);
                if (!day || !Number.isFinite(rate) || rate <= 0 || !Number.isFinite(a)) continue;
                const txCcy = String(x.transaction_amount?.currency ?? ccy).toUpperCase();
                const unit = String(x.exchange_rate?.unit_currency ?? '').toUpperCase();
                const fx = !unit || unit === txCcy ? rate : 1 / rate;
                const amount = round2(x.credit_debit_indicator === 'DBIT' ? -Math.abs(a) : Math.abs(a));
                withFx++;
                const ref = String(x.entry_reference ?? '');
                let n = 0;
                if (ref) {
                  const { data, error } = await db.from('bank_transactions').update({ fx_rate: fx })
                    .eq('user_id', userId).eq('external_source', bank.base).in('external_id', [`${body.bank}:${ref}`, `pending:${body.bank}:${ref}`]).select('id');
                  if (error) throw new Error(error.message);
                  n = data?.length ?? 0;
                }
                if (!n) {
                  const { data: cand, error } = await db.from('bank_transactions').select('id')
                    .eq('user_id', userId).eq('account', bank.label).eq('currency', txCcy).eq('amount', amount).is('fx_rate', null)
                    .gte('tx_date', `${addDays(day, -1)}T00:00:00Z`).lte('tx_date', `${addDays(day, 2)}T23:59:59Z`).order('tx_date').limit(1);
                  if (error) throw new Error(error.message);
                  if (cand?.length) {
                    const { error: uErr } = await db.from('bank_transactions').update({ fx_rate: fx }).eq('id', cand[0].id);
                    if (uErr) throw new Error(uErr.message);
                    n = 1;
                  }
                }
                updated += n;
              }
              key = r.continuation_key ?? '';
              if (!key) break;
            }
          }
          const { error: rq } = await db.rpc('request_capital_refresh', { p_user: userId });
          if (rq) throw new Error(rq.message);
          return json({ bank: bank.label, api, with_fx: withFx, updated, earliest });
        } catch (err) { return json({ error: String(err) }, 400); }
      }
      // A look at one bank's raw transactions next to its statement's, the check
      // window -- kept as broker_credentials 'eb:<bank>:debug' to compare by hand
      // when the check fails.
      if (body.action === 'debug') {
        const bank = BANKS[body.bank];
        if (!bank) return json({ error: `Unknown bank ${body.bank}` }, 400);
        try {
          const { data: sess } = await db.from('broker_credentials').select('query_id').eq('user_id', userId).eq('broker', `eb:${body.bank}`).maybeSingle();
          if (!sess?.query_id) return json({ error: `${bank.label} isn't connected` }, 400);
          const s = await eb(jwt, 'GET', `/sessions/${sess.query_id}`);
          const { data: ups } = await db.from('statement_uploads').select('period_to').eq('user_id', userId).eq('account', bank.label)
            .eq('kind', bank.kind).order('period_to', { ascending: false }).limit(1);
          const lastEnd = ups?.[0]?.period_to ?? new Date().toISOString().slice(0, 10);
          const from = addDays(lastEnd, -CHECK_DAYS);
          const out = [];
          for (const uid of s.accounts ?? []) {
            const d = await eb(jwt, 'GET', `/accounts/${uid}/details`);
            const ccy = String(d.currency ?? '').toUpperCase();
            const api = [];
            let key = '';
            for (let page = 0; page < 50; page++) {
              const r = await eb(jwt, 'GET', `/accounts/${uid}/transactions?date_from=${from}${key ? `&continuation_key=${encodeURIComponent(key)}` : ''}`);
              // deno-lint-ignore no-explicit-any
              for (const x of r.transactions ?? [] as any[]) api.push([x.booking_date, x.value_date, x.transaction_date, x.status, x.credit_debit_indicator,
                x.transaction_amount?.amount, x.transaction_amount?.currency, String((x.remittance_information ?? []).join(' ') || x.creditor?.name || x.debtor?.name || '').slice(0, 40),
                x.exchange_rate ? `fx ${x.exchange_rate.exchange_rate} ${x.exchange_rate.unit_currency ?? ''}` : '', x.bank_transaction_code?.code ?? '']);
              key = r.continuation_key ?? '';
              if (!key) break;
            }
            const { data: stored } = await db.from('bank_transactions').select('tx_date, booked_at, amount, description')
              .eq('user_id', userId).eq('external_source', bank.base).eq('currency', ccy).gte('tx_date', `${from}T00:00:00Z`).order('tx_date');
            if (!api.length && !stored?.length) continue;
            out.push({ ccy, api, stored: (stored ?? []).map((r: { tx_date: string; booked_at: string | null; amount: number; description: string }) =>
              [String(r.tx_date).slice(0, 10), r.booked_at ? String(r.booked_at).slice(0, 10) : null, r.amount, String(r.description ?? '').slice(0, 40)]) });
          }
          const kept = JSON.stringify({ window: `${from}..${lastEnd}`, accounts: out });
          const { error } = await db.from('broker_credentials').upsert({ user_id: userId, broker: `eb:${body.bank}:debug`,
            last_sync_at: new Date().toISOString(), last_sync_result: kept, updated_at: new Date().toISOString() }, { onConflict: 'user_id,broker' });
          if (error) throw new Error(error.message);
          return json({ bank: bank.label, accounts: out.length, api: out.reduce((a, x) => a + x.api.length, 0), stored: out.reduce((a, x) => a + x.stored.length, 0) });
        } catch (err) { return json({ error: String(err) }, 400); }
      }
      // Back from the bank: the code becomes the bank's session.
      if (body.action === 'session') {
        const bank = BANKS[body.state];
        if (!bank || !body.code) return json({ error: 'Unknown return from the bank' }, 400);
        try {
          const s = await eb(jwt, 'POST', '/sessions', { code: body.code });
          const until = String(s.access?.valid_until ?? '').slice(0, 10) || null;
          const { error } = await db.from('broker_credentials').upsert({
            user_id: userId, broker: `eb:${body.state}`, query_id: s.session_id, token_expires: until, updated_at: new Date().toISOString(),
          }, { onConflict: 'user_id,broker' });
          if (error) throw new Error(error.message);
          return json({ bank: bank.label, accounts: (s.accounts ?? []).length, valid_until: until });
        } catch (err) { return json({ error: String(err) }, 400); }
      }
    }

    // The cron just after midnight UTC: only the funds' estimated return for
    // the new day, no bank call.
    if (!userId && body.action === 'estimates') {
      const out = [];
      for (const app of apps) {
        const { data: rev } = await db.from('broker_credentials').select('broker').eq('user_id', app.user_id).eq('broker', 'eb:revolut').maybeSingle();
        if (!rev) continue;
        try { out.push({ user: app.user_id, returns: await revolutReturnsOnly(db, app.user_id) }); }
        catch (err) { out.push({ user: app.user_id, error: String(err) }); }
      }
      return json({ estimates: out });
    }

    // Every session (the page's "Sync now": the user's; the daily job: everyone's).
    const results = [];
    for (const app of apps) {
      const { data: sessions, error } = await db.from('broker_credentials').select('broker, query_id, last_sync_at, last_sync_result')
        .eq('user_id', app.user_id).like('broker', 'eb:%');
      if (error) throw new Error(error.message);
      let jwt = '';
      try { jwt = await jwtOf(app.app_id, app.private_key); } catch { /* reported per session below */ }
      for (const s of sessions ?? []) {
        if (!BANKS[s.broker.slice(3)]) continue;   // e.g. 'eb:revolut:debug'
        // The daily job (every 10 minutes 04:00-07:59 UTC): each bank once a
        // day -- a good run today, or the bank's rate limit hit today, waits
        // for tomorrow (a failed run is retried by the next slot).
        if (!userId && s.last_sync_at && s.last_sync_at.slice(0, 10) >= new Date().toISOString().slice(0, 10)
          && (!(s.last_sync_result || '').startsWith('{"error"') || /RATE_LIMIT|\b429\b/.test(s.last_sync_result || ''))) continue;
        let result: Record<string, unknown>;
        try {
          if (!jwt) throw new Error("The application's key doesn't load");
          result = await syncBank(db, app.user_id, jwt, s.broker.slice(3), s.query_id);
        } catch (err) { result = { error: String(err) }; }
        // a failed run keeps the day the data was last good up to -- the
        // page's "Statements to" mustn't fall back to the statement's end
        if (result.error) {
          let prev: Record<string, unknown> = {};
          try { prev = JSON.parse(s.last_sync_result || '{}'); } catch { /* not JSON */ }
          const ok = prev.period_to ?? prev.last_ok;
          if (ok) result.last_ok = ok;
        }
        let kept = JSON.stringify(result);
        if (kept.length > 4000) kept = JSON.stringify({ ...result, balances: undefined });
        if (kept.length > 4000) kept = JSON.stringify(result.error ? { error: String(result.error).slice(0, 3700), last_ok: result.last_ok } : { period_to: result.period_to });
        await db.from('broker_credentials').update({ last_sync_at: new Date().toISOString(), last_sync_result: kept })
          .eq('user_id', app.user_id).eq('broker', s.broker);
        results.push({ bank: s.broker.slice(3), ...result });
      }
      if ((sessions ?? []).some(s => s.broker === 'eb:boc')) {
        try { await bocTopUpStandIns(db, app.user_id); } catch (err) { results.push({ bank: 'boc', standin_error: String(err) }); }
      }
      // a waiting receipt (migration ...179) may now match a row this sync
      // just wrote; db is the service role here, so p_user is required
      // (there's no signed-in session's auth.uid() to fall back on)
      if (sessions?.length) {
        try { await db.rpc('match_receipts', { p_user: app.user_id }); } catch (err) { results.push({ bank: 'receipts', match_error: String(err) }); }
      }
    }
    if (userId) return json({ sessions: results });
    return json({ users: apps.length, sessions: results.length, errors: results.filter(r => r.error).length });
  } catch (err) {
    return json({ error: String(err) }, 500);
  }
});
