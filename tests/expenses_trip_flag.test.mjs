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
const fns = ['mpExpTripsOf', 'mpExpTripHtml'].map(n => render.match(new RegExp(`^function ${n}\\([^]*?\\n}\\n`, 'm'))[0]).join('\n');
vm.runInContext(`let mpExpCache = null; const mpEscapeHtml = s => String(s);\n${memo}${fns}
globalThis.setCache = c => { mpExpCache = c; }; globalThis.mpExpTripsOf = mpExpTripsOf; globalThis.mpExpTripHtml = mpExpTripHtml;`, ctx);

let failed = 0;
const check = (name, f) => { try { f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); } };
const row = (xid, day, cat, extra = {}) => ({ src: 'revolut', xid, day, cat, ccy: 'GBP', account: 'Revolut', description: xid, note: null, amt: 10, usd: 13, ...extra });
const trips = [{ id: 7, title: 'United Kingdom', country: 'GB', start_day: '2026-12-17', end_day: '2026-12-30' }];
ctx.setCache({
  spent: [row('jubilee', '2026-12-17', 'Groceries'), row('hotel', '2026-11-20', 'Hotels'), row('home', '2026-12-10', 'Groceries', { ccy: 'GEL' }),
    row('moved', '2026-08-01', 'Other')],
  periods: [], refs: { placeOf: new Map(), tripInputs: { trips, cities: [{ trip_id: 7, city: 'London', start_day: '2026-12-17', end_day: '2026-12-30' }],
    legs: new Map(), moves: new Map([['revolut|moved', 7]]) } },
});
check('paid on the trip: its flag, the city on hover', () => {
  assert.equal(ctx.mpExpTripsOf('revolut|jubilee')[0].id, 7);
  assert.match(ctx.mpExpTripHtml(row('jubilee', '2026-12-17', 'Groceries')), /🇬🇧.*|London/);
});
check('a hotel paid a month ahead: the trip\'s too, "paid ahead" on hover', () => {
  assert.equal(ctx.mpExpTripsOf('revolut|hotel')[0].id, 7);
  assert.match(ctx.mpExpTripHtml(row('hotel', '2026-11-20', 'Hotels')), /paid ahead/);
});
check('put in the trip by hand, months before: the trip\'s', () => assert.equal(ctx.mpExpTripsOf('revolut|moved')[0].id, 7));
check('at home: no flag', () => assert.equal(ctx.mpExpTripHtml(row('home', '2026-12-10', 'Groceries')), ''));
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log('all ok');
