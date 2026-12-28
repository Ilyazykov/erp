// Supabase Edge Function: update-key-rate-odds
//
// The CBR key rate's history and, from it, the odds that it goes up or down
// from each level of it (migration ...174) -- the floaters' share of the
// bonds (the Bonds & deposits tab, asked 05.11.2026): the odds it goes up are
// the floaters' share, the odds it goes down -- the fixed coupons'.
//
// 1. The key rate per day since 17.09.2013 (cbr.ru, its rate on a day
//    carried over to the days till the next change), every day of it kept in
//    key_rates -- the job runs daily for it; the odds (2-5) on {"odds": true},
//    the monthly job, or while key_rate_odds is empty. Georgia's rate
//    (cb_rates_monthly, from the NBG) daily too.
// 2. Per 1 pp bucket of the rate (4-5%, 5-6%, ...): of its days, the share
//    whose rate a year later is higher / lower / the same; the same two and
//    three years later. A day counts in a horizon only if that later day has
//    come.
// 3. The three horizons in one: weighted 1 : 1/(1+r) : 1/(1+r)^2 (r -- the key
//    rate now), a later year discounted as a coupon is; a bucket without
//    some horizon (the rates of the last years) -- the weights of those it has.
// 4. Up strictly falls with the rate, down strictly rises: a weighted
//    isotonic fit (pool adjacent violators, by days), each pooled block a
//    point at its days' mean rate, linear between the points. The same stays
//    as it was.
// 5. Without the same: floaters = up / (up + down), fixed = the rest.
// 6. The trend over it (asked 05.11.2026), from the world's central banks --
//    Russia's own history has too few episodes of it: the BIS policy rates
//    (stats.bis.org, WS_CBPOL, monthly), every country, Russia too, since
//    1990, a rate of 40% and over (and a decade with 60%) left out. Per
//    country-month: the rate's change over the last 12 months as a share of
//    its range over the last 10 years (max - min; 1 pp is a lot in
//    Switzerland, little in Turkey -- asked 05.11.2026), in buckets (cut by
//    more than 30% of the range, 10-30%, 2-10%, about none, raised 2-10%,
//    10-30%, more than 30%), and where
//    it stands against its last 10 years (more than half a standard
//    deviation below the mean, about it, above) -- a pause high up and one
//    low down tell the opposite. Per bucket x position, 12, 24, 36 months
//    later (weighted as in 3, not counting the same): how often it went up,
//    against how often it did at that position whatever the change -- the
//    odds ratio k; the tab multiplies the level's odds (5) by it. Clamped to
//    0.2-5; a cell under 20 (weighted) observations -- 1.
//
// 7. The bond ladder's tables -- see horizonOdds.
//
// Called by pg_cron daily and once a month with the odds (deployed with
// --no-verify-jwt; it only ever writes public data, with the service role).

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { fromCron, notFromCron } from '../_shared/cron_auth.ts';

const START = '2013-09-17';   // the key rate's first day
const HORIZONS = [1, 2, 3];   // years
const DAY = 86400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

// cbr.ru/hd_base/KeyRate: a table of the days the rate was set, newest first
async function keyRates(): Promise<[string, number][]> {
  const ru = (d: string) => d.split('-').reverse().join('.');
  const url = `https://www.cbr.ru/hd_base/KeyRate/?UniDbQuery.Posted=True&UniDbQuery.From=${ru(START)}&UniDbQuery.To=${ru(iso(Date.now()))}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (erp-portfolio)' }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`cbr.ru: HTTP ${res.status}`);
  const html = await res.text();
  const rows = [...html.matchAll(/<td>(\d\d)\.(\d\d)\.(\d{4})<\/td>\s*<td>([\d,]+)<\/td>/g)]
    .map(m => [`${m[3]}-${m[2]}-${m[1]}`, Number(m[4].replace(',', '.'))] as [string, number]);
  return rows.sort((a, b) => a[0].localeCompare(b[0]));
}

// pool adjacent violators: the fit that never goes up (down = false: never down)
function isotonic(points: { x: number; y: number; w: number }[], falling: boolean) {
  const blocks: { y: number; w: number; xw: number }[] = [];
  for (const p of points) {
    blocks.push({ y: p.y, w: p.w, xw: p.x * p.w });
    // strictly: an equal neighbour pools too
    while (blocks.length > 1 && (falling ? blocks.at(-2)!.y <= blocks.at(-1)!.y : blocks.at(-2)!.y >= blocks.at(-1)!.y)) {
      const b = blocks.pop()!, a = blocks.pop()!;
      blocks.push({ y: (a.y * a.w + b.y * b.w) / (a.w + b.w), w: a.w + b.w, xw: a.xw + b.xw });
    }
  }
  const knots = blocks.map(b => ({ x: b.xw / b.w, y: b.y }));
  return (x: number) => {
    if (x <= knots[0].x) return knots[0].y;
    if (x >= knots.at(-1)!.x) return knots.at(-1)!.y;
    const i = knots.findIndex(k => k.x >= x);
    const a = knots[i - 1], b = knots[i];
    return a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
  };
}

const TREND = [[-99, -0.3], [-0.3, -0.1], [-0.1, -0.02], [-0.02, 0.02], [0.02, 0.1], [0.1, 0.3], [0.3, 99]];
// the change over 12 months, a share of the range over the last 10 years
function relChange(v: number[], i: number) {
  const w = v.slice(i - 120, i + 1), range = Math.max(...w) - Math.min(...w);
  return range > 0 ? (v[i] - v[i - 12]) / range : 0;
}
const trendBucket = (x: number) => Math.max(0, TREND.findIndex(([a, b]) => x > a && x <= b));
// against the last 120 months: 0 -- more than half a standard deviation
// below their mean, 2 -- above, 1 -- about it
function position(v: number[], i: number) {
  const w = v.slice(i - 120, i), m = w.reduce((s, x) => s + x, 0) / 120;
  const sd = Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / 120) || 1, rel = (v[i] - m) / sd;
  return rel < -0.5 ? 0 : rel > 0.5 ? 2 : 1;
}

// the BIS policy rates, monthly, per country: month -> rate
async function bisRates() {
  const url = 'https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CBPOL/1.0/M.?format=csv&detail=dataonly&c%5BTIME_PERIOD%5D=ge:1980-01';
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`BIS: HTTP ${res.status}`);
  const lines = (await res.text()).trim().split('\n');
  const head = lines[0].split(','), ci = head.indexOf('REF_AREA'), ti = head.indexOf('TIME_PERIOD'), vi = head.indexOf('OBS_VALUE');
  const byCountry = new Map<string, Map<string, number>>();
  for (const line of lines.slice(1)) {
    const f = line.split(','), v = Number(f[vi]);
    if (f[vi] === '' || !Number.isFinite(v)) continue;
    if (!byCountry.has(f[ci])) byCountry.set(f[ci], new Map());
    byCountry.get(f[ci])!.set(f[ti], v);
  }
  if (byCountry.size < 30) throw new Error(`BIS: ${byCountry.size} countries`);
  return byCountry;
}

// Georgia's rate: the BIS hasn't it -- the National Bank of Georgia's own list of its decisions (its site's
// API, 99 a page, every one since 23.01.2008: the day and the rate), as month -> the rate at its end
async function nbgRates() {
  const decisions: { day: string; rate: number }[] = [];
  for (let skip = 0; skip < 2000; skip += 99) {
    const res = await fetch(`https://nbg.gov.ge/gw/api/ct/MonetaryPolicy/Rates?take=99&skip=${skip}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`NBG: HTTP ${res.status}`);
    const page = await res.json();
    for (const d of page.data ?? []) {
      const rate = Number(d.rate);
      if (Number.isFinite(rate) && /^\d{4}-\d{2}-\d{2}/.test(d.date)) decisions.push({ day: d.date.slice(0, 10), rate });
    }
    if (skip + 99 >= (page.meta?.total ?? 0)) break;
  }
  if (decisions.length < 100) throw new Error(`NBG: ${decisions.length} decisions`);
  decisions.sort((a, b) => a.day.localeCompare(b.day));
  const out = new Map<string, number>();
  const now = new Date().toISOString().slice(0, 7);
  let i = 0, rate: number | null = null;
  for (let m = decisions[0].day.slice(0, 7); m <= now; m = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)).toISOString().slice(0, 7)) {
    while (i < decisions.length && decisions[i].day.slice(0, 7) <= m) rate = decisions[i++].rate;
    if (rate != null) out.set(m, rate);
  }
  return out;
}

function worldTrendOdds(byCountry: Map<string, Map<string, number>>, weight: (h: number) => number) {
  // [bucket][position]: [up (weighted), all (weighted)]; per position the same
  const cell = TREND.map(() => [0, 1, 2].map(() => [0, 0]));
  const pos = [0, 1, 2].map(() => [0, 0]);
  for (const [country, s] of byCountry) {
    const ms = [...s.keys()].sort(), v = ms.map(m => s.get(m)!);
    for (let i = 120; i < ms.length; i++) {
      if (ms[i] < '1990-01' || v[i] > 40 || Math.max(...v.slice(i - 120, i + 1)) > 60) continue;
      const t = trendBucket(relChange(v, i)), p = position(v, i);
      for (const h of HORIZONS) {
        const j = i + 12 * h;
        if (j >= ms.length || v[j] === v[i]) continue;
        const w = weight(h), up = v[j] > v[i] ? 1 : 0;
        cell[t][p][0] += w * up; cell[t][p][1] += w; pos[p][0] += w * up; pos[p][1] += w;
      }
    }
  }
  const odds = (q: number) => q / (1 - q);
  return TREND.flatMap(([from, to], t) => [0, 1, 2].map(p => {
    const [u, n] = cell[t][p], exp = pos[p][0] / pos[p][1];
    const obs = (u + 0.5) / (n + 1);
    const ratio = n < 20 ? 1 : Math.min(5, Math.max(0.2, odds(obs) / odds(exp)));
    return { trend_from: from, trend_to: to, position: p, n: Math.round(n), obs_up: Math.round(obs * 10000) / 10000,
      exp_up: Math.round(exp * 10000) / 10000, odds_ratio: Math.round(ratio * 1000) / 1000 };
  }));
}

// 7. The bond ladder's weights (asked 05.11.2026): per horizon 1-15 years x
//    key rate 4-21% (1 pp buckets) -- how often the rate was lower in that
//    many years (down) and higher (up). Russia's rate by the BIS's monthly
//    series, month-ends since 1992 (the CBR's refinancing rate before
//    13.09.2013, the key rate after; a month at 22% and over not counted) --
//    the key rate alone, since 2013, has no 15 years yet.
//    Per horizon: down rises with the rate, up falls -- a weighted isotonic
//    fit (pool adjacent violators by months, each block a point at its mean
//    rate, linear between, flat past the ends; a bucket of no months takes
//    the line there). Along the horizon (06.11.2026): no rule -- the further,
//    the less today's rate tells, so a year is smoothed with its neighbours
//    (1 : 2 : 1, by months) and drawn toward the long run, h / 15 of it: the
//    share of all the months (at under 22%) below / above the bucket's
//    middle -- a rate at 21% stays likelier lower even 15 years on, one at
//    4% not lower. Then a hair of a slope along the rate (up to 1 pp) keeps
//    neighbours apart.
//    The same for China (06.11.2026: the yuan bonds' ladder), the PBoC's
//    rate by the BIS (its 1-year benchmark lending rate, the 1-year LPR since
//    2019; since 1996, 3-12%): buckets of 0.5 pp -- it moves by 0.1-0.25.
const LADDER_YEARS = Array.from({ length: 15 }, (_, i) => i + 1);
const LADDERS = [
  { country: 'RU', from: 4, to: 21, step: 1, cap: 22 },
  { country: 'CN', from: 3, to: 12, step: 0.5, cap: 99 },
];

function horizonOdds(series: Map<string, number>, { from, to, step, cap }: { from: number; to: number; step: number; cap: number }) {
  const LADDER_RATES = Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
  const bucket = (x: number) => Math.floor(x / step + 1e-9) * step;
  const ms = [...series.keys()].sort(), v = ms.map(m => series.get(m)!);
  const pool = v.filter(x => x < cap);
  const mid = (k: number) => k + step / 2;
  const longRun = (k: number) => ({ below: pool.filter(x => x < mid(k)).length / pool.length, above: pool.filter(x => x > mid(k)).length / pool.length });
  const fitted = LADDER_YEARS.map(h => {
    const cells = LADDER_RATES.map(k => {
      let down = 0, up = 0, n = 0, xs = 0;
      for (let i = 0; i + 12 * h < v.length; i++) {
        if (Math.abs(bucket(v[i]) - k) > 1e-9 || v[i] >= cap) continue;
        const later = v[i + 12 * h];
        n++; xs += v[i]; if (later < v[i]) down++; if (later > v[i]) up++;
      }
      return { k, n, x: xs / (n || 1), down: down / (n || 1), up: up / (n || 1) };
    }).filter(c => c.n);
    const fd = isotonic(cells.map(c => ({ x: c.x, y: c.down, w: c.n })), false);
    const fu = isotonic(cells.map(c => ({ x: c.x, y: c.up, w: c.n })), true);
    return LADDER_RATES.map(k => ({ n: cells.find(c => c.k === k)?.n ?? 0, d: fd(mid(k)), u: fu(mid(k)) }));
  });
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return LADDER_YEARS.flatMap((h, i) => LADDER_RATES.map((k, j) => {
    let sd = 0, su = 0, sw = 0;
    for (const [di, w0] of [[-1, 1], [0, 2], [1, 1]]) {
      const r = fitted[i + di]?.[j];
      if (!r) continue;
      const w = w0 * (r.n + 1);
      sd += w * r.d; su += w * r.u; sw += w;
    }
    const a = h / 15, lr = longRun(k), g = 0.01 * j / (LADDER_RATES.length - 1);
    return { horizon: h, rate: k, months: fitted[i][j].n,
      down: Math.round(clamp((1 - a) * sd / sw + a * lr.below + g) * 10000) / 10000,
      up: Math.round(clamp((1 - a) * su / sw + a * lr.above - g) * 10000) / 10000 };
  }));
}

Deno.serve(async (req) => {
  // Only the daily and monthly jobs, with the cron secret.
  if (!(await fromCron(req))) return notFromCron();
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  try {
    const wantOdds = (await req.json().catch(() => ({})))?.odds === true;
    const set = await keyRates();
    if (set.length < 50 || set[0][0] !== START) throw new Error(`cbr.ru: ${set.length} rows from ${set[0]?.[0]}`);
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    // 1. per day, every day kept
    const today = iso(Date.now());
    const days: { day: string; rate: number }[] = [];
    let k = 0;
    for (let t = Date.parse(START); iso(t) <= today; t += DAY) {
      while (k + 1 < set.length && set[k + 1][0] <= iso(t)) k++;
      days.push({ day: iso(t), rate: set[k][1] });
    }
    for (let i = 0; i < days.length; i += 1000) {
      const { error } = await db.from('key_rates').upsert(days.slice(i, i + 1000));
      if (error) throw new Error(error.message);
    }
    // Georgia's too, daily (28.12.2026: monthly, the rise of 16.12 waited for 01.01); a failure there leaves the rest be
    let nbg: number | string | null = null;
    try {
      const ge = [...await nbgRates()].map(([m, rate]) => ({ country: 'GE', month: `${m}-01`, rate }));
      const { error } = await db.from('cb_rates_monthly').upsert(ge);
      if (error) throw new Error(error.message);
      nbg = ge.at(-1)!.rate;
    } catch (err) { nbg = String(err); console.warn(`NBG: ${(err as Error).message}`); }
    const daily = days.map(d => d.rate);
    const now = daily.at(-1)!;
    const { count } = await db.from('key_rate_odds').select('rate_from', { count: 'exact', head: true });
    if (!wantOdds && count) return json({ key_rate: now, days: days.length, nbg });
    // 2. per bucket and horizon: [up, down, same, days]
    const buckets = new Map<number, { counts: Map<number, number[]>; rateSum: number; days: number }>();
    daily.forEach((r, i) => {
      const from = Math.floor(r);
      const b = buckets.get(from) ?? { counts: new Map(), rateSum: 0, days: 0 };
      b.rateSum += r; b.days++;
      for (const h of HORIZONS) {
        const later = daily[i + Math.round(h * 365.25)];
        if (later === undefined) continue;
        const c = b.counts.get(h) ?? [0, 0, 0, 0];
        c[later > r ? 0 : later < r ? 1 : 2]++; c[3]++;
        b.counts.set(h, c);
      }
      buckets.set(from, b);
    });
    // 3. the horizons in one
    const weight = (h: number) => 1 / (1 + now / 100) ** (h - 1);
    const rows = [...buckets.entries()].sort((a, b) => a[0] - b[0]).flatMap(([from, b]) => {
      const hs = HORIZONS.filter(h => b.counts.get(h)?.[3]);
      if (!hs.length) return [];
      const wsum = hs.reduce((s, h) => s + weight(h), 0);
      const mix = (j: number) => hs.reduce((s, h) => s + weight(h) * b.counts.get(h)![j] / b.counts.get(h)![3], 0) / wsum;
      const days = Math.max(...hs.map(h => b.counts.get(h)![3]));
      return [{ rate_from: from, rate_to: from + 1, rate: b.rateSum / b.days, days, up_raw: mix(0), down_raw: mix(1), same_raw: mix(2) }];
    });
    // 4. strictly monotone
    const upFit = isotonic(rows.map(r => ({ x: r.rate, y: r.up_raw, w: r.days })), true);
    const downFit = isotonic(rows.map(r => ({ x: r.rate, y: r.down_raw, w: r.days })), false);
    const computed_at = new Date().toISOString();
    const out = rows.map(r => {
      const up = upFit(r.rate), down = downFit(r.rate);
      // 5. without the same
      const floaters = up + down > 0 ? up / (up + down) : 0.5;
      const round = (v: number) => Math.round(v * 10000) / 10000;
      return { ...r, rate: round(r.rate), up_raw: round(r.up_raw), down_raw: round(r.down_raw), same_raw: round(r.same_raw),
        up: round(up), down: round(down), floaters_pct: Math.round(floaters * 1000) / 10, computed_at };
    });
    // the table anew: a bucket the history no longer gives goes
    const { error: delErr } = await db.from('key_rate_odds').delete().gte('rate_from', 0);
    if (delErr) throw new Error(delErr.message);
    const { error } = await db.from('key_rate_odds').insert(out);
    if (error) throw new Error(error.message);
    // 6. the trend, the world's
    const bis = await bisRates();
    const world = worldTrendOdds(bis, weight);
    const trendRows = world.map(r => ({ ...r, computed_at }));
    const { error: delTrend } = await db.from('key_rate_trend_odds').delete().gte('trend_from', -1000);
    if (delTrend) throw new Error(delTrend.message);
    const { error: trendErr } = await db.from('key_rate_trend_odds').insert(trendRows);
    if (trendErr) throw new Error(trendErr.message);
    // 7. the ladders' tables, and the rates by month (the tab's rate now for China; every country's for the currency charts)
    const ladder = LADDERS.flatMap(L => {
      const series = bis.get(L.country);
      if (!series || series.size < 300) throw new Error(`BIS: ${L.country} ${series?.size} months`);
      return horizonOdds(series, L).map(r => ({ ...r, country: L.country, computed_at }));
    });
    // every country's (22.11.2026): a currency's rate chart shows its central bank's rate under it
    const monthly = [...bis].flatMap(([country, series]) => [...series].map(([m, rate]) => ({ country, month: `${m}-01`, rate })));
    for (let i = 0; i < monthly.length; i += 1000) {
      const { error: mErr } = await db.from('cb_rates_monthly').upsert(monthly.slice(i, i + 1000));
      if (mErr) throw new Error(mErr.message);
    }
    const { error: delLadder } = await db.from('key_rate_horizon_odds').delete().gte('horizon', 0);
    if (delLadder) throw new Error(delLadder.message);
    const { error: ladderErr } = await db.from('key_rate_horizon_odds').insert(ladder);
    if (ladderErr) throw new Error(ladderErr.message);
    return json({ key_rate: now, nbg, buckets: out.length, odds: out.map(r => `${r.rate_from}-${r.rate_to}%: ${r.floaters_pct}%`),
      trend: trendRows.map(t => `${t.trend_from}..${t.trend_to} of range, position ${t.position}: x${t.odds_ratio}`) });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
