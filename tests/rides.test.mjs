// A ride's legs in the Place column and for the map (js/app/rides.js): by row and in order, the line,
// the names escaped, a leg's way from its path or, none, its stops.
// Run: node tests/rides.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = p => readFileSync(new URL(`../js/app/${p}`, import.meta.url), 'utf8');
const ctx = vm.createContext({ mpEscapeHtml: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;') });
const trips = read('trips.js');
const fn = n => trips.match(new RegExp(`^function ${n}\\([^]*?\\n}\\n`, 'm'))[0];
vm.runInContext(`${fn('mpTripPolyline')}${fn('mpTripUnpolyline')}${read('rides.js')}
Object.assign(globalThis, { mpRidesByRow, mpRideHtml, mpRideJourneys, mpRideColour, mpRidePoints, mpRideKm, mpRideClock, mpRideTime, mpRideArrows, mpRideEnds, mpTripPolyline, mpTripUnpolyline, mpRideMetro, MP_RIDE_METROS, MP_RIDE_LINES, mpTripMapData });`, ctx);
const plain = v => JSON.parse(JSON.stringify(v));
const S = (name, lat, lng) => ({ name, lat, lng });
const bus = { tx_source: 'b', tx_external_id: '1', seq: 2, mode: 'bus', line: '337', stops: [S('B', 41.7, 44.8), S(null, 41.7, 44.85), S('Air <port>', 41.7, 44.9)], path: null };
const metro = { tx_source: 'b', tx_external_id: '1', seq: 1, mode: 'metro', line: null, stops: [S('A', 41.7, 44.7), S('B', 41.7, 44.8)] };
metro.path = ctx.mpTripPolyline([[41.7, 44.7], [41.71, 44.75], [41.7, 44.8]]);
const by = ctx.mpRidesByRow([bus, metro, { ...metro, tx_external_id: '2' }]);
assert.deepEqual(plain([...by.keys()].sort()), ['b|1', 'b|2']);
assert.deepEqual(plain(by.get('b|1').map(l => l.mode)), ['metro', 'bus']);
const html = ctx.mpRideHtml(by.get('b|1'), 'b', '1');
assert.match(html, /🚇 A → B<\/div><div>🚌 337 → Air &lt;port>/);
const back = { ...bus, seq: 2, mode: 'metro', line: null, stops: [S('C', 41.7, 44.81), S('A', 41.7, 44.7)] };
assert.match(ctx.mpRideHtml([metro, back], 'b', '1'), /data-journey="0"><div>🚇 A → B<\/div><\/div><div data-journey="1"[^>]*><div>🚇 C → A<\/div>/);
assert.deepEqual(plain(ctx.mpRideJourneys([metro, bus, back]).map(j => j.length)), [2, 1]);
// there and back by one line from the same stop: two journeys; another line from there: a change
const boat = (a, b, line = 'Uber Boat') => ({ mode: 'ferry', line, stops: [{ name: a }, { name: b }] });
assert.deepEqual(plain(ctx.mpRideJourneys([boat('W', 'N'), boat('N', 'E')]).map(j => j.length)), [1, 1]);
assert.deepEqual(plain(ctx.mpRideJourneys([boat('W', 'N'), boat('N', 'E', 'RB1')]).map(j => j.length)), [2]);
assert.match(html, /class="exp-ride" data-src="b" data-xid="1"/);
assert.deepEqual(plain(ctx.mpRidePoints(metro)), [[41.7, 44.7], [41.71, 44.75], [41.7, 44.8]]);
assert.equal(ctx.mpRidePoints(bus).length, 3);
assert.ok(Math.abs(ctx.mpRideKm([[41.7, 44.7], [41.7, 44.8]]) - 8.3) < 0.05);
assert.deepEqual([ctx.mpRideClock('2026-12-17T17:30:00+00:00', true), ctx.mpRideClock(null, true)], ['~17:30', '']);
assert.notEqual(ctx.mpRideColour({ mode: 'metro', line: 'Jubilee' }), ctx.mpRideColour({ mode: 'metro', line: 'Bakerloo' }));
assert.equal(ctx.mpRideColour({ mode: 'metro', line: null }), '#e5382c');
assert.equal(ctx.mpRideColour({ mode: 'metro', line: 'RER A' }), '#e3051c');
assert.equal(ctx.mpRideColour({ mode: 'metro', line: 'Jubilee' }, true), ctx.mpRideColour({ mode: 'metro', line: 'Bakerloo' }, true));
assert.notEqual(ctx.mpRideColour({ mode: 'bus', line: '337' }, true), ctx.mpRideColour({ mode: 'metro', line: 'Jubilee' }, true));
assert.deepEqual(plain(ctx.mpRideTime([{ departs_at: '2026-12-17T22:55:00+00:00', departs_approx: true }])), { at: '22:55', ts: '2026-12-17T22:55:00+00:00', approx: true });
assert.equal(ctx.mpRideTime([{ departs_at: null }]), null);
// a taxi goes from door to door: no stops to count, Google's way by car
const src = read('rides.js');
assert.match(src, /MP_RIDE_BY_ROAD\.has\(l\.mode\) \|\| l\.mode === 'walk' \? '' : ` · \$\{l\.stops\.length - 1\} stop/);
assert.match(src, /every\(l => MP_RIDE_BY_ROAD\.has\(l\.mode\)\) \? 'driving' : 'transit'/);
const taxi = { mode: 'taxi', line: null, stops: [S('Home', 35.16, 33.36), S('Airport', 34.87, 33.6)] };
assert.match(ctx.mpRideHtml([taxi], 'r', '1'), /🚕 Home → Airport<\/div>/);
// the arrows point the way it goes: right, then down; back, the other way; a way too short has none
const P = (x, y) => ({ x, y });
assert.deepEqual(plain(ctx.mpRideArrows([P(0, 0), P(220, 0), P(220, 220)])).map(a => [a.x, a.y, a.deg]), [[55, 0, 0], [165, 0, 0], [220, 55, 90], [220, 165, 90]]);
assert.equal(ctx.mpRideArrows([P(100, 0), P(0, 0)])[0].deg, 180);
assert.equal(ctx.mpRideArrows([P(0, 0), P(20, 0)]).length, 0);
assert.deepEqual(plain(ctx.mpRideArrows([P(0, 0), P(220, 0), P(220, 220)], p => p.y > 60)).map(a => a.y), [165]);
// a journey's marks: got in, changed, got out
{
  const l = (a, b) => ({ mode: 'metro', stops: [S(a, 1, 1), S('between', 1, 2), S(b, 1, 3)] });
  const onward = l('B', 'C');
  onward.stops[0] = S('B', 1, 3.0001);
  assert.deepEqual(plain(ctx.mpRideEnds([l('A', 'B'), onward])).map(x => [x.s.name, x.kind]), [['A', 'start'], ['B', 'change'], ['C', 'end']]);
  const rail = l('Luton Airport Parkway', 'West Hampstead'), tube = l('West Hampstead', 'Willesden Green');
  rail.mode = 'train';
  rail.stops[2] = S('West Hampstead', 51.5483581, -0.1919986);
  tube.stops[0] = S('West Hampstead', 51.54672, -0.1904913);
  assert.deepEqual(plain(ctx.mpRideEnds([rail, tube])).filter(x => x.kind === 'change').map(x => x.s), [rail.stops[2], tube.stops[0]]);
  assert.deepEqual(plain(ctx.mpRideEnds([taxi])).map(x => [x.s.name, x.kind]), [['Home', 'start'], ['Airport', 'end']]);
}
// the whole metro: a city's, for a ride by rail in it; each file's lines and stops are about its middle
assert.equal(ctx.mpRideMetro([metro]), 'tbilisi');
assert.equal(ctx.mpRideMetro([bus]), null);
assert.equal(ctx.mpRideMetro([taxi]), null);
assert.equal(ctx.mpRideMetro([{ mode: 'metro', stops: [S('Auber', 48.8729, 2.3286)] }]), 'paris');
assert.equal(ctx.mpRideMetro([{ mode: 'metro', stops: [S('Astoria', 47.4947, 19.0611)] }]), 'budapest');
assert.equal(ctx.mpRideMetro([{ mode: 'metro', stops: [S('Business Bay', 25.1916, 55.2607)] }]), 'dubai');
assert.equal(ctx.mpRideMetro([{ mode: 'metro', stops: [S('Berlin', 52.52, 13.405)] }]), null);
assert.equal(ctx.mpRideMetro([{ mode: 'metro', stops: [S('Курская', 55.758, 37.660)] }]), 'moscow');
for (const [city, mid] of Object.entries(plain(ctx.MP_RIDE_METROS))) {
  const d = JSON.parse(readFileSync(new URL(`../data/metro/${city}.json`, import.meta.url), 'utf8'));
  assert.ok(d.lines.length && d.stops.length, city);
  for (const x of d.lines) {
    assert.match(x.colour, /^#[0-9a-f]{6}$/, `${city} ${x.line}`);
    for (const w of x.ways) for (const p of ctx.mpTripUnpolyline(w)) assert.ok(ctx.mpRideKm([mid, plain(p)]) < 90, `${city} ${x.line}`);
  }
  const cityOf = n => (/^[А-Я]/.test(n) ? 'moscow' : /^(RER|Métro)/.test(n) ? 'paris' : /^[MH]\d$/.test(n) ? 'budapest' : /^(Red|Green) Line$/.test(n) ? 'dubai' : 'london');
  for (const n of Object.keys(ctx.MP_RIDE_LINES).filter(n => cityOf(n) === city && n !== 'Thameslink')) assert.ok(d.lines.some(x => x.line === n), `${city}: ${n}`);
}
// a trip's map: its country's places, a place once with all its payments; the rides near them, a journey each;
// a train in from abroad drawn, its far end not in the first view
{
  const p = (name, lat, lng, country) => ({ name, lat, lng, country }), at = (pl, day) => ({ p: pl, icon: 'x', row: { day } });
  const gosh = p('Gosh', 47.5005, 19.0509, 'HU'), shop = p('Shop', 34.9, 33.6, 'CY');
  const metro = { mode: 'metro', line: 'M1', stops: [S('A', 47.5175, 19.081), S('B', 47.4966, 19.0501)] };
  const shuttle = { mode: 'bus', line: null, stops: [S('Nicosia', 35.16, 33.36), S('Larnaca', 34.87, 33.6)] };
  const d = plain(ctx.mpTripMapData('HU', [at(gosh, '1'), at(gosh, '2'), at(shop, '3')], [{ legs: [metro, { ...metro }], row: { day: '2' } }, { legs: [shuttle], row: { day: '1' } }],
    [{ pts: [[48.2, 16.37], [47.5, 19.08]], row: {} }]));
  assert.deepEqual(d.places.map(x => [x.p.name, x.rows.map(r => r.day)]), [['Gosh', ['1', '2']]]);
  assert.deepEqual(d.rides.map(r => r.legs.length), [1, 1]);
  assert.equal(d.ways.length, 1);
  assert.ok(d.fit.every(([lat, lng]) => ctx.mpRideKm([[47.5, 19.05], [lat, lng]]) < 100));
  // none of its places known: all that's there
  assert.equal(ctx.mpTripMapData('HU', [], [{ legs: [shuttle], row: {} }], []).rides.length, 1);
  // Keep the payment and its individual map, but omit other passengers from the overview and bounds.
  const other = { legs: [{ ...shuttle, mode: 'taxi', for_other_passenger: true }], row: { category: 'Relationships' } };
  const personal = { legs: [metro], row: { category: 'Relationships' } };
  const overview = ctx.mpTripMapData(null, [], [personal, other], []);
  assert.equal(overview.rides.length, 1);
  assert.deepEqual(overview.fit, ctx.mpTripMapData(null, [], [personal], []).fit);
  assert.equal(other.legs.length, 1);
  const train = { mode: 'train', stops: [S('Nizhny Novgorod', 56.32, 43.94), S('Pravdinsk', 56.53, 43.54)] };
  const ru = plain(ctx.mpTripMapData('RU', [at(p('Moscow', 55.75, 37.62, 'RU'), '1')],
    [{ country: 'RU', legs: [train], row: {} }, { country: 'CY', legs: [shuttle], row: {} }], []));
  assert.equal(ru.rides.length, 1);
  assert.deepEqual(ru.fit, [[55.75, 37.62], [56.32, 43.94], [56.53, 43.54]]);
}
console.log('ok   rides');

// A tip paid later stays under its own fare even across intervening payments.
// Filtering either row out must not pull it back into the visible period.
{
  ctx.mpExpAmount = (n, ccy) => n + ccy;
  const chains = new Map([['b|1', 'ride-tip:7'], ['b|2', 'ride-tip:7'], ['b|3', 'transfer']]);
  const rides = new Map([['b|1', [{mode:'taxi'}]]]);
  const trips = ['2','3','1'].map((id,i) => ({external_source:'b', external_id:id, amount:[20,11,80][i], currency:'RUB'}));
  const expenses = trips.map(r => ({src:'b', xid:r.external_id, amt:r.amount, ccy:r.currency, ride:rides.get('b|' + r.external_id)}));
  const render = (r, kind='', total='') => [r.external_id || r.xid,kind,total].join('/') + ';';
  for (const [rows, lookup] of [[trips,rides],[expenses,null]]) {
    const show = list => ctx.mpRidePaymentRows(list, chains, lookup, render);
    assert.equal(show(rows), '3//;1/ride-fare/100RUB;2/ride-tip/;');
    assert.equal(show(rows.slice(1)), '3//;1//;');
    assert.equal(show(rows.slice(0,1)), '2//;');
    assert.equal(show([...rows,rows[2]]), '2//;3//;1//;1//;');
  }
}
