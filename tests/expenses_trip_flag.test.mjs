// Checks the trip flags by the Expenses tab's rows (mpExpTripsOf, mpExpTripHtml): the trips as the
// Trips tab finds them -- paid on its days, a hotel paid ahead, a ticket put in by hand.
// Run: node tests/expenses_trip_flag.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ctx = vm.createContext({ Intl });
vm.runInContext(readFileSync(new URL('../js/app/trips.js', import.meta.url), 'utf8'), ctx);
const render = readFileSync(new URL('../js/app/expenses-render.js', import.meta.url), 'utf8');
const memo = render.match(/^let mpExpTripsMemo = null;\n/m)[0];
const data = readFileSync(new URL('../js/app/expenses-data.js', import.meta.url), 'utf8');
const groups = data.slice(data.indexOf('const MP_EXP_CATS = ['), data.indexOf("// The income bars' kinds")) + render.match(/^const MP_EXP_EMPLOYER = .*\n/m)[0];
const fns = ['mpExpEmployerCat', 'mpExpAddExcludedVisits', 'mpExpTripsOf', 'mpExpTripHtml'].map(n => render.match(new RegExp(`^function ${n}\\([^]*?\\n}\\n`, 'm'))[0]).join('\n');
vm.runInContext(`let mpExpCache = null; const mpEscapeHtml = s => String(s);\n${groups}${memo}${fns}
globalThis.mpExpAddExcludedVisits = mpExpAddExcludedVisits; globalThis.away = on => { mpExpAwayInTravel = on; return { group: mpExpGroupOf, cats: mpExpCatsNow() }; };
globalThis.setCache = c => { mpExpCache = c; }; globalThis.mpExpTripsOf = mpExpTripsOf; globalThis.mpExpTripHtml = mpExpTripHtml;`, ctx);

let failed = 0;
const check = (name, f) => { try { f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); } };
const row = (xid, day, cat, extra = {}) => ({ src: 'revolut', xid, day, cat, ccy: 'GBP', account: 'Revolut', description: xid, note: null, amt: 10, usd: 13, ...extra });
const trips = [{ id: 7, title: 'United Kingdom', country: 'GB', start_day: '2026-12-17', end_day: '2026-12-30' }];
ctx.setCache({
  spent: [row('jubilee', '2026-12-17', 'Groceries'), row('hotel', '2026-11-20', 'Hotels'), row('home', '2026-12-10', 'Groceries', { ccy: 'GEL' }),
    row('moved', '2026-08-01', 'Other'),
    row('claude', '2026-12-20', 'AI subscriptions'), row('claude', '2026-12-20', 'Fees', { description: 'Lost on the exchange: Claude -> 118.00 USD' }),
    row('pret', '2026-12-20', 'Restaurants & cafés'), row('pret', '2026-12-20', 'Fees', { description: 'Lost on the exchange: Pret -> 5.00 USD' })],
  periods: [], refs: { placeOf: new Map(), tripInputs: { trips, cities: [{ trip_id: 7, city: 'London', start_day: '2026-12-17', end_day: '2026-12-30' }],
    legs: new Map(), moves: new Map([['revolut|moved', 7]]) } },
});
check('paid on the trip: its flag, the city on hover', () => {
  assert.equal(ctx.mpExpTripsOf('revolut|jubilee', 'Groceries')[0].id, 7);
  assert.match(ctx.mpExpTripHtml(row('jubilee', '2026-12-17', 'Groceries')), /🇬🇧.*|London/);
});
check('a hotel paid a month ahead: the trip\'s too, "paid ahead" on hover', () => {
  assert.equal(ctx.mpExpTripsOf('revolut|hotel', 'Hotels')[0].id, 7);
  assert.match(ctx.mpExpTripHtml(row('hotel', '2026-11-20', 'Hotels')), /paid ahead/);
});
check('put in the trip by hand, months before: the trip\'s', () => assert.equal(ctx.mpExpTripsOf('revolut|moved', 'Other')[0].id, 7));
check('a subscription paid on the trip, and what it lost on its exchange: no flag; a meal and its loss: the trip\'s', () => {
  const n = (xid, cat) => ctx.mpExpTripsOf(`revolut|${xid}`, cat).length;
  assert.deepEqual([n('claude', 'AI subscriptions'), n('claude', 'Fees'), n('pret', 'Restaurants & cafés'), n('pret', 'Fees')], [0, 0, 1, 1]);
});
check('at home: no flag', () => assert.equal(ctx.mpExpTripHtml(row('home', '2026-12-10', 'Groceries')), ''));
check('the trips by their tickets, without the Trips tab opened: London to the flight out, Moscow by the flight in', () => {
  const data = readFileSync(new URL('../js/app/expenses-data.js', import.meta.url), 'utf8');
  vm.runInContext(`${data.match(/^function mpExpTripsNow\([^]*?\n}\n/m)[0]}\nglobalThis.mpExpTripsNow = mpExpTripsNow;`, ctx);
  const kept = [{ id: 243, title: 'United Kingdom', country: 'GB', start_day: '2026-12-17', end_day: '2026-12-18', found: true }];
  const legs = [{ day: '2026-12-17', mode: 'plane', from_iata: 'TBS', to_iata: 'LTN' }, { day: '2026-12-30', mode: 'plane', from_iata: 'STN', to_iata: 'SAW' },
    { day: '2026-12-31', mode: 'plane', from_iata: 'SAW', to_iata: 'VKO' }];
  const countryOf = new Map([['TBS', 'GE'], ['LTN', 'GB'], ['STN', 'GB'], ['SAW', 'TR'], ['VKO', 'RU']]);
  const now = ctx.mpExpTripsNow(kept, legs, countryOf, [{ start_day: '2026-10-19', end_day: null, place: 'Georgia' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(now.map(t => [t.id, t.country, t.start_day, t.end_day]))), [[243, 'GB', '2026-12-17', '2026-12-30'], [-1, 'RU', '2026-12-31', '2026-12-31']]);
});
check('pending and settled TfL fares show London after the flight to Russia', () => {
  for (const description of ['PENDING: Tfl Unpaid Fares', 'Transport for London']) {
    const fare = row('fare', '2027-01-01', 'Public transport', {description, amt:20.15});
    ctx.setCache({spent:[fare], periods:[], refs:{tripInputs:{trips:[...trips,
      {id:8, country:'RU',start_day:'2026-12-31',end_day:'2027-01-10'}], cities:[]}}});
    assert.match(ctx.mpExpTripHtml(fare), /London.*🇬🇧/);
    assert.doesNotMatch(ctx.mpExpTripHtml(fare), /🇷🇺/);
  }
});
if (failed) { console.log(`${failed} failed`); process.exit(1); }
check('the transport and fun away from home: in Travel, or with those at home, each group in one piece', () => {
  const of = on => { const { group, cats } = ctx.away(on); return { g: ['Travel taxi', 'Travel public transport', 'Travel entertainment', 'Flights', 'Travel souvenirs'].map(group), cats: cats.map(c => c[0]), runs: cats.map(c => group(c[0])).filter((g, i, a) => g && g !== a[i - 1]) }; };
  const on = of(true), off = of(false);
  assert.equal(ctx.away(false).group('Intercity trains'), 'Travel');
  assert.deepEqual(on.g, ['Travel', 'Travel', 'Travel', 'Travel', 'Travel']);
  assert.deepEqual(off.g, ['Transport', 'Transport', 'Fun', 'Travel', 'Travel']);
  assert.deepEqual([...off.cats].sort(), [...on.cats].sort());
  for (const x of [on, off]) assert.equal(new Set(x.runs).size, x.runs.length, x.runs.join());
  ctx.away(true);
});
check('what the employer paid: by its category, in no sum, with its trip\'s flag', () => {
  const ticket = row('easyjet', '2026-12-01', 'Paid by employer'), ride = row('ride', '2026-12-18', 'Paid by employer', { src: 'wheely_csv:company', description: 'Wheely ride' });
  ctx.setCache({ spent: [], skipped: [ticket, ride], periods: [], refs: { placeOf: new Map(), tripInputs: { trips, cities: [], moves: new Map(),
    legs: new Map([['revolut|easyjet', [{ day: '2026-12-17', from: 'GE', to: 'GB' }]]]) } } });
  const list = by => JSON.parse(JSON.stringify(ctx.mpExpAddExcludedVisits([{ cat: by ? 'Travel' : 'Flights', total: 5, rows: [1] }], [ticket, ride], by))).map(c => [c.cat, c.total, c.rows.length, c.off.length]);
  assert.deepEqual(list(true), [['Travel', 5, 1, 2]]);
  assert.deepEqual(list(false), [['Flights', 5, 1, 1], ['Travel taxi', 0, 0, 1]]);
  assert.equal(ctx.mpExpTripsOf('revolut|easyjet', 'Paid by employer')[0].id, 7);
  assert.equal(ctx.mpExpTripsOf('wheely_csv:company|ride', 'Paid by employer')[0].id, 7);
});
check('repaid visits show zero and leave the original Not counted rows intact', () => {
  const visits = [3.58, 1.79].map(amt => ({ amt, usd: amt * 1.28, cat: 'Bought for others', repaidCat: 'Groceries' }));
  const [group] = ctx.mpExpAddExcludedVisits([{ cat: 'Groceries', total: 16.21, rows: [] }], visits, false);
  assert.equal(group.total, 16.21);
  assert.equal(group.off.length, 2);
  assert.ok(group.off.every(r => r.amt === 0 && r.usd === 0 && r.cat === 'Groceries'));
  assert.equal(visits[0].amt, 3.58);
  assert.equal(visits[0].cat, 'Bought for others');
});
console.log('all ok');
