// Revolut's combined report of every account (the app: Statements -> "all
// accounts", one CSV of sections): the current accounts' transactions by day
// (no time) with each account's running and closing balance, the funds'
// daily returns, and the metal purchases to the millisecond. sync-openbanking
// ({"action": "revolut_report"}) takes the current accounts' rows as the
// Open Banking API's are taken -- checked against the statement, written only
// where neither the statement nor the API has them -- and the metal
// purchases' time onto the rows that have none.

export type ReportRow = { day: string; desc: string; category: string; amount: number; balance: number | null };
export type ReportAccount = { currency: string; closing: number | null; rows: ReportRow[] };
export type ReportMetal = { at: string; metal: string; units: number; value: number; currency: string };
// a brokerage (Invest) deal, in the Invest statement's own columns -- the
// report's Investment Services section, empty until the deal settles: filled
// in by hand from the app meanwhile (20.11.2026, VWCE bought at 21:12)
export type ReportInvest = { at: string; ticker: string; type: string; quantity: number; price: number; total: number; currency: string };
// a Flexible Cash Fund's day (its "Transaction statement (only returns)"): the return before tax and fee, its tax,
// the service fee -- in the fund's own currency; isin: the fund's, from its summary ("Fund ISIN")
export type ReportFundDay = { currency: string; isin: string; day: string; gross: number; tax: number; fee: number };
// a fund's closing balance (its summary's "Deposit value"), in its own currency -- a share is 1 of it
export type ReportFundClosing = { currency: string; isin: string; closing: number };
export type RevolutReport = { from: string; to: string; accounts: ReportAccount[]; metals: ReportMetal[]; invest: ReportInvest[]; funds: ReportFundDay[];
  fundClosing: ReportFundClosing[]; fundCoverage: string[];
  // it has the metals' section (the page's CSV of the accounts' own statements has it only with the metal's among them)
  hasMetals: boolean };

// RFC 4180: quoted cells may hold commas and doubled quotes.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const SYMBOL_CCY: Record<string, string> = { '€': 'EUR', '$': 'USD', '£': 'GBP', '₪': 'ILS' };
// "-€3,800.00", "$238.00", "0.00 AED", "₪0.00" -> a number, the sign kept
function money(s: string): number | null {
  const t = (s ?? '').trim();
  if (!t || !/\d/.test(t)) return null;
  const n = Number(t.replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? (t.includes('-') ? -n : n) : null;
}
function currencyOf(s: string): string {
  const t = (s ?? '').trim();
  const sym = Object.keys(SYMBOL_CCY).find(k => t.includes(k));
  return sym ? SYMBOL_CCY[sym] : (t.match(/\b([A-Z]{3})\b/)?.[1] ?? '');
}
const MONTHS: Record<string, string> = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
// "Nov 5, 2026" -> "2026-11-05"
function dayOf(s: string): string | null {
  const m = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec((s ?? '').trim());
  return m && MONTHS[m[1]] ? `${m[3]}-${MONTHS[m[1]]}-${m[2].padStart(2, '0')}` : null;
}

export function isRevolutReport(text: string): boolean {
  return /^﻿?"?Current Accounts Summaries"?,/.test(text) && /Current Accounts Transaction Statements/.test(text);
}

export function parseRevolutReport(text: string): RevolutReport {
  const rows = parseCsv(text);
  const accounts = new Map<string, ReportAccount>();
  const acc = (ccy: string) => {
    if (!accounts.has(ccy)) accounts.set(ccy, { currency: ccy, closing: null, rows: [] });
    return accounts.get(ccy)!;
  };
  const metals: ReportMetal[] = [];
  const invest: ReportInvest[] = [];
  let investHeader = false;
  let part = '', ccy = '', daysOwned = 0, to = '';
  let col: { amount: number[]; balance: number[]; fee: number[] } | null = null;
  // the running balance of each account so far: the fee column is taken off a row's amount only
  // when the balance moved by that much (28.11.2026: "Premium plan fee" -110, its Fees 110 too --
  // the fee itself, not one on top: 302 -> 192)
  const lastBalance = new Map<string, number>();
  let purchaseValue = -1, hasMetals = false;
  // the funds: the currency of the fund the lines are about, its ISIN, the returns' columns
  let fundCcy = '';
  const fundIsin = new Map<string, string>();
  let fundCol: { gross: number[]; tax: number[]; other: number[]; fee: number[] } | null = null;
  const fundDays: Omit<ReportFundDay, 'isin'>[] = [];
  const returnSections = new Set<string>();
  const fundClose = new Map<string, number>();
  for (const r of rows) {
    const c0 = (r[0] ?? '').trim();
    const fundHead = /^Flexible Cash Funds\s+\(([A-Z]{3})\)$/.exec(c0);
    if (fundHead) { fundCcy = fundHead[1]; fundCol = null; continue; }
    if (c0 === 'Fund ISIN' && fundCcy && /^[A-Z]{2}[A-Z0-9]{9}\d$/.test((r[1] ?? '').trim())) fundIsin.set(fundCcy, (r[1] ?? '').trim());
    // Annual summaries put quarterly averages before the closing balance.
    const close = r.findIndex(x => x.trim() === 'Closing balance');
    const closing = (currency: string) => money(r.slice(close + 1).find(x => currencyOf(x) === currency) ?? r[close + 1]);
    if (close >= 0 && part.startsWith('Flexible Cash Funds') && part !== 'Flexible Cash Funds Transaction Statements' && fundCcy) {
      const v = closing(fundCcy);
      if (v !== null) fundClose.set(fundCcy, v);
    }
    if (/^(Current Accounts Summaries|Current Accounts Transaction Statements|Savings Accounts|Flexible Cash Funds|Investment Services|Crypto|Commodity)/.test(c0)
      && !/^Flexible Cash Funds\s+\(/.test(c0)) { part = c0; ccy = ''; col = null; purchaseValue = -1; investHeader = false; continue; }
    const head = /^Personal Account \(([A-Z]{3})\)$/.exec(c0);
    if (head) { ccy = head[1]; col = null; continue; }
    if ((r[2] ?? '').trim() === 'Days owned (in selected period)') daysOwned = Math.max(daysOwned, Number(r[3]) || 0);
    for (const cell of r.slice(0, 2)) { const d = dayOf(cell); if (d && d > to) to = d; }

    if (part === 'Current Accounts Summaries' && ccy && close >= 0)
      acc(ccy).closing = closing(ccy);  // in the account's own currency
    if (part === 'Current Accounts Transaction Statements' && ccy) {
      if (c0 === 'Date') {
        // a foreign account's amounts come twice, in euros and in its own currency (the order has
        // changed: euros first in the report of 28.11.2026) -- each row's cell in the account's own
        // currency is taken, by its symbol
        const all = (name: string) => r.flatMap((h, i) => (h.trim() === name ? [i] : []));
        col = { amount: all('Money in/out'), balance: all('Balance'), fee: all('Fees') };
        continue;
      }
      const day = dayOf(c0);
      if (day && col) {
        const own = (cols: number[]) => {
          if (!cols.length) return null;
          const i = cols.find(n => currencyOf(r[n]) === ccy) ?? cols[0];
          return money(r[i]);
        };
        const amount = own(col.amount);
        if (amount === null) continue;
        const fee = Math.abs(own(col.fee) ?? 0);
        const balance = own(col.balance);
        const prev = lastBalance.get(ccy);
        const moved = balance !== null && prev !== undefined ? Number((balance - prev).toFixed(8)) : null;
        const net = fee && (moved === null || Math.abs(moved - (amount - fee)) < 0.005) ? amount - fee : amount;
        if (balance !== null) lastBalance.set(ccy, balance);
        acc(ccy).rows.push({ day, desc: (r[1] ?? '').trim(), category: (r[2] ?? '').trim(),
          amount: Number(net.toFixed(8)), balance });
      }
    }
    // Date,Description,"Net return","Tax withheld","Other taxes","Service fees","Net return distributed and withdrawn" --
    // a foreign fund's each twice, its own currency and euros ("Net return" is before the tax and the fee: 0.50 - 0.06 = 0.44)
    if (part === 'Flexible Cash Funds Transaction Statements' && fundCcy) {
      if (c0 === 'Date') {
        const all = (name: string) => r.flatMap((h, i) => (h.trim() === name ? [i] : []));
        if (all('Net return').length && all('Service fees').length) returnSections.add(fundCcy);
        fundCol = { gross: all('Net return'), tax: all('Tax withheld'), other: all('Other taxes'), fee: all('Service fees') };
        continue;
      }
      const day = dayOf(c0);
      if (day && fundCol) {
        const own = (cols: number[]) => {
          if (!cols.length) return 0;
          const i = cols.find(n => currencyOf(r[n]) === fundCcy) ?? cols[0];
          return money(r[i]) ?? 0;
        };
        const gross = own(fundCol.gross);
        if (gross || own(fundCol.fee)) fundDays.push({ currency: fundCcy, day, gross, tax: own(fundCol.tax) + own(fundCol.other), fee: Math.abs(own(fundCol.fee)) });
      }
    }
    // Date,Ticker,Type,Quantity,Price per share,Total Amount,Currency,FX Rate
    // 2026-11-20T17:12:00Z,VWCE,BUY - MARKET,6.28140703,EUR 159.20,EUR 1000,EUR,1.0000
    if (part === 'Investment Services Transaction Statements') {
      if (c0 === 'Date' && (r[1] ?? '').trim() === 'Ticker') { investHeader = true; continue; }
      if (investHeader && /^\d{4}-\d{2}-\d{2}T/.test(c0)) {
        const num = (x: string) => Number((x ?? '').replace(/[A-Z]{3}/g, '').replace(/,/g, '').trim());
        const t = { at: c0, ticker: (r[1] ?? '').trim().toUpperCase(), type: (r[2] ?? '').trim().toUpperCase(), quantity: num(r[3]),
          price: num(r[4]), total: num(r[5]), currency: (r[6] ?? '').trim().toUpperCase() };
        if (t.ticker && /^(BUY|SELL)\b/.test(t.type) && t.quantity > 0 && t.price > 0 && t.currency) invest.push(t);
        if (c0.slice(0, 10) > to) to = c0.slice(0, 10);
      }
    }
    if (part.startsWith('Commodity')) {
      if (c0 === 'on Purchase date') {
        // Multi-currency reports repeat Unit price and Purchase value in euros.
        purchaseValue = r.findIndex(x => x.trim() === 'Purchase value');
        if (purchaseValue < 0) throw new Error('Missing commodity Purchase value column');
        hasMetals = true; continue;
      }
      if (purchaseValue >= 0 && /^\d{4}-\d{2}-\d{2}T/.test(c0)) {
        const value = money(r[purchaseValue]);
        if (value !== null) metals.push({ at: c0, metal: (r[1] ?? '').trim().toUpperCase(), units: Number(r[2]), value, currency: currencyOf(r[purchaseValue]) });
        if (c0.slice(0, 10) > to) to = c0.slice(0, 10);
      }
    }
  }
  const from = to && daysOwned
    ? new Date(Date.parse(`${to}T00:00:00Z`) - (daysOwned - 1) * 86400000).toISOString().slice(0, 10) : '';
  const funds = fundDays.filter(f => fundIsin.has(f.currency)).map(f => ({ ...f, isin: fundIsin.get(f.currency)! }));
  const fundClosing = [...fundClose].filter(([c]) => fundIsin.has(c)).map(([currency, closing]) => ({ currency, isin: fundIsin.get(currency)!, closing }));
  const fundCoverage = [...returnSections].flatMap(c => fundIsin.has(c) ? [fundIsin.get(c)!] : []);
  return { fundCoverage, from, to, accounts: [...accounts.values()], metals, invest, funds, fundClosing, hasMetals };
}
