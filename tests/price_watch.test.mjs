// The banner "a stock to buy at a price" (reminders-auth.js, mpPriceWatchReminders): the price and the
// report's verdict, each case with the database and quality_rating.json faked.
// Run: node tests/price_watch.test.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../js/app/reminders-auth.js'), 'utf8');
const code = src.slice(src.indexOf('function mpReportVerdict'), src.indexOf('window.mpPriceWatchSet'));

const good = { period: '2026-12-31', revenue: 22, operating_income: 1, fcf: 2 };
const ago = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
async function run({ price, asOf = ago(1), report = { period: '2026-09-30', revenue: 16.956, operating_income: -0.567, fcf: 0.242 }, seen = null, held = 0, noTable = false }) {
  const T = {
    price_watch: [{ id: 1, ticker: 'ANT', name: 'Anthropic', buy_below: 100, buy_below_good_report: 125, report_after: '2026-09-30', min_revenue_bln: 21.8, report_seen: seen }],
    market_prices: price ? [{ ticker: 'ANT', price_usd: price, as_of: asOf }] : [],
    portfolio_value_usd: held ? [{ ticker: 'ANT', quantity: held }] : [],
  };
  const sb = { from: t => {
    const res = noTable && t === 'price_watch' ? { data: null, error: { message: 'no table' } } : { data: T[t], error: null };
    const q = { select: () => q, is: () => q, order: () => q, in: () => q, then: (f, g) => Promise.resolve(res).then(f, g) };
    return q;
  } };
  const fetch = async () => { if (!report) throw new Error('offline'); return { json: async () => ({ reports: { ANT: report } }) }; };
  const f = new Function('sb', 'fetch', 'mpEscapeHtml', code + ';return mpPriceWatchReminders')(sb, fetch, x => String(x));
  return (await f()).map(h => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
}
const kind = s => (s.includes('⚠️') ? 'old' : s.includes('📉') ? 'buy' : s.includes('хороший') ? 'good' : s.includes('плохой') ? 'bad' : 'partial');

const cases = [
  ['155, no new report', { price: 155.07 }, ''],
  ['125, no new report', { price: 125 }, ''],
  ['100, no new report', { price: 100 }, 'buy'],
  ['100.01, no new report', { price: 100.01 }, ''],
  ['good report, 155', { price: 155, report: good }, 'good'],
  ['good report, 125', { price: 125, report: good }, 'buy,good'],
  ['good report read, 125', { price: 125, report: good, seen: '2026-12-31' }, 'buy'],
  ['good report read, 125.01', { price: 125.01, report: good, seen: '2026-12-31' }, ''],
  ['revenue short, 120', { price: 120, report: { ...good, revenue: 21.7 } }, 'bad'],
  ['revenue exactly enough', { price: 120, report: { ...good, revenue: 21.8 } }, 'buy,good'],
  ['operating loss, 120', { price: 120, report: { ...good, operating_income: -0.1 } }, 'bad'],
  ['cash flow negative, 95', { price: 95, report: { ...good, fcf: -1 } }, 'buy,bad'],
  ['a figure missing, 120', { price: 120, report: { ...good, fcf: null } }, 'partial'],
  ['a figure missing, another bad', { price: 120, report: { ...good, fcf: null, revenue: 10 } }, 'bad'],
  ['a weekend and a holiday old, 95', { price: 95, asOf: ago(4) }, 'buy'],
  ['a price a week old, 95', { price: 95, asOf: ago(7) }, 'old'],
  ['held already', { price: 90, report: good, held: 1 }, ''],
  ['no price', { report: good }, 'good'],
  ['the file unread, 95', { price: 95, report: null }, 'buy'],
  ['no table yet', { price: 90, noTable: true }, ''],
];
let failed = 0;
for (const [name, c, want] of cases) {
  const out = await run(c), got = out.map(kind).join(',');
  if (got !== want) { failed++; console.error(`FAIL ${name}: wanted "${want}", got "${got}"`); }
  if (process.argv.includes('-v')) console.log(name, '|', out.join(' || '));
}
if (failed) process.exit(1);
console.log(`price_watch: ${cases.length} cases ok`);
