// Supabase Edge Function: import-revolut-statement
//
// Parses a Revolut "Account statement" CSV export (Profile -> Statements ->
// Account statement -> CSV) and inserts the resulting rows into
// `bank_transactions` for the authenticated caller. The browser uploads the
// CSV text as-is (see import-trades-csv for the same pattern); all parsing
// happens here, server-side.
//
// CSV header (confirmed from a real export):
//   Type,Product,Started Date,Completed Date,Description,Amount,Fee,
//   Currency,State,Balance
//
// One file can contain many currencies/products back to back (Current EUR,
// Current GBP, Current AED, Deposit USD, Deposit EUR, ...) -- each block's
// Balance column restarts at its own running total. `currency` comes
// straight from the CSV's own Currency column per row, so blocks don't need
// to be separated explicitly; `account` is a flat 'Revolut' for every row
// (per-currency/product breakdowns are still recoverable later by grouping
// on `currency`, since that's stored per row).
//
// `Product=Deposit` rows (Instant Access Savings) are skipped entirely --
// same reasoning as Flexible Cash Funds: a savings "pot" accrues its own
// daily interest and is conceptually a separate balance, not a same-day
// spend/income event on the main account. Its own transfers in/out of the
// Current account (e.g. "From Instant Access Savings") DO still appear as
// Product=Current rows in this same file and are imported normally (see
// below on internal transfers).
//
// Internal transfers ("To/From Flexible Cash Funds", "To/From Instant
// Access Savings", "Net Interest Paid to ...") are still imported as
// ordinary rows -- NOT skipped -- because the user needs every row present
// to reconcile the account's own running balance; they're just tagged with
// category 'internal_transfer' so they can be excluded from spend reports
// later without needing to be dropped from the ledger now.
//
// State: only 'COMPLETED' rows are imported. 'REVERTED' rows never
// actually settled (a reversed card auth), and 'PENDING' rows aren't final
// yet -- both would double-count or later conflict with the eventual
// completed row for the same purchase.
//
// Every row lands in `bank_transactions` (trades is shaped around
// ticker+quantity+price asset transactions; a Wolt payment has neither --
// see 20250101000008_bank_transactions.sql). Precious-metal pockets
// (currency XAU / XAG / XPT / XPD, e.g. "Exchanged to XAU") are holdings, not
// cash, so each of their rows ALSO goes to `trades` as a buy / sell of that
// metal (ticker = the metal code, account 'Revolut'): quantity = the pocket's
// net change (Amount - Fee, so the holding equals the pocket's Balance), price
// = the paired fiat row of the same exchange (same Started Date) / the gross
// metal amount, fee_tax = the metal fee at that price, in that fiat. Revolut
// exports the metal pocket as a statement of its own, so the fiat row is
// usually not in the same file: it's then looked up among the Revolut rows
// already stored (upload the main account statement first). The
// cash view skips metal pockets (index.html, mpFetchCashRows). The statement
// has priority over Snowball's hand-entered rows of the same purchases: the
// Snowball rows of each metal written here are deleted, and import-trades-csv
// leaves that metal out of later Snowball uploads.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { OPENBANKING_TRADE_SOURCE, REPORT_METAL_SOURCE, removeOpenBankingRows, removeOpenBankingTrades } from '../_shared/openbanking_rows.ts';
import { orderWithinGroups } from '../_shared/day_order.ts';

const METALS = new Set(['XAU', 'XAG', 'XPT', 'XPD']);

interface CsvRow {
  type: string;
  product: string;
  startedDate: string;
  completedDate: string;
  description: string;
  amount: number;
  fee: number;
  currency: string;
  state: string;
  balance: string;
}

// RFC 4180-ish CSV line splitter -- handles quoted fields with embedded
// commas (e.g. "Net Interest Paid to 'Instant Access Savings' for Aug 30,
// 2025" contains a comma inside quotes) and "" as an escaped quote.
function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else { inQuotes = false; }
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ',') { cells.push(cur); cur = ''; }
      else cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

// "2025-10-11 01:16:36" -> "2025-10-11T01:16:36Z". Revolut's CSV export
// gives the time on the clock of the device it was exported on, with no
// timezone marker; labelled UTC here so Postgres stores it as is rather than
// guessing the session timezone. An export from another timezone is moved
// onto the stored rows' clock first (detectShift below).
function toIsoTimestamp(s: string): string | null {
  const m = s.trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/);
  return m ? `${m[1]}T${m[2]}Z` : null;
}

const HOUR = 3600_000;

// "2025-10-11 01:16:36" moved by ms, in the same format.
function shiftLocal(s: string, ms: number): string {
  const iso = toIsoTimestamp(s);
  if (!iso || !ms) return s;
  return new Date(Date.parse(iso) + ms).toISOString().slice(0, 19).replace('T', ' ');
}

interface StoredRow { amount: unknown; currency: string; balance_after: unknown; tx_date: string; booked_at: string | null; external_id?: string; description?: string | null }

// The whole hours this export's clock is off from the rows already stored.
// The export of 22.09.2026 (Cyprus time) and those of 06.10 / 17.10 (an hour
// west) gave every shared row two different Started Dates, so two
// external_ids, and the upload added the whole history a second time
// (migrations/20250101000087_revolut_timezone_duplicates.sql). A row stored
// before: same currency, amount and running balance, Started and Completed
// Date both off by the same whole number of hours (up to 14) -- two
// different transactions don't line up like that. Not one offset for the
// whole file: daylight saving moves it for part of the year, and the metals
// statement of 27.10.2026 met the one of 26.09 an hour off on summer-time
// days (its two gold buys went in twice,
// migrations/20250101000126_revolut_fund_timezone_duplicates_again.sql). So
// per row: one stored at no offset is the row itself; else the offset most
// rows agree on among its own.
// What the row moved the balance by: Amount less Revolut's Fee column
// (metal rows carry 6 decimals -- no rounding to cents; toFixed only drops
// the float noise of the subtraction).
function netAmount(r: CsvRow): number {
  return r.fee ? Number((r.amount - r.fee).toFixed(8)) : r.amount;
}

function detectShifts(rows: CsvRow[], stored: StoredRow[]): Map<CsvRow, number> {
  const byKey = new Map<string, StoredRow[]>();
  for (const s of stored) {
    if (s.balance_after === null) continue;
    const key = `${s.currency}|${Number(s.amount)}|${Number(s.balance_after)}`;
    byKey.set(key, [...(byKey.get(key) ?? []), s]);
  }
  const votes = new Map<number, number>();
  const rowOffsets = new Map<CsvRow, Set<number>>();
  for (const r of rows) {
    if (!r.balance) continue;
    const started = Date.parse(toIsoTimestamp(r.startedDate) ?? '');
    const completedIso = toIsoTimestamp(r.completedDate);
    const completed = completedIso ? Date.parse(completedIso) : null;
    if (Number.isNaN(started)) continue;
    const key = `${r.currency}|${netAmount(r)}|${parseFloat(r.balance.replace(/,/g, ''))}`;
    const offsets = new Set<number>();
    for (const s of byKey.get(key) ?? []) {
      const d = Date.parse(s.tx_date) - started;
      if (d % HOUR !== 0 || Math.abs(d) > 14 * HOUR) continue;
      if (completed !== null && s.booked_at
          && Math.floor(Date.parse(s.booked_at) / 1000) * 1000 - completed !== d) continue;
      offsets.add(d);
    }
    rowOffsets.set(r, offsets);
    for (const d of offsets) votes.set(d, (votes.get(d) ?? 0) + 1);
  }
  const shifts = new Map<CsvRow, number>();
  for (const [r, offsets] of rowOffsets) {
    if (!offsets.size || offsets.has(0)) continue;
    shifts.set(r, [...offsets].sort((a, b) => (votes.get(b)! - votes.get(a)!) || Math.abs(a) - Math.abs(b))[0]);
  }
  return shifts;
}

function parseRows(text: string): CsvRow[] {
  const lines = text.split(/\r\n|\r|\n/).filter(l => l.trim().length > 0);
  if (lines.length < 2) return [];

  const header = parseCsvLine(lines[0]).map(h => h.trim());
  const col = (name: string) => header.indexOf(name);
  const idx = {
    type: col('Type'), product: col('Product'), started: col('Started Date'),
    completed: col('Completed Date'), description: col('Description'),
    amount: col('Amount'), fee: col('Fee'), currency: col('Currency'),
    state: col('State'), balance: col('Balance'),
  };
  if (idx.type < 0 || idx.started < 0 || idx.amount < 0 || idx.currency < 0 || idx.state < 0) {
    return [];
  }

  const rows: CsvRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    const amount = parseFloat((cells[idx.amount] || '').replace(/,/g, ''));
    if (Number.isNaN(amount)) continue;
    rows.push({
      type: (cells[idx.type] || '').trim(),
      product: (cells[idx.product] || '').trim(),
      startedDate: (cells[idx.started] || '').trim(),
      completedDate: (cells[idx.completed] || '').trim(),
      description: (cells[idx.description] || '').trim(),
      amount,
      fee: parseFloat((cells[idx.fee] || '0').replace(/,/g, '')) || 0,
      currency: (cells[idx.currency] || '').trim(),
      state: (cells[idx.state] || '').trim(),
      balance: (cells[idx.balance] || '').trim(),
    });
  }
  return rows;
}

// Best-effort keyword categorization -- not authoritative, just a starting
// bucket for future reporting. Internal transfers are tagged distinctly so
// they can be excluded from "how much did I spend" views without being
// dropped from the ledger (see module docstring).
const CATEGORY_RULES: [RegExp, string][] = [
  [/flexible cash funds|instant access savings|net interest paid/i, 'internal_transfer'],
  [/wolt|bolt food|glovo|careem eat/i, 'food_delivery'],
  [/\bbolt\b|\buber\b|taxi|careem\b|transport for london|\blner\b|luton dart|stansted express|great western railway/i, 'transport'],
  [/mpe properties|rent for/i, 'rent'],
  [/^transfer (to|from)/i, 'transfer'],
  [/exchanged to/i, 'fx_exchange'],
  [/\bibkr\b|to investment account|freedom finance/i, 'brokerage_funding'],
  [/apple pay top-up|^topup$/i, 'top_up'],
  [/salary|payroll/i, 'salary'],
  [/wizzair|ryanair|easyjet|airline|hotel|booking\.com|airbnb|trip\.com|kiwi\.com/i, 'travel'],
  [/cinema|premier cinemas/i, 'entertainment'],
  [/kiosk|bakery|mini market|supermarket|cyta|municipality|sainsbury|co-op\b/i, 'utilities_or_shopping'],
];

function categorize(type: string, description: string): string | null {
  const haystack = `${type} ${description}`;
  for (const [re, cat] of CATEGORY_RULES) {
    if (re.test(haystack)) return cat;
  }
  return null;
}

Deno.serve(async (req) => {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }),
        { status: 401, headers: corsHeaders });
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) {
      return new Response(JSON.stringify({ error: 'Not authenticated' }),
        { status: 401, headers: corsHeaders });
    }

    const csvText = await req.text();
    const csvRows = parseRows(csvText);
    if (!csvRows.length) {
      return new Response(JSON.stringify({ error: 'No parseable rows found (unrecognized CSV header?)' }),
        { status: 400, headers: corsHeaders });
    }

    // Onto the stored rows' clock (detectShifts), before any key is built.
    const completedRows = csvRows.filter(r => r.state === 'COMPLETED' && toIsoTimestamp(r.startedDate));
    let shifts = new Map<CsvRow, number>();
    const stored: StoredRow[] = [];
    if (completedRows.length) {
      const times = completedRows.map(r => Date.parse(toIsoTimestamp(r.startedDate)!));
      const from = new Date(Math.min(...times) - 14 * HOUR).toISOString();
      const to = new Date(Math.max(...times) + 14 * HOUR).toISOString();
      for (let page = 0; ; page++) {
        const { data, error } = await supabase.from('bank_transactions')
          .select('amount, currency, balance_after, tx_date, booked_at, external_id, description')
          .eq('external_source', 'revolut_csv').gte('tx_date', from).lte('tx_date', to)
          .order('id').range(page * 1000, page * 1000 + 999);
        if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
        stored.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      shifts = detectShifts(completedRows, stored);
      for (const [r, shift] of shifts) {
        r.startedDate = shiftLocal(r.startedDate, shift);
        r.completedDate = shiftLocal(r.completedDate, shift);
      }
    }

    const account = 'Revolut';
    let skippedNotCompleted = 0;
    let skippedDeposit = 0;
    let skippedBadDate = 0;

    const rows = [];
    const dupSeen = new Map<string, number>();
    for (const r of csvRows) {
      if (r.state !== 'COMPLETED') { skippedNotCompleted++; continue; }
      // Deposit-product rows (Instant Access Savings) are their own
      // interest-bearing pot, not same-day spend/income on the main
      // account -- see module docstring.
      if (/^deposit$/i.test(r.product)) { skippedDeposit++; continue; }

      const isoDate = toIsoTimestamp(r.startedDate);
      if (!isoDate) { skippedBadDate++; continue; }

      // Two rows can share the same second/description/amount/currency
      // (e.g. two identical transfers) -- an occurrence counter folded
      // into external_id tells them apart instead of colliding on upsert.
      const signature = `${r.startedDate}:${r.description}:${r.amount}:${r.currency}`;
      const occurrence = dupSeen.get(signature) ?? 0;
      dupSeen.set(signature, occurrence + 1);

      rows.push({
        user_id: user.id,
        account,
        tx_date: isoDate,
        // The running Balance follows Completed Date, not Started Date --
        // see migrations/20250101000025_bank_booked_at.sql.
        booked_at: toIsoTimestamp(r.completedDate),
        description: r.description || r.type,
        counterparty: null,
        // Revolut keeps its fee in a column of its own (the Premium plan's
        // EUR 110 of 21.11.2025: Amount 0, Fee 110; the tax held back from
        // interest), and the Balance moves by Amount - Fee: the fee is
        // money gone too. (external_id keeps the bare Amount: the rows
        // already stored keep their key and get the net amount on re-upload.)
        amount: netAmount(r),
        currency: r.currency,
        category: categorize(r.type, r.description),
        balance_after: r.balance ? parseFloat(r.balance.replace(/,/g, '')) : null,
        external_source: 'revolut_csv',
        // Started Date already carries a full timestamp (to the second),
        // so (date, description, amount, currency) is a real, content-
        // derived identity for the transaction -- unlike the old PDF-based
        // parser, which only had a bare date and had to fall back to a
        // full date-range replace. Re-uploading the same or an overlapping
        // export produces the identical key, so the upsert below quietly
        // no-ops on rows already present instead of duplicating them.
        external_id: occurrence === 0 ? signature : `${signature}:dup${occurrence}`,
      });
    }

    // Rows completed in the same second: order them by the running balance
    // (_shared/day_order.ts) and spread them a millisecond apart, so the
    // latest balance is unambiguous.
    const pos = orderWithinGroups(rows, r => `${r.currency} ${r.booked_at}`, r => r.amount, r => r.balance_after, false);
    rows.forEach((r, i) => {
      if (r.booked_at && pos[i]) r.booked_at = new Date(Date.parse(r.booked_at) + pos[i]).toISOString();
    });

    // A merchant Revolut renamed between two exports ("Food Park City" in the export of 06.10.2026, "Food Village" in
    // the one of 20.11 -- the same payment of 03.10, written twice): a row stored at the same second, with the same
    // currency, amount and running balance but another description is the same transaction -- its key is kept, so
    // the upsert renames it rather than adding it again
    const ownIds = new Set(rows.map(r => r.external_id));
    const storedIds = new Set(stored.map(s => s.external_id));
    const claimed = new Set<string>();
    let renamed = 0;
    for (const r of rows) {
      if (r.balance_after === null || storedIds.has(r.external_id)) continue;
      const same = stored.find(s => s.external_id && !claimed.has(s.external_id) && !ownIds.has(s.external_id)
        && s.currency === r.currency && Number(s.amount) === r.amount && s.balance_after !== null && Number(s.balance_after) === r.balance_after
        && Date.parse(s.tx_date) === Date.parse(r.tx_date) && s.description !== r.description);
      if (!same) continue;
      claimed.add(same.external_id!);
      r.external_id = same.external_id!;
      renamed++;
    }

    if (!rows.length) {
      return new Response(JSON.stringify({
        error: 'No importable COMPLETED, non-Deposit rows found',
        skipped_not_completed: skippedNotCompleted,
        skipped_deposit: skippedDeposit,
        skipped_bad_date: skippedBadDate,
      }), { status: 400, headers: corsHeaders });
    }

    const { error: upsertErr, count } = await supabase
      .from('bank_transactions')
      .upsert(rows, { onConflict: 'user_id,external_source,external_id', count: 'exact' });

    if (upsertErr) {
      return new Response(JSON.stringify({ error: upsertErr.message }),
        { status: 500, headers: corsHeaders });
    }
    // the statement's days back from the Open Banking rows (_shared/openbanking_rows.ts)
    const removedOpenBanking = await removeOpenBankingRows(supabase, user.id, 'Revolut',
      rows.reduce((m, r) => ((r.booked_at ?? r.tx_date) > m ? (r.booked_at ?? r.tx_date) : m), ''));

    // Metal pockets -> trades (see module docstring).
    const byStarted = new Map<string, CsvRow[]>();
    for (const r of csvRows) byStarted.set(r.startedDate, [...(byStarted.get(r.startedDate) ?? []), r]);
    const metalTrades = [];
    const metalSeen = new Map<string, number>();
    let metalWithoutPrice = 0;
    for (const r of csvRows) {
      if (r.state !== 'COMPLETED' || !METALS.has(r.currency)) continue;
      if (!r.amount) continue;
      let fiat: { amount: number; currency: string } | undefined = (byStarted.get(r.startedDate) ?? [])
        .find(p => p !== r && p.state === 'COMPLETED' && !METALS.has(p.currency) && Math.sign(p.amount) === -Math.sign(r.amount));
      if (!fiat) {
        // The fiat leg may have come in an export from another timezone (the
        // metal pocket's statement is its own file): the nearest one a whole
        // number of hours away counts too.
        const t = Date.parse(toIsoTimestamp(r.startedDate) ?? '');
        if (!Number.isNaN(t)) {
          const { data: stored } = await supabase.from('bank_transactions').select('amount, currency, tx_date')
            .eq('external_source', 'revolut_csv')
            .gte('tx_date', new Date(t - 14 * HOUR).toISOString()).lte('tx_date', new Date(t + 14 * HOUR).toISOString());
          fiat = (stored ?? [])
            .map((p: { amount: unknown; currency: string; tx_date: string }) =>
              ({ amount: Number(p.amount), currency: p.currency, d: Date.parse(p.tx_date) - t }))
            .filter(p => p.d % HOUR === 0 && !METALS.has(p.currency) && Math.sign(p.amount) === -Math.sign(r.amount))
            .sort((a, b) => Math.abs(a.d) - Math.abs(b.d))[0];
        }
      }
      if (!fiat) { metalWithoutPrice++; continue; }
      const price = Math.abs(fiat.amount) / Math.abs(r.amount);
      const net = r.amount - r.fee;
      const signature = `${r.startedDate}:${r.currency}:${r.amount}:${r.fee}`;
      const occurrence = metalSeen.get(signature) ?? 0;
      metalSeen.set(signature, occurrence + 1);
      metalTrades.push({
        user_id: user.id,
        ticker: r.currency,
        side: net >= 0 ? 'buy' : 'sell',
        quantity: Math.round(Math.abs(net) * 1e8) / 1e8,
        price: Math.round(price * 10000) / 10000,
        fee_tax: Math.round(r.fee * price * 100) / 100,
        trade_date: r.startedDate.slice(0, 10),
        currency: fiat.currency,
        account,
        note: `${r.description} (${fiat.amount} ${fiat.currency})`,
        external_source: 'revolut_metal_csv',
        external_id: occurrence === 0 ? signature : `${signature}:dup${occurrence}`,
      });
    }
    let removedSnowball = 0;
    if (metalTrades.length) {
      const { error } = await supabase.from('trades')
        .upsert(metalTrades, { onConflict: 'user_id,external_source,external_id' });
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: corsHeaders });
      const { error: delErr, count } = await supabase.from('trades').delete({ count: 'exact' })
        .eq('user_id', user.id).eq('external_source', 'snowball_csv')
        .in('ticker', [...new Set(metalTrades.map(t => t.ticker))]);
      if (delErr) return new Response(JSON.stringify({ error: delErr.message }), { status: 500, headers: corsHeaders });
      removedSnowball = count ?? 0;
    }
    // a metal pocket's statement takes its days back from sync-openbanking's estimated buys
    let removedMetalEstimates = 0;
    if (csvRows.some(r => METALS.has(r.currency))) {
      const end = rows.reduce((m, r) => ((r.booked_at ?? r.tx_date) > m ? (r.booked_at ?? r.tx_date) : m), '');
      removedMetalEstimates = await removeOpenBankingTrades(supabase, user.id, OPENBANKING_TRADE_SOURCE.metal, end)
        // ...and the report's purchases (_shared/openbanking_rows.ts REPORT_METAL_SOURCE)
        + await removeOpenBankingTrades(supabase, user.id, REPORT_METAL_SOURCE, end);
    }

    return new Response(JSON.stringify({
      imported: count ?? rows.length,
      imported_metal_trades: metalTrades.length,
      removed_open_banking_rows: removedOpenBanking,
      renamed_merchants: renamed,
      removed_metal_estimates: removedMetalEstimates,
      metal_rows_without_price: metalWithoutPrice,
      removed_snowball_duplicates: removedSnowball,
      time_shift_hours: [...new Set(shifts.values())].map(d => d / HOUR),
      total_rows: csvRows.length,
      skipped_not_completed: skippedNotCompleted,
      skipped_deposit: skippedDeposit,
      skipped_bad_date: skippedBadDate,
    }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }),
      { status: 500, headers: corsHeaders });
  }
});
