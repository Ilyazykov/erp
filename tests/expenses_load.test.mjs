// Checks the Expenses tab's loads (mpExpLoad, mpExpLoadRefs, mpExpLoadFresh):
// the lookups shared by the history's spans are read once, read anew after a
// failure, and an edit by hand made while a span is coming isn't undone by it.
// Run: node tests/expenses_load.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

let failed = 0;
const check = async (name, f) => {
  try { await f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); }
};
const pick = (file, names) => {
  const src = readFileSync(new URL(`../js/app/${file}`, import.meta.url), 'utf8');
  return names.map(n => {
    const m = src.match(new RegExp(`^(?:async )?function ${n}\\((?:.*}\\n|[^]*?\\n}\\n)|^const ${n} = .*\\n`, 'm'));
    if (!m) throw new Error(`${n} not in ${file}`);
    return m[0];
  }).join('\n');
};

const exp = (id, day) => ({ id, day, paid_day: day, paid_at: null, account: 'TBC', description: 'x' + id, amount: 10, currency: 'USD', usd: 10,
  category: 'Food', counted: true, extrapolated: false, note: null, external_source: 'tbc', external_id: 'e' + id, receipt_split: false });
const DATA = {
  expenses: [exp(1, '2026-12-01'), exp(2, '2025-05-05')],
  fx_history: [{ day: '2020-01-01', usd_per_unit: 1.1 }],
  places: [{ id: 7, name: 'Spar', url: 'u' }, { id: 8, name: 'Sol', url: 'v' }],
  bank_transactions: [1, 2].map(i => ({ external_source: 'tbc', external_id: 'e' + i, expense_note: 'note ' + i, place_id: 7, authorized_at: '2026-12-01T10:30:00+00:00', account: 'TBC' })),
  receipts_active: [{ id: 5, tx_source: 'tbc', tx_external_id: 'e2' }],
  receipt_lines: [{ receipt_id: 5, line_no: 1 }],
};
function setup() {
  const asked = {}, broken = new Set();
  const sb = { from: table => {
    const preds = []; let rng = [0, 999];
    const q = { select: () => q, order: () => q, not: () => q, or: () => q, eq: () => q, is: () => q,
      gte: (c, v) => { preds.push(r => r[c] >= v); return q; }, lte: (c, v) => { preds.push(r => r[c] <= v); return q; },
      in: (c, ids) => { preds.push(r => ids.includes(r[c])); return q; },
      range: (a, b) => { rng = [a, b]; return q; },
      then: (ok, bad) => new Promise(res => setTimeout(() => {
        asked[table] = (asked[table] || 0) + 1;
        res(broken.has(table) ? { data: null, error: { message: 'timeout' } }
          : { data: (DATA[table] || []).filter(r => preds.every(p => p(r))).slice(rng[0], rng[1] + 1).map(r => ({ ...r })), error: null });
      }, 1)).then(ok, bad) };
    return q;
  } };
  const ctx = vm.createContext({ sb, setTimeout, mpPlaceLabel: p => p.name, mpRidesByRow: () => new Map(), mpExpIncomeDays: () => [], MP_RECEIPT_LINE_COLS: '', MP_RECEIPT_LINE_COLS_BASE: '' });
  vm.runInContext('let mpExpCache = null; const mpExpReloaded = [];\n' + pick('expenses-data.js', ['mpExpPages', 'mpExpTripsNow', 'mpExpLoadRefs', 'mpExpEdited', 'mpExpLoad'])
    + pick('expenses-edit.js', ['mpExpLoadFresh', 'mpMergeExpCache']) + '\nconst setCache = c => { mpExpCache = c; }; const getCache = () => mpExpCache;'
    + '\nObject.assign(globalThis, { mpExpLoad, mpExpLoadFresh, mpMergeExpCache, mpExpEdited, setCache, getCache });', ctx);
  return { ctx, asked, broken };
}
const MONTH = { from: '2026-12-01', to: '2026-12-31' }, OLD = { from: '1900-01-01', to: '2026-11-30' };
const LOOKUPS = ['fx_history', 'life_periods', 'bank_transactions', 'places', 'receipts_active', 'receipt_lines', 'expense_chains', 'income_expectations', 'trips', 'trip_cities', 'trip_expense_moves', 'travel_leg_payments', 'airports', 'travel_legs', 'ride_legs', 'hotel_stay_payments'];

await check('a return ticket has two routes, one charge and leaves local SNCF fares alone', async () => {
  const { ctx } = setup();
  const saved = DATA.expenses;
  try {
    ctx.mpTripLegPoints = l => ({ from: { name: l.from_place }, to: { name: l.to_place } });
    DATA.expenses = saved.map(r => ({ ...r, description: 'SNCF', category: 'Travel public transport' }));
    DATA.travel_leg_payments = [2, 1].map(id => ({ tx_source: 'tbc', tx_external_id: 'e1',
      leg: { id, day: '2026-12-01', mode: 'train', from_place: id === 1 ? 'Paris' : 'Luxembourg',
        to_place: id === 1 ? 'Luxembourg' : 'Paris' } }));
    const { spent } = await ctx.mpExpLoad();
    assert.equal(spent.length, 2);
    const ticket = spent.find(r => r.id === 1);
    assert.equal(ticket.cat, 'Intercity trains');
    assert.equal(ticket.amt, 10);
    assert.equal(ticket.trains.map(l => l.from_place).join(','), 'Paris,Luxembourg');
    assert.equal(spent.find(r => r.id === 2).cat, 'Travel public transport');
    ctx.mpEscapeHtml = String;
    vm.runInContext(pick('expenses-data.js', ['mpPlaceHtml']), ctx);
    assert.match(ctx.mpPlaceHtml(null, null, ticket), /Paris → Luxembourg.*Luxembourg → Paris/s);
  } finally { DATA.expenses = saved; delete DATA.travel_leg_payments; }
});

await check('only fully reimbursed receipts get a zero-cost visit category', async () => {
  const { ctx } = setup();
  const saved = { ...DATA };
  try {
    DATA.expenses = DATA.expenses.map(r => ({ ...r, category: 'Bought for others', counted: false }));
    DATA.bank_transactions = DATA.bank_transactions.map(r => ({ ...r, expense_category: 'Groceries' }));
    DATA.receipts_active = [1, 2].map(id => ({ id, tx_source: 'tbc', tx_external_id: 'e' + id, bill_total: 10 }));
    DATA.receipt_lines = [1, 2].map(id => ({ receipt_id: id, line_no: 1, my_qty: id - 1, line_total: id - 1 }));
    const cache = await ctx.mpExpLoad();
    assert.equal(cache.skipped.find(r => r.id === 1).repaidCat, 'Groceries');
    assert.equal(cache.skipped.find(r => r.id === 2).repaidCat, undefined);
    assert.equal(cache.spent.length, 0);
  } finally { Object.assign(DATA, saved); }
});
await check('a later span reads no lookups again, and its rows have them', async () => {
  const { ctx, asked } = setup();
  ctx.setCache(await ctx.mpExpLoad(MONTH));
  const before = LOOKUPS.map(t => asked[t]);
  assert.ok(before.every(n => n > 0));
  ctx.mpMergeExpCache(await ctx.mpExpLoadFresh(OLD));
  assert.deepEqual(LOOKUPS.map(t => asked[t]), before);
  const r = ctx.getCache().spent.find(x => x.id === 2);
  assert.equal(r.note, 'note 2'); assert.equal(r.place.name, 'Spar'); assert.equal(r.at, '10:30');
  assert.equal(ctx.getCache().receiptOf.get('tbc|e2').lines.length, 1);
});
await check('edits made while a span is coming stay', async () => {
  const { ctx } = setup();
  ctx.setCache(await ctx.mpExpLoad(MONTH));
  const coming = ctx.mpExpLoadFresh({ from: '1900-01-01', to: '9999-12-31' });
  ctx.mpExpEdited('noteOf', 'tbc|e1', null);
  ctx.mpExpEdited('placeOf', 'tbc|e1', { place_id: 8, delivery_place_id: null });
  ctx.mpExpEdited('timeOf', 'tbc|e1', null);
  ctx.mpMergeExpCache(await coming);
  const r = ctx.getCache().spent.find(x => x.id === 1);
  assert.equal(r.note, null); assert.equal(r.place.name, 'Sol'); assert.equal(r.at, '');
});
await check('lookups that failed are asked for again with the next span', async () => {
  const { ctx, broken } = setup();
  broken.add('receipts_active');
  ctx.setCache(await ctx.mpExpLoad(MONTH));
  assert.equal(ctx.getCache().receiptOf.size, 0);
  broken.clear();
  ctx.mpMergeExpCache(await ctx.mpExpLoadFresh(OLD));
  assert.equal(ctx.getCache().receiptOf.size, 1);
  assert.equal(ctx.getCache().refs.failed, false);
});
await check('a span begun before an upload is dropped, not merged with the old lookups', async () => {
  const { ctx } = setup();
  const statementKeys = () => {
    DATA.bank_transactions = DATA.bank_transactions.map(b => ({ ...b, external_id: 'n' + b.external_id }));
    DATA.receipts_active = [{ id: 5, tx_source: 'tbc', tx_external_id: 'ne2' }];
    DATA.expenses = DATA.expenses.map(e => ({ ...e, external_id: 'n' + e.external_id }));
  };
  const saved = { ...DATA };
  try {
    ctx.setCache(await ctx.mpExpLoad(MONTH));
    const coming = ctx.mpExpLoadFresh(OLD);
    // the statement comes: the rows the receipts made get the statement's keys, the tab re-loads
    statementKeys();
    ctx.setCache(null);
    ctx.setCache(await ctx.mpExpLoad(MONTH));
    // the old tab's span is dropped, the new tab reads its own
    assert.equal(await coming, null);
    ctx.mpMergeExpCache(await ctx.mpExpLoadFresh(OLD));
    const r = ctx.getCache().spent.find(x => x.id === 2);
    assert.equal(r.xid, 'ne2'); assert.equal(r.place.name, 'Spar'); assert.equal(r.note, 'note 2');
    assert.equal(ctx.getCache().receiptOf.get('tbc|ne2').lines.length, 1);
  } finally { Object.assign(DATA, saved); }
});
await check('the chart over time starts at the first statement month, not at an old ticket known by its receipt', async () => {
  const row = (kind, month) => ({ kind, month });
  const totals = [row('expense', '2015-07-01'), row('expense', '2016-03-01'), row('expense', '2017-05-01'), row('income', '2017-04-01'), row('expense', '2017-06-01')];
  let excluded;
  const q = { select: () => q, order: () => q, neq: (c, v) => { excluded = [c, v]; return q; }, limit: async () => ({ data: [{ day: '2017-05-22' }], error: null }) };
  const ctx = vm.createContext({ sb: { from: () => q }, mpFetchAll: async () => totals });
  vm.runInContext(pick('expenses-edit.js', ['mpExpLoadTotals']) + '\nglobalThis.load = mpExpLoadTotals;', ctx);
  const got = (await ctx.load()).map(r => r.kind + ' ' + r.month);
  assert.deepEqual([...got], ['expense 2017-05-01', 'income 2017-04-01', 'expense 2017-06-01']);
  assert.deepEqual([...excluded], ['account', '<unknown>']);
});
await check('funding and usage modes never count prepaid credits twice', () => {
  const ctx = vm.createContext({});
  vm.runInContext(pick('expenses-render.js', ['mpPrepaidSpending']), ctx);
  const purchase = { src: 'bank', xid: 'a', cat: 'Phone & internet', amt: 150, usd: 1.5 };
  const topup = { src: 'bank', xid: 'b', cat: 'Own accounts', amt: 500, usd: 5 };
  const cache = {
    spent: [purchase, { src: 'mobile_balance', amt: 100 }, { src: 'transit_card', amt: 75 }],
    skipped: [topup],
    refs: { prepaid: [
      { external_source: 'bank', external_id: 'a', amount: '130', usd: '1.3', full_topup: false, destination: 'SIM' },
      { external_source: 'bank', external_id: 'b', amount: '500', usd: '5', full_topup: true, destination: 'Metro', category: 'Public transport' },
    ] }
  };
  const off = ctx.mpPrepaidSpending(cache, false);
  assert.deepEqual(Array.from(off.spent, r => r.amt), [280, 500]);
  assert.equal(off.spent[0].usd, 2.8);
  assert.equal(off.spent[1].cat, 'Public transport');
  assert.equal(off.skipped.length, 0);
  const on = ctx.mpPrepaidSpending(cache, true);
  assert.deepEqual(Array.from(on.spent, r => r.amt), [150, 100, 75]);
  assert.deepEqual(Array.from(on.skipped, r => [r.amt, r.prepaidTo]), [[130, 'SIM'], [500, 'Metro']]);
  assert.equal(cache.spent[0].amt, 150);
  assert.equal(cache.skipped[0].cat, 'Own accounts');
});

await check('portfolio shows prepaid balances separately with rides and mobile data', () => {
  const ctx = vm.createContext({ document: { getElementById: () => null }, mpEscapeHtml: String,
    mpRideHtml: (legs, src, id) => [src, id, ...legs].join('|') });
  vm.runInContext(pick('expenses-render.js', ['mpExpAmount']) + pick('prepaid.js', ['mpMobileDataHtml', 'mpPrepaidHistory', 'mpPrepaidTable']), ctx);
  const card = { card_id: 1, name: 'Metro', opening_balance: 10, currency: 'USD', day: '2026-01-01' };
  const fares = [
    { ...card, id: 1, amount: 5, balance: 15, description: 'Load' },
    { ...card, id: 2, amount: -3, balance: 12 },
  ];
  const routes = new Map([['transit_card|2', ['A → B']]]);
  assert.match(ctx.mpPrepaidHistory(fares, routes), /Load.*\$15\.00.*transit_card\|2\|A → B.*-\$3\.00/s);
  const mobile = { ...card, card_id: 2, kind: 'mobile', name: 'Operator', opening_day: '2025-12-01' };
  const charges = [
    { ...mobile, id: 3, amount: -1, balance: 9, description: 'SMS' },
    { ...mobile, id: 4, amount: 2, balance: 11, description: 'Top-up' },
  ];
  const table = ctx.mpPrepaidTable(new Map([['1', fares], ['2', charges]]));
  assert.match(table, /Prepaid balances.*Metro.*\$12\.00.*Operator.*\$11\.00/s);
  assert.equal(ctx.mpPrepaidTable(new Map()), '');
  const history = ctx.mpPrepaidHistory(charges, routes);
  assert.match(history, /2025-12-01.*Opening balance/);
  assert.match(history, /SMS.*Top-up/s);
  assert.doesNotMatch(history, /Journey/);
  const event = { card_id: 2, occurred_at: '2026-01-01T08:45:00Z', unit: 'MB' };
  const data = ctx.mpMobileDataHtml([
    { ...event, kind: 'statement', period_start: '2025-12-01', period_end: '2026-01-01', volume: 50 },
    { ...event, kind: 'package', volume: 12.5 },
    { ...event, kind: 'messengers', volume: 2, unit: 'KB' },
    { ...event, kind: 'renewal', volume: 1, unit: 'GB' },
    { ...event, kind: 'package', volume: 99, card_id: 3 },
  ], 2);
  assert.match(data, /Mobile data · 50 MB/);
  assert.match(data, /11:45.*Data plan.*12.5 MB.*Unlimited messaging.*2 KB.*Plan renewal.*\+1 GB/s);
  assert.doesNotMatch(data, /99 MB/);
  assert.equal((data.match(/50 MB/g) || []).length, 1);
});
console.log(failed ? `${failed} failed` : 'all ok');
process.exit(failed ? 1 : 0);
