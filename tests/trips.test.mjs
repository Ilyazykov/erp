// Checks the Trips tab's logic (js/app/trips.js): the trips found from the spending,
// set against the ones kept, and each trip's expenses and figures.
// Run: node tests/trips.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

let failed = 0;
const check = (name, f) => {
  try { f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); }
};
const ctx = vm.createContext({ Intl });
vm.runInContext(readFileSync(new URL('../js/app/trips.js', import.meta.url), 'utf8')
  + '\nObject.assign(globalThis, { mpTripFlightTimes, mpTripIsWay, mpTripsFind, mpTripsMerge, mpTripsSpend, mpTripFigures, mpTripDates, mpTripFlag, mpTripCountries, mpTripsWithin, mpTripCitySplit, mpTripRoutes, mpTripLegRoutes, mpTripChanges, mpTripVia, mpTripGroundKey, mpTripPolyline, mpTripUnpolyline, mpTripSimplify, mpTripGroundLine, mpTripGroundFind, mpTripTicketLine, mpTripFlightVia, mpTripFlightPoints, mpTripFoundWays, mpTripUnrecorded, mpTripsByTickets, mpTripTicketCities, mpTripArcPoint, mpTripHomeOn, mpTripLivedAt, mpTripBooked, mpTripStayLeg });', ctx);
const { mpTripsFind, mpTripsMerge, mpTripsSpend, mpTripFigures, mpTripDates, mpTripFlag, mpTripCountries, mpTripsWithin, mpTripCitySplit, mpTripRoutes, mpTripLegRoutes, mpTripChanges, mpTripVia, mpTripGroundKey, mpTripPolyline, mpTripUnpolyline, mpTripSimplify, mpTripGroundLine, mpTripGroundFind, mpTripTicketLine, mpTripFlightVia, mpTripFlightPoints, mpTripFoundWays, mpTripUnrecorded, mpTripsByTickets, mpTripTicketCities, mpTripArcPoint, mpTripHomeOn, mpTripLivedAt } = ctx;
check('hotel details show escaped addresses and tolerate bookings without one', () => {
  ctx.mpEscapeHtml = s => s.replaceAll('&', '&amp;');
  const stay = { name: 'Hotel', check_in: '2025-01-01', check_out: '2025-01-03' };
  const payment = { description: 'Bank description', day: '2024-12-30' };
  const html = ctx.mpTripStaysHtml([{ ...stay, address: 'A & B Street', note: 'Room details' }], payment, 'test', {}, 'Receipt', false);
  assert.match(html, /A &amp; B Street/);
  const [summary, extra] = html.split('</summary>');
  assert.match(summary, /data-spot="test"/);
  assert.match(summary, /2 nights/);
  assert.match(summary, /Receipt/);
  assert.doesNotMatch(summary, /Bank description/);
  assert.match(extra, /Room details/);
  assert.match(extra, /Bank description/);
  assert.doesNotMatch(extra, /Hotel|Street|<table/);
  const multiple = ctx.mpTripStaysHtml([stay, { ...stay, name: 'Second', check_out: '2025-01-02' }], payment, 'test', null, '', true);
  assert.match(multiple, /Second/);
  assert.match(multiple, /1 night ·|1 night</);
  assert.doesNotMatch(multiple, /data-spot|undefined|null/);
  assert.doesNotMatch(html, /undefined|null/);
});
check('a midnight connection splits one airport purchase between the two trips', () => {
  const trips = [
    { id: 1, country: 'GB', start_day: '2025-06-01', end_day: '2025-06-10' },
    { id: 2, country: 'RU', start_day: '2025-06-11', end_day: '2025-06-20' },
  ];
  const flights = ctx.mpTripFlightTimes([
    { mode: 'plane', from_iata: 'STN', to_iata: 'SAW', day: '2025-06-10', departs_at: '2025-06-10T15:40Z', arrives_at: '2025-06-10T19:35Z' },
    { mode: 'plane', from_iata: 'SAW', to_iata: 'VKO', day: '2025-06-11', departs_at: '2025-06-10T21:45Z', arrives_at: '2025-06-11T02:00Z' },
  ], new Map([['STN','GB'], ['SAW','TR'], ['VKO','RU']]), [{ iata: 'SAW', lat: 40.899, lon: 29.309 }]);
  const row = { external_source: 'card', external_id: 'meal', account: 'Revolut', category: 'Restaurants & cafés', currency: 'TRY',
    amount: 100, usd: 3.21, day: '2025-06-10', paid_at: '2025-06-10T23:30Z', purchaseUtc: Date.parse('2025-06-10T20:30Z'),
    spot: { lat: 40.907, lng: 29.316 }, placeCountry: 'TR' };
  const spend = (r, moves = new Map()) => mpTripsSpend(trips, [r], [], moves, new Map(), flights);
  const out = spend(row);
  for (const id of [1, 2]) {
    assert.equal(out.get(id)[0].amount, 50);
    assert.equal(out.get(id)[0].share, 2);
    assert.match(out.get(id)[0].shareOf, /SAW/);
  }
  assert.equal(out.get(1)[0].usd + out.get(2)[0].usd, row.usd);
  assert.equal(row.amount, 100);
  for (const patch of [{ purchaseUtc: undefined }, { purchaseUtc: Date.parse(row.paid_at) }, { spot: { lat: 41, lng: 29 } }]) {
    assert.equal(spend({ ...row, ...patch }).get(2).length, 0);
  }
  assert.equal(spend(row, new Map([['card|meal', 2]])).get(2)[0].amount, 100);
});
check('fully reimbursed visits remain on both trip and city maps exactly once', () => {
  vm.runInContext(readFileSync(new URL('../js/app/rides.js', import.meta.url), 'utf8'), ctx);
  const trip = { id: 1, country: 'GB', start_day: '2026-12-17', end_day: '2026-12-30' };
  const rows = [1,2,3,4].map(id => ({ external_source: 'card', external_id: String(id), day: '2026-12-26',
    currency: 'GBP', category: 'Bought for others', amount: 5, usd: 6 }));
  const placed = rows.map(r => ({ ...r, expense_category: 'Groceries' }));
  const receipts = new Map(rows.map((r, i) => ['card|' + r.external_id,
    { billTotal: 5, lines: [{ my_qty: i === 0 || i === 3 ? 1 : 0, line_total: i === 0 || i === 3 ? 2 : 0 }] }]));
  const visits = ctx.mpTripRepaidVisits(rows, receipts, placed);
  const uk = mpTripsSpend([trip], visits).get(1);
  const london = mpTripCitySplit(trip, uk, [{ ...trip, city: 'London' }])[0].rows;
  for (const list of [uk, london]) {
    const map = ctx.mpTripMapData('GB', list.map(row => ({ row, p: { country: 'GB', name: row.external_id,
      lat: 51.54, lng: -0.22 } })), [], []);
    assert.deepEqual(JSON.parse(JSON.stringify(map.places.map(p => p.p.name))), ['2', '3']);
    assert.ok(map.places.every(p => p.rows.length === 1 && p.rows[0].amount === 0 && p.rows[0].usd === 0));
  }
  assert.equal(rows[1].amount, 5);
});
const plain = x => JSON.parse(JSON.stringify(x));
check('on a shared day the boarding station assigns local rides to the right city', () => {
  const day = '2026-12-31', trip = { country: 'RU', start_day: day, end_day: '2027-01-10' };
  const stays = [{ ...trip, city: 'Moscow', lat: 55.76, lng: 37.62, end_day: day },
    { ...trip, city: 'Nizhny Novgorod', lat: 56.32, lng: 44 }];
  const rows = ['VVPPK', 'metro', 'food'].map(external_id => ({ day, external_source: 'test', external_id }));
  const rides = new Map([
    ['test|VVPPK', [{ stops: [{ lat: 56.3216643, lng: 43.943041 }, { lat: 56.5202795, lng: 43.5425159 }] }]],
    ['test|metro', [{ stops: [{ lat: 55.76, lng: 37.6 }] }]],
  ]);
  assert.deepEqual(plain(mpTripCitySplit(trip, rows, stays, rides)).map(x => x.rows.map(r => r.external_id)),
    [['metro', 'food'], ['VVPPK']]);
});
const T = (day, currency, country = null) => ({ day, travel: true, currency, country });
const P = (day, country, currency = 'GEL') => ({ day, travel: false, currency, country });
const short = ts => plain(ts).map(t => `${t.start_day} ${t.end_day} ${t.country ?? '-'} ${t.place ?? '-'}`);

check('a journey is cut where the country changes; a ticket bought ahead alone is no trip', () => {
  const s = [T('2026-03-01', 'RUB'),
    T('2026-05-01', 'HUF'), T('2026-05-01', 'HUF'), T('2026-05-02', 'EUR', 'HU'), T('2026-05-04', 'HUF'),
    T('2026-05-05', 'EUR', 'AT'), T('2026-05-05', 'EUR', 'AT'), T('2026-05-06', 'EUR')];
  assert.deepEqual(short(mpTripsFind(s, [])), ['2026-05-01 2026-05-04 HU -', '2026-05-05 2026-05-06 AT -']);
});
check('a place abroad makes a trip day without a travel category; the places at home do not', () => {
  const home = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-05', '2026-11-06'].map(d => P(d, 'GE'));
  const s = [...home, P('2026-10-16', 'GB', 'GBP'), P('2026-10-16', 'GB', 'GBP'), P('2026-10-19', 'GB', 'GBP')];
  assert.deepEqual(short(mpTripsFind(s, [])), ['2026-10-16 2026-10-19 GB -']);
});
check('tickets bought at home and the refund of one, days before a trip, are no trip and no days of it', () => {
  const home = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15'].map(d => P(d, 'GE'));
  const uk = [P('2026-12-17', 'GB', 'GBP'), P('2026-12-18', 'GB', 'GBP'), P('2026-12-18', 'GB', 'GBP')];
  const refund = { ...T('2026-12-15', 'RUB'), codes: ['RUS'] };
  assert.deepEqual(short(mpTripsFind([...home, T('2026-12-13', 'RUB'), refund, ...uk], [])), ['2026-12-17 2026-12-18 GB -']);
  assert.deepEqual(short(mpTripsFind([...home, refund, ...uk], [])), ['2026-12-17 2026-12-18 GB -']);
});
check('home is where one lives for months within a year, from its rent on, not a week in a country lived in later', () => {
  const p = (start_day, end_day, place) => ({ start_day, end_day, place });
  const periods = [p('2020-10-01', '2022-03-03', 'Russia'), p('2022-03-04', '2022-03-06', 'Istanbul'), p('2022-03-25', '2022-04-22', 'Antalya'),
    p('2022-04-25', '2022-04-30', 'Batumi'), p('2022-05-05', '2022-08-02', 'Antalya'), p('2023-05-01', '2025-05-31', 'Novi Sad'),
    p('2023-12-28', '2024-02-10', 'Batumi'), p('2025-06-16', '2026-10-18', 'Cyprus'), p('2026-10-19', null, 'Georgia')];
  assert.deepEqual(['2021-01-01', '2022-03-03', '2022-03-06', '2022-04-25', '2022-05-06', '2022-05-07', '2022-06-16', '2023-12-28', '2025-06-14', '2026-10-01', '2026-10-20'].map(d => mpTripHomeOn(periods, d)),
    ['RU', 'RU', null, null, null, 'TR', 'TR', 'RS', null, 'CY', 'GE']);
  assert.deepEqual(['2016-09-01', '2021-10-28', '2022-04-25', '2022-06-16', '2024-01-03', '2025-06-14', '2026-10-05', '2026-12-17'].map(d => { const h = mpTripLivedAt(periods, d); return h && `${h.c} ${h.city}`; }),
    ['RU Nizhny Novgorod', 'RU Balakhna', null, 'TR Antalya', 'RS Novi Sad', null, 'CY Nicosia', 'GE Tbilisi']);
});
check('the years before places: a life period names the trip and holds it across a gap', () => {
  const periods = [{ start_day: '2023-05-01', end_day: '2025-05-31', place: 'Novi Sad' },
    { start_day: '2024-02-13', end_day: '2024-02-22', place: 'India' }, { start_day: '2024-07-14', end_day: '2024-07-21', place: 'Bosnia' }];
  const s = [T('2024-02-13', 'EUR'), T('2024-02-15', 'EUR'), T('2024-02-20', 'INR'), T('2024-02-22', 'EUR'),
    T('2024-07-15', 'EUR'), T('2024-07-15', 'EUR'), T('2024-07-19', 'EUR'), T('2024-07-19', 'EUR')];
  assert.deepEqual(short(mpTripsFind(s, periods)), ['2024-02-13 2024-02-22 IN -', '2024-07-15 2024-07-19 BA Bosnia']);
});
check('a single expense elsewhere stays in the trip around it', () => {
  const s = [T('2025-10-25', 'GBP'), T('2025-10-25', 'GBP'), T('2025-10-26', 'TRY', 'TR'), T('2025-10-27', 'GBP'), T('2025-10-27', 'GBP')];
  assert.deepEqual(short(mpTripsFind(s, [])), ['2025-10-25 2025-10-27 GB -']);
});
check('found against kept: a found one rebuilt, the same one kept, an edited or hidden one stays', () => {
  const kept = [
    { id: 1, title: 'Budva, Mostar, Sarajevo', country: null, start_day: '2023-12-05', end_day: '2023-12-10', found: true, edited: false, hidden: false },
    { id: 2, title: 'France', country: 'FR', start_day: '2026-10-05', end_day: '2026-10-12', found: true, edited: true, hidden: false },
    { id: 3, title: 'Hungary', country: 'HU', start_day: '2026-05-01', end_day: '2026-05-04', found: true, edited: false, hidden: true },
    { id: 4, title: 'United Kingdom', country: 'GB', start_day: '2026-04-04', end_day: '2026-04-14', found: true, edited: false, hidden: false },
  ];
  const found = [
    { start_day: '2023-12-05', end_day: '2023-12-10', country: 'ME', place: null },
    { start_day: '2023-12-11', end_day: '2023-12-11', country: 'BA', place: null },
    { start_day: '2026-10-05', end_day: '2026-10-15', country: 'FR', place: null },
    { start_day: '2026-05-01', end_day: '2026-05-05', country: 'HU', place: null },
    { start_day: '2026-04-04', end_day: '2026-04-14', country: 'GB', place: null },
  ];
  const { insert, remove } = plain(mpTripsMerge(found, kept));
  assert.deepEqual(remove, [1]);
  assert.deepEqual(insert.map(t => `${t.title} ${t.country} ${t.start_day} ${t.end_day}`),
    ['Montenegro ME 2023-12-05 2023-12-10', 'Bosnia & Herzegovina BA 2023-12-11 2023-12-11']);
});
check('a found trip whose days its tickets move keeps its id (the expenses put in it by hand stay)', () => {
  const kept = [{ id: 7, title: 'Russia', country: 'RU', start_day: '2026-12-31', end_day: '2026-12-31', found: true, edited: false, hidden: false }];
  const found = [{ start_day: '2026-12-31', end_day: '2027-01-10', country: 'RU', place: null }];
  const { insert, update, remove } = plain(mpTripsMerge(found, kept));
  assert.deepEqual([insert, remove], [[], []]);
  assert.deepEqual(update.map(u => `${u.id} ${u.start_day} ${u.end_day}`), ['7 2026-12-31 2027-01-10']);
});
check('nothing is found before the last trip put in by hand: the list up to it is the own one', () => {
  const kept = [{ id: 9, title: 'United Kingdom', country: 'GB', start_day: '2026-10-16', end_day: '2026-10-18', found: false, edited: true, hidden: false }];
  const found = [{ start_day: '2026-01-11', end_day: '2026-01-11', country: 'AM', place: null },
    { start_day: '2026-12-01', end_day: '2026-12-05', country: 'TR', place: null }];
  assert.deepEqual(plain(mpTripsMerge(found, kept)).insert.map(t => t.country), ['TR']);
});
check('a trip whose dates are a guess: its dates with a mark', () => {
  assert.equal(mpTripDates({ start_day: '2000-07-01', end_day: '2000-07-01', note: 'Dates approximate. Diveevo' }), '≈ 1 Jul');
  assert.equal(mpTripDates({ start_day: '2000-07-01', end_day: '2000-07-01', note: 'Diveevo' }), '1 Jul');
});
check('a trip known by its months: the months, no days, no a-day figure', () => {
  const t = { start_day: '2016-09-01', end_day: '2016-10-31', note: 'Month only' };
  assert.equal(mpTripDates(t), 'Sep – Oct');
  assert.equal(mpTripDates({ ...t, end_day: '2016-09-30' }), 'Sep');
  const f = plain(mpTripFigures(t, []));
  assert.equal(f.days, null); assert.equal(f.perDay, null);
});
const C = (day, code, travel = false) => ({ day, travel, currency: 'EUR', country: null, codes: [code] });
check("the statement's country codes cut a life period of several countries", () => {
  const periods = [{ start_day: '2023-12-04', end_day: '2023-12-13', place: 'Budva, Mostar, Sarajevo' }];
  const s = [T('2023-12-05', 'EUR'), C('2023-12-06', 'MNE', true), C('2023-12-07', 'MNE', true), C('2023-12-08', 'MNE', true),
    T('2023-12-10', 'EUR'), C('2023-12-11', 'MNE'), C('2023-12-11', 'BIH'), C('2023-12-11', 'BIH'), C('2023-12-11', 'BIH')];
  assert.deepEqual(short(mpTripsFind(s, periods)), ['2023-12-05 2023-12-10 ME -', '2023-12-11 2023-12-11 BA -']);
});
check('a code alone makes no trip day, and one seen at home month after month is an online shop', () => {
  const home = ['01', '02', '03', '04', '05', '06'].flatMap(m => [P(`2024-${m}-10`, 'RS', 'RSD'), P(`2024-${m}-11`, 'RS', 'RSD'), C(`2024-${m}-12`, 'SGP')]);
  const s = [...home, C('2024-07-01', 'NLD'), T('2024-08-01', 'EUR', 'TR'), C('2024-08-02', 'SGP', true), C('2024-08-02', 'SGP', true),
    C('2024-08-02', 'SGP', true), T('2024-08-03', 'TRY', 'TR')];
  assert.deepEqual(short(mpTripsFind(s, [])), ['2024-08-01 2024-08-03 TR -']);
});
check("a trip's expenses: its days but home's, tickets bought up to 60 days ahead, a shared day the later trip's", () => {
  const trips = [{ id: 1, start_day: '2026-10-02', end_day: '2026-10-05' }, { id: 2, start_day: '2026-10-05', end_day: '2026-10-15' },
    { id: 3, start_day: '2026-12-01', end_day: '2026-12-03', hidden: true }];
  const r = (id, day, category) => ({ id, day, category, usd: 10, amount: 9, currency: 'EUR' });
  const rows = [r(1, '2026-10-03', 'Travel restaurants'), r(2, '2026-10-05', 'Travel taxi'), r(3, '2026-10-06', 'Rent & housing'),
    r(4, '2026-08-20', 'Flights'), r(5, '2026-07-01', 'Flights'), r(6, '2026-09-20', 'Groceries'), r(7, '2026-10-10', 'Groceries')];
  const out = mpTripsSpend(trips, rows);
  assert.deepEqual(plain(out.get(1)).map(x => x.id), [1, 4]);
  assert.deepEqual(plain(out.get(2)).map(x => x.id), [2, 7]);
  assert.equal(out.has(3), false);
});
check("a trip's figures: in all, a day, by category, the local currency", () => {
  const f = plain(mpTripFigures({ start_day: '2026-05-01', end_day: '2026-05-04' }, [
    { category: 'Travel restaurants', usd: 30, amount: 10000, currency: 'HUF' },
    { category: 'Travel restaurants', usd: 20, amount: 7000, currency: 'HUF' },
    { category: 'Flights', usd: 150, amount: 140, currency: 'EUR' }]));
  assert.equal(f.days, 4); assert.equal(f.usd, 200); assert.equal(f.perDay, 50);
  assert.deepEqual(f.byCat.map(c => [c.category, c.usd, c.n]), [['Flights', 150, 1], ['Travel restaurants', 50, 2]]);
  // the whole $200 in forints at the rate paid in them, 340 a dollar
  assert.deepEqual(f.local, { ccy: 'HUF', amount: 68000 });
});
check("a trip made out of another: its days aren't the other one's", () => {
  const ru = { id: 1, start_day: '2025-05-21', end_day: '2025-06-13' }, by = { id: 2, start_day: '2025-06-04', end_day: '2025-06-06' };
  const within = mpTripsWithin(ru, [ru, by]);
  assert.deepEqual(plain(within).map(w => w.id), [2]);
  assert.deepEqual(plain(mpTripsWithin(by, [ru, by])), []);
  assert.equal(plain(mpTripFigures(ru, [{ category: 'Travel taxi', usd: 210, amount: 1, currency: 'RUB' }], within)).days, 21);
});
check("paid in a country: that country's trip -- the New York hotel paid on the day in London is the US trip's", () => {
  const uk = { id: 1, country: 'GB', start_day: '2018-12-26', end_day: '2018-12-26' }, us = { id: 2, country: 'US', start_day: '2018-12-27', end_day: '2019-01-06' };
  const R = (day, description, category, usd) => ({ day, description, category, usd, amount: usd, currency: 'USD' });
  const spend = mpTripsSpend([uk, us], [R('2018-12-23', 'Refund: Refund transaction in BROADWAY HOTEL NEW YORK USA', 'Hotels', -105),
    R('2018-12-26', 'Payment in DUO HOUSING INC WASHINGTON USA', 'Hotels', 57), R('2018-12-26', 'MTA*METROCARD MACHINE NEW YORK USA', 'Public transport', 3),
    R('2018-12-26', 'Payment in The Pride Of Paddingto LONDON GBR', 'Restaurants & cafés', 35), R('2018-12-26', 'Coffee', 'Travel restaurants', 4)]);
  assert.deepEqual(plain(spend.get(1)).map(r => r.usd), [35, 4]);
  assert.deepEqual(plain(spend.get(2)).map(r => r.usd), [-105, 57, 3]);
});
check("a day out of a longer trip: what's paid there and half the tickets are its, the day stays the longer one's", () => {
  const fr = { id: 1, country: 'FR', start_day: '2026-10-05', end_day: '2026-10-15' }, lu = { id: 2, country: 'LU', start_day: '2026-10-13', end_day: '2026-10-13' };
  const R = (description, category, usd, placeCountry = null) => ({ day: '2026-10-13', description, category, usd, amount: usd, currency: 'EUR', placeCountry });
  const spend = mpTripsSpend([fr, lu], [R('Viator', 'Travel entertainment', 257), R('SNCF', 'Travel public transport', 115),
    R('Nandre', 'Travel restaurants', 17, 'FR'), R('Monoprix', 'Travel groceries', 15, 'LU'), R('Bolt', 'Travel taxi', 20)]);
  assert.deepEqual(plain(spend.get(2)).map(r => [r.description, r.usd]), [['SNCF', 57.5], ['Monoprix', 15]]);
  assert.deepEqual(plain(spend.get(1)).map(r => [r.description, r.usd]), [['Viator', 257], ['SNCF', 57.5], ['Nandre', 17], ['Bolt', 20]]);
  assert.deepEqual(plain(mpTripsWithin(fr, [fr, lu])), []);
  assert.equal(plain(mpTripFigures(fr, spend.get(1), mpTripsWithin(fr, [fr, lu]))).days, 11);
});
check("a day between two trips: what's paid in the other trip's currency is that trip's, if the account pays in local money", () => {
  const fr = { id: 1, country: 'FR', start_day: '2026-10-05', end_day: '2026-10-15' }, gb = { id: 2, country: 'GB', start_day: '2026-10-16', end_day: '2026-10-18' };
  const R = (day, description, currency, account, usd = 10) => ({ day, description, category: 'Taxi', usd, amount: usd, currency, account });
  const spend = mpTripsSpend([fr, gb], [R('2026-10-10', 'Uber', 'EUR', 'Revolut'), R('2026-10-12', 'Cafe', 'EUR', 'Revolut'),
    R('2026-10-16', 'Bolt', 'EUR', 'Revolut'), R('2026-10-17', 'Pret', 'GBP', 'Revolut'), R('2026-10-17', 'Tube', 'GBP', 'Revolut'),
    R('2026-10-16', 'Raif card', 'EUR', 'Raiffeisen'), R('2026-10-17', 'Raif pub', 'EUR', 'Raiffeisen')]);
  assert.deepEqual(plain(spend.get(1)).map(r => r.description), ['Uber', 'Cafe', 'Bolt']);
  assert.deepEqual(plain(spend.get(2)).map(r => r.description), ['Pret', 'Tube', 'Raif card', 'Raif pub']);
});
check('the way to the airport at home: the trip that begins that day or the next; any other day or ride, no trip\'s', () => {
  const gb = { id: 1, title: 'United Kingdom', country: 'GB', start_day: '2026-12-17', end_day: '2026-12-30' };
  const R = (day, toAirport) => ({ day, description: `ride ${day} ${toAirport}`, category: 'Public transport', usd: 1, amount: 1, currency: 'GEL', placeCountry: 'GE', toAirport });
  const spend = mpTripsSpend([gb], [R('2026-12-17', true), R('2026-12-17', false), R('2026-12-16', true), R('2026-12-15', true), R('2026-12-20', true)],
    [{ start_day: '2026-10-19', end_day: null, place: 'Georgia' }]);
  assert.deepEqual(plain(spend.get(1)).map(r => r.description).sort(), ['ride 2026-12-16 true', 'ride 2026-12-17 true']);
});
check("cash taken out at a TBC machine at home on the day of the flight: its fee and exchange are no trip's; pounds bought for a payment there are", () => {
  const gb = { id: 1, title: 'United Kingdom', country: 'GB', start_day: '2026-12-17', end_day: '2026-12-30' };
  const R = (day, description, currency, account = 'TBC Bank') => ({ day, description, category: 'Fees', usd: 1, amount: 1, currency, account });
  const spend = mpTripsSpend([gb], [
    R('2026-12-17', 'ATM CASH wallet (Cardless withdrawal commision) - ATM TBC-162 (VERA 2), Dec 17 2026 12:00AM, VISA', 'USD'),
    R('2026-12-17', 'Lost on the exchange: Currency exchange (1 USD = 2.5895 GEL) -> 400 USD', 'GEL'),
    R('2026-12-18', 'Lost on the exchange: Currency exchange -> 2.4 USD', 'GEL'),
    R('2026-12-21', 'Lost on the exchange: Currency exchange -> 4.9 GBP', 'GEL'),
    R('2026-12-21', 'Lost on the exchange: Exchanged to TRY -> 250.00 TRY', 'EUR', 'Revolut')],
    [{ start_day: '2026-10-19', end_day: null, place: 'Georgia' }]);
  assert.deepEqual(plain(spend.get(1)).map(r => r.description.split('-> ')[1]), ['4.9 GBP', '250.00 TRY']);
});
check('the ride from home to the airport and back: shared by all the trips of the journey, by the flights', () => {
  const T = (id, country, start_day, end_day) => ({ id, title: country, country, start_day, end_day });
  const trips = [T(9, 'HU', '2026-05-01', '2026-05-04'), T(1, 'GR', '2026-10-03', '2026-10-04'), T(2, 'FR', '2026-10-05', '2026-10-15'), T(3, 'LU', '2026-10-13', '2026-10-13'), T(4, 'GB', '2026-10-16', '2026-10-18')];
  const F = (day, from, to, out, inn) => ({ day, from, to, out: Date.parse(out), in: Date.parse(inn) });
  const flights = [F('2026-04-30', 'CY', 'HU', '2026-04-30T20:40Z', '2026-04-30T23:50Z'), F('2026-10-03', 'CY', 'GR', '2026-10-03T03:20Z', '2026-10-03T05:15Z'),
    F('2026-10-18', 'GB', 'CY', '2026-10-18T17:05Z', '2026-10-18T21:40Z'), F('2026-10-19', 'CY', 'GE', '2026-10-19T20:55Z', '2026-10-19T22:45Z')];
  const R = (id, paid_at, description = 'Bolt', currency = 'EUR', category = 'Taxi') => ({ external_source: 'r', external_id: id, day: paid_at.slice(0, 10), paid_at, description, category, usd: 8, amount: 8, currency, account: 'Revolut' });
  const spend = mpTripsSpend(trips, [R('shuttle out', '2026-04-30T18:46Z', 'Kapnos Airport Shuttle'), R('ahead', '2026-10-02T13:00Z', 'Bumblebee Transfers'), R('out', '2026-10-03T01:21Z'),
    R('shuttle', '2026-10-19T02:37Z', 'Kapnos Airport Shuttle', 'EUR', 'Public transport'), R('home', '2026-10-19T03:50Z'), R('moving', '2026-10-19T19:00Z'), R('shop', '2026-10-19T03:00Z', 'Shop', 'EUR', 'Groceries'),
    R('london', '2026-10-18T14:00Z', 'Uber', 'GBP'), R('tfl', '2026-10-19T04:34Z', 'Transport for London', 'EUR', 'Public transport')],
    [{ start_day: '2025-06-16', end_day: '2026-10-18', place: 'Cyprus' }, { start_day: '2026-10-19', end_day: null, place: 'Georgia' }], new Map(), new Map(), flights);
  const got = id => plain(spend.get(id)).map(r => `${r.external_id} ${r.usd}`).sort();
  assert.deepEqual(got(9), ['shuttle out 8']);
  for (const id of [1, 2, 3]) assert.deepEqual(got(id), ['ahead 2', 'home 2', 'out 2', 'shuttle 2']);
  assert.deepEqual(got(4), ['ahead 2', 'home 2', 'london 8', 'out 2', 'shuttle 2', 'tfl 8']);
});
check('paid at home after the flight back: no trip\'s, though it is its last day', () => {
  const gb = { id: 1, title: 'United Kingdom', country: 'GB', start_day: '2026-04-04', end_day: '2026-04-14' }, ru = { id: 2, title: 'Russia', country: 'RU', start_day: '2026-04-15', end_day: '2026-04-20' };
  const F = (day, from, to, out, inn) => ({ day, from, to, out: Date.parse(out), in: Date.parse(inn) });
  const flights = [F('2026-04-04', 'CY', 'GB', '2026-04-04T03:40Z', '2026-04-04T08:45Z'), F('2026-04-14', 'GB', 'GB', '2026-04-14T05:00Z', '2026-04-14T06:20Z'),
    F('2026-04-14', 'GB', 'CY', '2026-04-14T11:55Z', '2026-04-14T16:40Z'), F('2026-04-15', 'CY', 'RU', '2026-04-15T06:00Z', '2026-04-15T10:00Z')];
  const R = (id, paid_at, category = 'Groceries', currency = 'EUR') => ({ external_source: 'r', external_id: id, day: paid_at.slice(0, 10), paid_at, description: id, category, usd: 8, amount: 8, currency, account: 'Revolut' });
  const spend = mpTripsSpend([gb, ru], [R('before', '2026-04-14T09:00Z'), R('Berezka', '2026-04-14T20:53Z'), R('taxi', '2026-04-14T19:00Z', 'Taxi'), R('pounds', '2026-04-14T20:00Z', 'Groceries', 'GBP'),
    R('ticket', '2026-04-14T21:00Z', 'Flights'), R('next', '2026-04-15T07:00Z')], [{ start_day: '2025-06-16', end_day: null, place: 'Cyprus' }], new Map(), new Map(), flights);
  const got = id => plain(spend.get(id)).map(r => r.external_id).sort();
  assert.ok(![...got(1), ...got(2)].includes('Berezka'));
  for (const id of ['before', 'pounds', 'taxi']) assert.ok(got(1).includes(id), id);
  assert.ok(got(2).includes('next'));
});
check("London transport charged one or two days after departure stays with the UK trip", () => {
  const gb = { id: 1, title: 'United Kingdom', country: 'GB', start_day: '2025-12-23', end_day: '2025-12-28' }, ru = { id: 2, title: 'Russia', country: 'RU', start_day: '2025-12-29', end_day: '2026-01-11' };
  const R = (day, description, category = 'Public transport') => ({ day, description, category, usd: 1, amount: 1, currency: 'EUR', account: 'Revolut' });
  const spend = mpTripsSpend([gb, ru], [R('2025-12-24', 'Transport for London'), R('2025-12-29', 'Transport for London'), R('2025-12-29', 'Lost on the exchange: Transport for London -> 2.00 GBP', 'Fees'),
    R('2025-12-29', 'Metro'), R('2025-12-30', 'Tfl Travel Charge')], [{ start_day: '2025-06-16', end_day: null, place: 'Cyprus' }]);
  assert.equal(spend.get(1).length, 4);
  assert.deepEqual(plain(spend.get(2)).map(r => r.description), ['Metro']);
});
check('TfL retries stay in London, respect manual moves and never fall through to Russia', () => {
  const gb = { id: 243, country: 'GB', start_day: '2026-12-17', end_day: '2026-12-30' };
  const ru = { id: 244, country: 'RU', start_day: '2026-12-31', end_day: '2027-01-10' };
  const fare = { day: '2027-01-01', external_source: 'revolut_csv', external_id: 'fare', description: 'PENDING: Tfl Unpaid Fares',
    category: 'Public transport', account: 'Revolut', currency: 'GBP', amount: 20.15, usd: 25.54 };
  const spend = mpTripsSpend([gb, ru], [fare, {...fare, external_id:'late', day:'2027-01-08'},
    {...fare, external_id:'manual'}, {...fare, external_id:'other', description:'Metro', currency:'RUB'}],
    [], new Map([['revolut_csv|manual',244]]));
  assert.deepEqual(plain(spend.get(243)).map(x=>x.amount), [20.15]);
  assert.deepEqual(plain(spend.get(244)).map(x=>x.external_id), ['manual','other']);
  const stays = [{city:'London',start_day:'2026-12-17',end_day:'2026-12-28'}, {city:'Oxford',start_day:'2026-12-29',end_day:'2026-12-30'}];
  assert.deepEqual(plain(mpTripCitySplit(gb, spend.get(243), stays)).map(x=>x.rows.length), [1,0]);
});
check("a bank's or a broker's own fee is no trip's, unless put in by hand; a loss on the exchange is", () => {
  const gb = { id: 1, title: 'United Kingdom', country: 'GB', start_day: '2026-12-17', end_day: '2026-12-30' };
  const R = (external_id, description, currency = 'RUB') => ({ day: '2026-12-24', description, category: 'Fees', usd: 1, amount: 1, currency, account: 'Alfa', external_source: 'a', external_id });
  const spend = mpTripsSpend([gb], [R('1', 'Комиссия по сделке 18582711310: по сделке с ПАО Банк ВТБ'), R('2', 'IBU-Maintenance Fees'), R('3', 'Transfer fee'),
    R('4', 'Lost on the exchange: Сделка: Конвертация валюты 1100.04 EUR → 1281.15 USD'), R('5', 'Lost on the exchange: Exchanged to GBP -> 420.12 GBP', 'EUR')],
    [], new Map([['a|3', 1]]));
  assert.deepEqual(plain(spend.get(1)).map(r => r.external_id).sort(), ['3', '5']);
});
check("paid at home (the life period's country) on a trip's last day: no trip's", () => {
  const gb = { id: 1, country: 'GB', start_day: '2019-01-07', end_day: '2019-01-07' };
  const R = (description, category) => ({ day: '2019-01-07', description, category, usd: 10, amount: 10, currency: 'EUR', account: 'T-Bank' });
  const spend = mpTripsSpend([gb], [R('HAMLEYS OF LONDON HEATHROW T4 GBR', 'Gifts'), R('Payment in YANDEX.EDA MOSKVA RUS', 'Food delivery')],
    [{ start_day: '2018-06-01', end_day: '2020-09-30', place: 'Moscow' }]);
  assert.deepEqual(plain(spend.get(1)).map(r => r.category), ['Gifts']);
});
check('a walk into the north of Cyprus, living in the south: only the lira paid on its day is the trip\'s', () => {
  const north = { id: 1, title: 'Northern Cyprus', country: 'CY', start_day: '2025-06-23', end_day: '2025-06-23' };
  const gb = { id: 2, title: 'United Kingdom', country: 'GB', start_day: '2025-07-20', end_day: '2025-07-25' };
  const R = (day, description, category, currency, account) => ({ day, description, category, usd: 10, amount: 10, currency, account });
  const spend = mpTripsSpend([north, gb], [R('2025-06-23', 'POS ALISVERIS TUFFS BEACH BAR', 'Restaurants & cafés', 'TRY', 'Ziraat Bank'),
    R('2025-06-23', 'KATHODON CYP NICOSIA', 'Restaurants & cafés', 'EUR', 'Raiffeisen'),
    R('2025-06-23', 'Lost on the exchange: EUR100 -> 4433.90 TRY', 'Fees', 'EUR', 'Ziraat Bank'),
    R('2025-06-10', 'WIZZ AIR CYP LARNACA', 'Flights', 'EUR', 'Raiffeisen')],
    [{ start_day: '2025-06-16', end_day: null, place: 'Cyprus' }]);
  assert.deepEqual(plain(spend.get(1)).map(r => r.description), ['POS ALISVERIS TUFFS BEACH BAR']);
});
check('an expense put in a trip by hand goes there, whatever the rules say', () => {
  const a = { id: 1, country: 'GB', start_day: '2018-12-26', end_day: '2018-12-26' }, b = { id: 2, country: 'GB', start_day: '2019-01-07', end_day: '2019-01-07' };
  const R = (external_id, description) => ({ day: '2019-01-07', description, category: 'Gifts', usd: 10, amount: 10, currency: 'EUR', external_source: 't', external_id });
  const spend = mpTripsSpend([a, b], [R('x1', 'HAMLEYS GBR'), R('x2', 'Coffee GBR')], [], new Map([['t|x1', 1]]));
  assert.deepEqual(plain(spend.get(1)).map(r => r.description), ['HAMLEYS GBR']);
  assert.deepEqual(plain(spend.get(2)).map(r => r.description), ['Coffee GBR']);
});
check('a ticket is the trip its flight lands in, else the one it takes off from -- not the next trip after it was bought', () => {
  const gr = { id: 1, country: 'GR', start_day: '2026-10-03', end_day: '2026-10-04' }, fr = { id: 2, country: 'FR', start_day: '2026-10-05', end_day: '2026-10-15' },
    gb = { id: 3, country: 'GB', start_day: '2026-10-16', end_day: '2026-10-18' }, mk = { id: 4, country: 'MK', start_day: '2026-10-19', end_day: '2026-10-19' },
    ph = { id: 6, country: 'PH', start_day: '2026-10-20', end_day: '2026-10-20' }, mo = { id: 7, country: 'MO', start_day: '2026-10-20', end_day: '2026-10-21' };
  const R = (external_id, currency) => ({ day: '2026-09-01', description: 'wizzair.com*Budapest', category: 'Flights', usd: 50, amount: 50, currency, account: 'Revolut', external_source: 'r', external_id });
  const legs = new Map([['r|ath', [{ day: '2026-10-03', trip_id: null, from: 'CY', to: 'GR' }]],
    ['r|home', [{ day: '2026-10-18', trip_id: null, from: 'GB', to: 'CY' }]],
    ['r|eurostar', [{ day: '2026-10-16', trip_id: 3, shared_trip_id: 2, from: null, to: null }]],
    ['r|both', [{ day: '2026-10-05', trip_id: null, from: 'GR', to: 'FR' }, { day: '2026-10-18', trip_id: null, from: 'GB', to: 'CY' }]],
    // a flight in the country lived in, no trip's: not Greece's by the tickets-ahead rule either
    ['r|domestic', [{ day: '2026-09-20', trip_id: null, from: 'CY', to: 'CY' }]],
    // a train, no countries: the trip it's on the day of, not the one starting the day after
    ['r|train', [{ day: '2026-10-15', trip_id: null, from: null, to: null }]],
    // London - Istanbul - Skopje the day after the UK: the UK's and North Macedonia's by half
    ['r|skopje', [{ day: '2026-10-19', trip_id: null, from: 'GB', to: 'TR' }, { day: '2026-10-19', trip_id: null, from: 'TR', to: 'MK' }]],
    // Skopje - Manila - Macau, out into Manila (a trip there): the three trips' by a third
    ['r|macau', [{ day: '2026-10-20', trip_id: null, from: 'MK', to: 'PH' }, { day: '2026-10-20', trip_id: null, from: 'PH', to: 'MO' }]]]);
  const spend = mpTripsSpend([gr, fr, gb, mk, ph, mo], [R('ath', 'EUR'), R('home', 'GBP'), R('eurostar', 'USD'), R('both', 'USD'), R('other', 'EUR'),
    R('domestic', 'EUR'), R('train', 'EUR'), R('skopje', 'GBP'), R('macau', 'EUR')], [{ start_day: '2026-01-01', end_day: null, place: 'Cyprus' }], new Map(), legs);
  const third = 50 / 3;
  // Athens - Paris on the 5th: Greece's (left the day after it), France's; its way home: the UK's
  assert.deepEqual(plain(spend.get(1)).map(r => [r.external_id, r.usd]), [['ath', 50], ['both', third], ['other', 50]]);
  assert.deepEqual(plain(spend.get(2)).map(r => [r.external_id, r.usd]), [['eurostar', 25], ['both', third], ['train', 50]]);
  assert.deepEqual(plain(spend.get(3)).map(r => [r.external_id, r.usd]), [['home', 50], ['eurostar', 25], ['both', third], ['skopje', 25]]);
  assert.deepEqual(plain(spend.get(4)).map(r => [r.external_id, r.usd]), [['skopje', 25], ['macau', third]]);
  assert.deepEqual(plain(spend.get(6)).map(r => [r.external_id, r.usd]), [['macau', third]]);
  assert.deepEqual(plain(spend.get(7)).map(r => [r.external_id, r.usd]), [['macau', third]]);
});
check('a hotel is the trip of its country over its nights, not the next one after it was paid; of no trip, none\'s', () => {
  const gr = { id: 1, country: 'GR', start_day: '2026-10-03', end_day: '2026-10-04' }, fr = { id: 2, country: 'FR', start_day: '2026-10-05', end_day: '2026-10-15' };
  const R = (external_id, day = '2026-09-29') => ({ day, description: 'Booking.com', category: 'Hotels', usd: 50, amount: 50, currency: 'EUR', account: 'Revolut', external_source: 'r', external_id });
  const stay = (check_in, check_out, country, city, trip_id = null) => [ctx.mpTripStayLeg({ check_in, check_out, country, city, trip_id })];
  const legs = new Map([['r|athens', stay('2026-10-03', '2026-10-05', 'GR', 'Athens')], ['r|paris', stay('2026-10-06', '2026-10-11', 'FR', 'Paris')],
    ['r|rochelle', stay('2026-10-11', '2026-10-12', 'FR', 'La Rochelle')], ['r|israel', stay('2026-10-01', '2026-10-04', 'IL', 'Jerusalem')], ['r|hand', stay('2026-08-01', '2026-08-02', 'IT', 'Rome', 1)]]);
  const spend = mpTripsSpend([gr, fr], [R('athens'), R('paris'), R('rochelle'), R('israel'), R('hand'), R('unknown')], [], new Map(), legs);
  assert.deepEqual(plain(spend.get(1)).map(r => r.external_id), ['athens', 'hand', 'unknown']);
  assert.deepEqual(plain(spend.get(2)).map(r => r.external_id), ['paris', 'rochelle']);
  // by cities: each its own city's, though paid before the trip
  const cities = [{ city: 'Paris', start_day: '2026-10-05', end_day: '2026-10-11' }, { city: 'La Rochelle', start_day: '2026-10-11', end_day: '2026-10-12' }];
  assert.deepEqual(plain(ctx.mpTripCitySplit(fr, spend.get(2), cities)).map(x => [x.stay.city, x.rows.map(r => r.external_id)]), [['Paris', ['paris']], ['La Rochelle', ['rochelle']]]);
});
check('a visa is shared by the trips there up to the next one, by their days; its photos go with it', () => {
  const trip = (id, country, start_day, end_day) => ({ id, country, start_day, end_day });
  const trips = [trip(1, 'GB', '2025-10-18', '2025-10-25'), trip(2, 'GB', '2025-12-23', '2025-12-28'),
    trip(3, 'GB', '2026-04-04', '2026-04-14'), trip(4, 'HU', '2026-05-01', '2026-05-04'),
    trip(5, 'FR', '2026-10-05', '2026-10-15'), trip(6, 'LU', '2026-10-13', '2026-10-13'), trip(7, 'GB', '2026-10-16', '2026-10-18'),
    trip(8, 'KH', '2024-03-03', '2024-03-04')];
  const V = (id, day, description, usd, note = null) => ({ id, day, description, usd, amount: usd, currency: 'USD', category: 'Visas', note });
  const spend = mpTripsSpend(trips, [V(1, '2025-09-01', 'UK Visas and Immigration', 180), V(2, '2025-09-01', 'VFS Global', 108),
    V(3, '2026-04-20', 'UK Visas and Immigration', 712), V(4, '2025-12-04', 'Fotopixbox', 17, 'Фото на визу'),
    V(5, '2025-12-05', 'Embassy Of France', 105), V(6, '2026-03-18', 'Sent money', 199, 'Помощнику по визе в Венгрию'),
    V(7, '2026-09-08', 'Embassy Of France', 105), V(8, '2024-03-02', 'Visa on arrival in cash: Cambodia', 30),
    V(9, '2026-02-16', 'Misrad Hapnim', 8, 'Заплатил, но поездки не было')]);
  const usd = id => Math.round(spend.get(id).reduce((s, r) => s + r.usd, 0));
  // by the days there: 8, 6 and 11 of the UK's 25; Luxembourg's day in France its own, France 10 of 11
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(usd), [92, 69, 127, 199, 95, 10, 712, 30]);
  assert.equal(spend.get(1)[0].part, '8 of 25 days');
  assert.equal(spend.get(6)[0].part, '1 of 11 days');
  assert.deepEqual(plain(spend.visasLeft).map(r => r.id), [9, 4, 5]);
});
check('a US visa shares into a UK trip on the way, one with no UK visa of its own', () => {
  const trip = (id, country, start_day, end_day) => ({ id, country, start_day, end_day });
  const trips = [trip(1, 'GB', '2018-12-24', '2018-12-25'), trip(2, 'US', '2018-12-25', '2018-12-28'),
    trip(3, 'GB', '2019-03-01', '2019-03-03'), trip(4, 'GB', '2019-06-01', '2019-06-01'), trip(5, 'US', '2019-06-02', '2019-06-05')];
  const V = (id, day, description, usd) => ({ id, day, description, usd, amount: usd, currency: 'USD', category: 'Visas', note: null });
  const spend = mpTripsSpend(trips, [V(1, '2018-02-25', 'US VISA/2 MOSKVA', 160), V(2, '2019-05-01', 'UK Visas and Immigration', 100)]);
  const usd = id => Math.round((spend.get(id) || []).filter(r => r.id === 1).reduce((s, r) => s + r.usd, 0));
  // London 2 days (the 25th the shorter trip's), 3 in the US in 2018, 4 in 2019: of 9; June's London had its own UK visa
  assert.deepEqual([1, 2, 3, 4, 5].map(usd), [36, 53, 0, 0, 71]);
});
check("routes: a flight where there was one, the city's way else; a day out there and back; home between trips", () => {
  const t = (id, country, start_day, end_day, transport) => ({ id, country, start_day, end_day, transport, hidden: false });
  const c = (id, trip_id, city, country, lat, lng, start_day, end_day, transport = null) => ({ id, trip_id, city, country, lat, lng, start_day, end_day, transport });
  const trips = [t(1, 'IT', '2019-09-28', '2019-10-05', ['plane', 'train']), t(2, 'VA', '2019-09-29', '2019-09-29', ['walk']),
    t(3, 'CY', '2025-06-27', '2025-06-27', ['walk']), t(4, 'CY', '2025-06-28', '2025-06-29', ['bus'])];
  const cities = [c(1, 1, 'Rome', 'IT', 41.9, 12.5, '2019-09-28', '2019-10-02'), c(2, 1, 'Florence', 'IT', 43.77, 11.25, '2019-10-02', '2019-10-05', ['train', 'plane']),
    c(3, 2, 'Vatican City', 'VA', 41.903, 12.453, '2019-09-29', '2019-09-29', ['walk']),
    c(4, 3, 'North Nicosia', 'CY', 35.19, 33.36, '2025-06-27', '2025-06-27', ['walk']), c(5, 4, 'Limassol', 'CY', 34.68, 33.04, '2025-06-28', '2025-06-29', ['bus'])];
  const periods = [{ start_day: '2019-01-01', end_day: '2019-12-31', place: 'Moscow' }, { start_day: '2025-06-01', end_day: '2026-10-18', place: 'Cyprus' }];
  const flights = [{ day: '2019-09-28', from: { name: 'Moscow', lat: 55.97, lng: 37.41 }, to: { name: 'Rome', lat: 41.8, lng: 12.25 } },
    { day: '2019-10-05', from: { name: 'Florence', lat: 43.81, lng: 11.2 }, to: { name: 'Moscow', lat: 55.97, lng: 37.41 } }];
  const r = mpTripRoutes(trips, cities, flights, periods);
  const ways = plain(r.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`);
  // on foot not drawn (the Vatican, North Nicosia)
  assert.deepEqual(ways, ['train Rome - Florence', 'bus Nicosia - Limassol', 'bus Limassol - Nicosia']);
  assert.deepEqual(plain(r.flights).map(f => f.trip), [1, 1]);
  // a ticket is a way of its own, and the same way from the cities isn't drawn again
  const st = (name, lat, lng) => ({ name, lat, lng });
  const r2 = mpTripRoutes(trips, cities, flights, periods, [{ day: '2025-06-28', mode: 'bus', from: st('Nicosia', 35.1856, 33.3823), to: st('Limassol', 34.68, 33.04), trip_id: null }]);
  assert.deepEqual(plain(r2.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name} ${x.trip}`),
    ['bus Nicosia - Limassol 4', 'train Rome - Florence 1', 'bus Limassol - Nicosia 4']);
});
check('routes: the cities inside a longer one in turn, then back to it; a one-day city a day out', () => {
  const t = (id, country, start_day, end_day, transport) => ({ id, country, start_day, end_day, transport, hidden: false });
  const c = (id, city, lat, lng, start_day, end_day) => ({ id, trip_id: 1, city, country: 'IT', lat, lng, start_day, end_day, transport: ['train'] });
  const cities = [c(1, 'Rome', 41.9, 12.5, '2019-09-28', '2019-10-05'), c(2, 'Florence', 43.77, 11.25, '2019-10-01', '2019-10-02'),
    c(3, 'Pisa', 43.72, 10.4, '2019-10-02', '2019-10-02'), c(4, 'Venice', 45.44, 12.33, '2019-10-03', '2019-10-04'),
    c(5, 'Vatican City', 41.903, 12.453, '2019-09-29', '2019-09-29')];
  const flights = [{ day: '2019-09-28', from: { name: 'Moscow', lat: 55.97, lng: 37.41 }, to: { name: 'Rome', lat: 41.8, lng: 12.25 } },
    { day: '2019-10-05', from: { name: 'Rome', lat: 41.8, lng: 12.25 }, to: { name: 'Moscow', lat: 55.97, lng: 37.41 } }];
  const r = mpTripRoutes([t(1, 'IT', '2019-09-28', '2019-10-05', ['plane', 'train'])], cities, flights, [{ start_day: '2019-01-01', end_day: '2019-12-31', place: 'Moscow' }]);
  assert.deepEqual(plain(r.ground).map(x => `${x.from.name} - ${x.to.name}`),
    ['Rome - Florence', 'Florence - Venice', 'Venice - Rome', 'Rome - Vatican City', 'Vatican City - Rome', 'Florence - Pisa', 'Pisa - Florence']);
  // two out on one day: one after the other (Paris - Omaha Beach - Mont-Saint-Michel - Paris); no home
  // while moving (Russia left, "Travelling"): no way back drawn
  const f = (id, city, lat, lng, start_day, end_day) => ({ id, trip_id: 2, city, country: 'FR', lat, lng, start_day, end_day, transport: ['bus'] });
  const r2 = mpTripRoutes([t(2, 'FR', '2026-10-05', '2026-10-15', ['train'])], [f(20, 'Paris', 48.86, 2.35, '2026-10-05', '2026-10-15'),
    f(23, 'Omaha Beach', 49.37, -0.87, '2026-10-15', '2026-10-15'), f(255, 'Mont-Saint-Michel', 48.64, -1.51, '2026-10-15', '2026-10-15')], [],
    [{ start_day: '2026-01-01', end_day: '2026-09-30', place: 'Cyprus' }, { start_day: '2026-10-01', end_day: '2026-10-30', place: 'Travelling' }]);
  assert.deepEqual(plain(r2.ground).map(x => `${x.from.name} - ${x.to.name}`), ['Paris - Omaha Beach', 'Omaha Beach - Mont-Saint-Michel', 'Mont-Saint-Michel - Paris']);
  // the next day's too, left by the way the next is reached by: Helsinki, flown to Stockholm, the
  // ferry to Turku, the bus back; Tallinn by ferry a day out of its own
  const h = (id, city, lat, lng, day, transport, end = day) => ({ id, trip_id: 3, city, country: 'FI', lat, lng, start_day: day, end_day: end, transport });
  const r3 = mpTripRoutes([t(3, 'FI', '2015-08-03', '2015-08-08', ['plane'])], [h(26, 'Helsinki', 60.17, 24.94, '2015-08-03', ['plane'], '2015-08-08'),
    h(27, 'Stockholm', 59.33, 18.07, '2015-08-05', ['plane', 'ship']), h(163, 'Turku', 60.45, 22.27, '2015-08-06', ['ship', 'bus']), h(28, 'Tallinn', 59.44, 24.75, '2015-08-07', ['ship'])],
    [{ day: '2015-08-05', from: { name: 'HEL', lat: 60.32, lng: 24.96 }, to: { name: 'ARN', lat: 59.65, lng: 17.92 } }], []);
  assert.deepEqual(plain(r3.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`),
    ['ship Stockholm - Turku', 'bus Turku - Helsinki', 'ship Helsinki - Tallinn', 'ship Tallinn - Helsinki']);
  // the ferries' tickets are the trips' ships, by the same sea way
  const sea = mpTripLegRoutes([{ day: '2015-08-05', mode: 'ferry', from_place: 'Стокгольм (Вяртахамнен)', to_place: 'Турку (порт)', trip_id: 3 },
    { day: '2015-08-07', mode: 'ferry', from_place: 'Хельсинки (Катаянокка)', to_place: 'Таллин (терминал A)', trip_id: 3 }], []).tickets;
  assert.deepEqual(plain(sea).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`), ['ship Stockholm - Turku', 'ship Helsinki - Tallinn']);
  // a city with only the plane put in has no way on the ground, its trip's train not put in its place
  // (Shenzhen by train, then flown from Hong Kong to Shanghai: no train back to Hong Kong)
  const k = (id, trip_id, city, lat, lng, start_day, end_day, transport) => ({ id, trip_id, city, country: 'CN', lat, lng, start_day, end_day, transport });
  const r4 = mpTripRoutes([t(5, 'HK', '2024-03-24', '2024-03-30', ['plane']), t(6, 'CN', '2024-03-30', '2024-03-30', ['train'])],
    [k(126, 5, 'Hong Kong', 22.32, 114.17, '2024-03-24', '2024-03-30', ['plane']), k(127, 6, 'Shenzhen', 22.54, 114.06, '2024-03-30', '2024-03-30', ['train']),
      k(154, 6, 'Shanghai', 31.23, 121.47, '2024-03-30', '2024-03-30', ['plane'])],
    [{ day: '2024-03-30', from: { name: 'HKG', lat: 22.31, lng: 113.92 }, to: { name: 'PVG', lat: 31.14, lng: 121.81 } }], []);
  assert.deepEqual(plain(r4.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`), ['train Hong Kong - Shenzhen']);
  // the last city a day out from the one before (Innopolis from Kazan): there and back, home from Kazan
  const z = (id, city, lat, lng, transport) => ({ id, trip_id: 7, city, country: 'RU', lat, lng, start_day: '2015-07-04', end_day: '2015-07-04', transport });
  const r5 = mpTripRoutes([t(7, 'RU', '2015-07-04', '2015-07-04', ['train'])], [z(190, 'Kazan', 55.79, 49.12, ['train']), z(201, 'Innopolis', 55.75, 48.74, ['car'])], [], []);
  assert.deepEqual(plain(r5.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`),
    ['train Nizhny Novgorod - Kazan', 'train Kazan - Nizhny Novgorod', 'car Kazan - Innopolis', 'car Innopolis - Kazan']);
  // on the way in and out through other cities: Moscow, Saint Petersburg, the bus to Helsinki; the bus
  // back to Saint Petersburg on the last day, the train home
  const w = (id, city, lat, lng, start_day, end_day, transport) => ({ id, trip_id: 8, city, country: city === 'Helsinki' ? 'FI' : 'RU', lat, lng, start_day, end_day, transport });
  const r6 = mpTripRoutes([t(8, 'FI', '2015-08-03', '2015-08-08', ['plane'])], [w(26, 'Helsinki', 60.17, 24.94, '2015-08-03', '2015-08-08', ['bus', 'plane']),
    w(256, 'Moscow', 55.76, 37.62, '2015-08-03', '2015-08-03', ['train']), w(257, 'Saint Petersburg', 59.93, 30.34, '2015-08-03', '2015-08-03', ['train', 'bus']),
    w(258, 'Saint Petersburg', 59.93, 30.34, '2015-08-08', '2015-08-08', ['bus', 'train'])], [], []);
  assert.deepEqual(plain(r6.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`),
    ['train Nizhny Novgorod - Moscow', 'train Moscow - Saint Petersburg', 'bus Saint Petersburg - Helsinki', 'bus Helsinki - Saint Petersburg', 'train Saint Petersburg - Nizhny Novgorod']);
  // the train from Nizhny to Moscow the day before, flown from Vnukovo to Munich; flown back from
  // Bratislava to Vnukovo, Nizhny's airport: no bus from Nizhny to Munich, none from Bratislava home
  const m = (id, trip_id, city, country, lat, lng, start_day, end_day) => ({ id, trip_id, city, country, lat, lng, start_day, end_day, transport: null });
  const r7 = mpTripRoutes([t(90, 'DE', '2017-12-16', '2017-12-18', ['plane', 'bus']), t(96, 'SK', '2017-12-19', '2017-12-20', ['plane', 'bus'])],
    [m(47, 90, 'Munich', 'DE', 48.14, 11.58, '2017-12-16', '2017-12-18'), m(49, 96, 'Bratislava', 'SK', 48.15, 17.11, '2017-12-19', '2017-12-20')],
    [{ day: '2017-12-16', from: { name: 'VKO', lat: 55.59, lng: 37.26 }, to: { name: 'MUC', lat: 48.35, lng: 11.79 } },
      { day: '2017-12-20', from: { name: 'BTS', lat: 48.17, lng: 17.21 }, to: { name: 'VKO', lat: 55.59, lng: 37.26 } }], [],
    [{ day: '2017-12-15', mode: 'train', from: { name: 'Nizhny Novgorod', lat: 56.30, lng: 43.94 }, to: { name: 'Moscow', lat: 55.76, lng: 37.62 }, trip_id: null }]);
  assert.deepEqual(plain(r7.ground).filter(x => !x.ticket).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`), ['bus Munich - Bratislava']);
  // a one-day city on the last day of one in another trip, its trip going on: on the way (Amsterdam -
  // Essen - Munich), not a day out from Amsterdam
  const r8 = mpTripRoutes([t(93, 'NL', '2017-12-24', '2017-12-27', ['bus']), t(94, 'DE', '2017-12-27', '2018-01-01', ['bus', 'train'])],
    [m(149, 93, 'Amsterdam', 'NL', 52.37, 4.90, '2017-12-24', '2017-12-27'), { ...m(194, 94, 'Essen', 'DE', 51.46, 7.01, '2017-12-27', '2017-12-27'), transport: ['bus'] },
      { ...m(150, 94, 'Munich', 'DE', 48.14, 11.58, '2017-12-28', '2018-01-01'), transport: ['bus', 'train'] }], [], []);
  assert.deepEqual(plain(r8.ground).filter(x => ![x.from.name, x.to.name].some(c => ['Nizhny Novgorod', 'Moscow'].includes(c))).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`),
    ['bus Amsterdam - Essen', 'bus Essen - Munich']);
  // ... and the Zollverein mine out of Essen by train that day, there and back, the bus on from Essen
  const r8z = mpTripRoutes([t(93, 'NL', '2017-12-24', '2017-12-27', ['bus']), t(94, 'DE', '2017-12-27', '2018-01-01', ['bus', 'train'])],
    [m(149, 93, 'Amsterdam', 'NL', 52.37, 4.90, '2017-12-24', '2017-12-27'), { ...m(194, 94, 'Essen', 'DE', 51.4556, 7.0116, '2017-12-27', '2017-12-27'), transport: ['bus'] },
      { ...m(400, 94, 'Zollverein', 'DE', 51.4863, 7.0447, '2017-12-27', '2017-12-27'), transport: ['train'] },
      { ...m(150, 94, 'Munich', 'DE', 48.14, 11.58, '2017-12-28', '2018-01-01'), transport: ['bus', 'train'] }], [], []);
  assert.deepEqual(plain(r8z.ground).filter(x => ![x.from.name, x.to.name].some(c => ['Nizhny Novgorod', 'Moscow'].includes(c))).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`),
    ['bus Amsterdam - Essen', 'bus Essen - Munich', 'train Essen - Zollverein', 'train Zollverein - Essen']);
  // the tickets and the ways between them: the train Arkhangelsk - Yaroslavl, the bus to Ivanovo the same
  // day, a lift home (BlaBlaCar, Apr 2016), no bus beside it
  const rIv = mpTripRoutes([t(184, 'RU', '2016-03-26', '2016-04-03', ['train', 'bus', 'car'])],
    [{ ...m(261, 184, 'Moscow', 'RU', 55.7558, 37.6173, '2016-03-26', '2016-03-26'), transport: ['train'] },
      { ...m(182, 184, 'Arkhangelsk', 'RU', 64.5401, 40.5433, '2016-03-27', '2016-04-02'), transport: ['train'] },
      { ...m(184, 184, 'Yaroslavl', 'RU', 57.6261, 39.8845, '2016-04-03', '2016-04-03'), transport: ['train'] },
      { ...m(262, 184, 'Ivanovo', 'RU', 57.0004, 40.9739, '2016-04-03', '2016-04-03'), transport: ['bus', 'car'] }], [], [],
    mpTripLegRoutes([{ day: '2016-03-26', mode: 'train', from_place: 'Москва Ярославская', to_place: 'Архангельск Город', trip_id: 184 },
      { day: '2016-04-02', mode: 'train', from_place: 'Архангельск Город', to_place: 'Ярославль-Главный', trip_id: 184 },
      { day: '2016-04-03', mode: 'car', from_place: 'Иваново', to_place: 'Нижний Новгород', trip_id: 184 }], []).tickets);
  assert.deepEqual(plain(rIv.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`).sort(),
    ['bus Yaroslavl - Ivanovo', 'car Ivanovo - Nizhny Novgorod', 'train Arkhangelsk - Yaroslavl', 'train Moscow - Arkhangelsk', 'train Nizhny Novgorod - Moscow']);
  // abroad by bus from Nizhny: the train to Moscow, the bus from there (Riga 2017); flown back to
  // Moscow, nothing drawn home
  const r9 = mpTripRoutes([t(89, 'LV', '2017-03-13', '2017-03-15', ['bus'])], [m(44, 89, 'Riga', 'LV', 56.95, 24.11, '2017-03-13', '2017-03-15')], [], []);
  assert.deepEqual(plain(r9.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`),
    ['train Nizhny Novgorod - Moscow', 'bus Moscow - Riga', 'bus Riga - Moscow', 'train Moscow - Nizhny Novgorod']);
  // flown home the evening before the last day (New York until 7 Jan, JFK - LHR 6 Jan, LHR - SVO 7 Jan):
  // no bus from New York to Moscow
  const ny = mpTripRoutes([t(100, 'US', '2019-01-06', '2019-01-07', ['plane', 'bus'])], [{ ...m(99, 100, 'New York', 'US', 40.71, -74.01, '2019-01-06', '2019-01-07'), transport: ['bus', 'plane'] }],
    [{ day: '2019-01-06', from: { code: 'JFK', name: 'JFK', lat: 40.64, lng: -73.78 }, to: { code: 'LHR', name: 'LHR', lat: 51.47, lng: -0.45 } },
      { day: '2019-01-07', from: { code: 'LHR', name: 'LHR', lat: 51.47, lng: -0.45 }, to: { code: 'SVO', name: 'SVO', lat: 55.98, lng: 37.39 } }],
    [{ place: 'Moscow', start_day: '2018-06-01', end_day: '2020-09-30' }]);
  assert.deepEqual(plain(ny.ground).filter(x => x.to.name === 'Moscow'), []);
  // a day in the country lived in on the last day of a trip abroad is home, not a day out (Larnaca,
  // flown from Tirana)
  const la = mpTripRoutes([t(161, 'AL', '2025-10-27', '2025-10-28', ['plane', 'bus']), t(204, 'CY', '2025-10-28', '2025-10-28', ['bus'])],
    [m(1, 161, 'Tirana', 'AL', 41.33, 19.82, '2025-10-27', '2025-10-28'), m(2, 204, 'Larnaca', 'CY', 34.92, 33.63, '2025-10-28', '2025-10-28')],
    [{ day: '2025-10-28', from: { code: 'TIA', name: 'TIA', lat: 41.41, lng: 19.72 }, to: { code: 'LCA', name: 'LCA', lat: 34.88, lng: 33.62 } }],
    [{ place: 'Cyprus', start_day: '2025-06-16', end_day: '2026-10-18' }]);
  assert.ok(!plain(la.ground).some(x => [x.from.name, x.to.name].includes('Tirana') && [x.from.name, x.to.name].includes('Larnaca')));
  // to Montenegro from Novi Sad: the train through Belgrade to Podgorica, the bus to Budva; back the same
  const bu = mpTripRoutes([t(149, 'ME', '2024-06-11', '2024-06-15', ['train'])], [m(130, 149, 'Budva', 'ME', 42.29, 18.84, '2024-06-11', '2024-06-15')], [],
    [{ place: 'Novi Sad', start_day: '2023-05-01', end_day: '2025-05-31' }]);
  assert.deepEqual(plain(bu.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`),
    ['train Novi Sad - Belgrade', 'train Belgrade - Podgorica', 'bus Podgorica - Budva', 'bus Budva - Podgorica', 'train Podgorica - Belgrade', 'train Belgrade - Novi Sad']);
  // the train home from Rtishchevo, 200 km off Saratov: Saratov - Rtishchevo by the trip's way, the
  // ticket on, no way of its own from Saratov home
  const sr = mpTripRoutes([t(179, 'RU', '2021-03-10', '2021-03-13', ['plane', 'train'])], [m(174, 179, 'Saratov', 'RU', 51.53, 46.03, '2021-03-10', '2021-03-12')],
    [{ day: '2021-03-10', from: { code: 'GOJ', name: 'GOJ', lat: 56.23, lng: 43.78 }, to: { code: 'GSV', name: 'GSV', lat: 51.71, lng: 46.17 } }],
    [{ place: 'Russia', start_day: '2020-10-01', end_day: '2022-03-03' }],
    [{ day: '2021-03-13', mode: 'train', from: { name: 'Rtishchevo', lat: 52.26, lng: 43.79 }, to: { name: 'Nizhny Novgorod', lat: 56.30, lng: 43.94 }, trip_id: null }]);
  assert.deepEqual(plain(sr.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}${x.ticket ? ' (ticket)' : ''}`),
    ['train Rtishchevo - Nizhny Novgorod (ticket)', 'train Saratov - Rtishchevo']);
  // flown into Izmir from Istanbul (330 km off), the campervan on to Ephesus: not flown to Ephesus
  const iz = mpTripRoutes([t(210, 'TR', '2022-03-06', '2022-03-21', ['plane', 'car'])],
    [{ ...m(230, 210, 'Izmir', 'TR', 38.42, 27.14, '2022-03-06', '2022-03-06'), transport: ['plane', 'car'] }, { ...m(231, 210, 'Ephesus', 'TR', 37.94, 27.34, '2022-03-09', '2022-03-09'), transport: ['car'] }],
    [{ day: '2022-03-06', from: { code: 'IST', name: 'IST', lat: 41.26, lng: 28.74 }, to: { code: 'ADB', name: 'ADB', lat: 38.29, lng: 27.16 } }], []);
  assert.ok(plain(iz.ground).some(x => x.mode === 'car' && x.from.name === 'Izmir' && x.to.name === 'Ephesus'));
  // a ticket with a passenger named is someone else's, not drawn (Nizhny - Saint Petersburg, May 2023)
  const ns = mpTripRoutes([], [], [], [{ place: 'Novi Sad', start_day: '2023-05-01', end_day: '2025-05-31' }],
    [{ day: '2023-05-10', mode: 'train', from: { name: 'Nizhny Novgorod', lat: 56.30, lng: 43.94 }, to: { name: 'Saint Petersburg', lat: 59.93, lng: 30.34 }, trip_id: null, passenger: 'A. B.' }]);
  assert.deepEqual(plain(ns.ground), []);
  // flown into Abu Dhabi and out of it, Dubai between (the bus in, the taxi out): the city's ways to
  // the airport 120 km off
  const du = mpTripRoutes([t(134, 'GE', '2024-01-08', '2024-02-10', ['train']), t(135, 'AE', '2024-02-11', '2024-02-12', ['plane']), t(136, 'IN', '2024-02-13', '2024-02-15', ['plane'])],
    [{ ...m(112, 134, 'Kutaisi', 'GE', 42.27, 42.70, '2024-02-10', '2024-02-10'), transport: ['train', 'plane'] }, { ...m(113, 135, 'Dubai', 'AE', 25.20, 55.27, '2024-02-11', '2024-02-12'), transport: ['bus', 'car'] },
      { ...m(114, 136, 'Mumbai', 'IN', 19.08, 72.88, '2024-02-13', '2024-02-15'), transport: ['plane'] }],
    [{ day: '2024-02-11', from: { code: 'KUT', name: 'Kutaisi', lat: 42.18, lng: 42.48 }, to: { code: 'AUH', name: 'Abu Dhabi', lat: 24.43, lng: 54.65 } },
      { day: '2024-02-13', from: { code: 'AUH', name: 'Abu Dhabi', lat: 24.43, lng: 54.65 }, to: { code: 'BOM', name: 'Mumbai', lat: 19.09, lng: 72.87 } }], []);
  assert.deepEqual(plain(du.ground).filter(x => x.trip === 135).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`), ['bus Abu Dhabi - Dubai', 'car Dubai - Abu Dhabi']);
  // the trip's last day out on the longer city's last day, nearer home: on the way home (Banja Luka -
  // Brcko - Novi Sad), not back to Banja Luka
  const bl = mpTripRoutes([t(150, 'BA', '2024-07-14', '2024-07-21', ['bus'])],
    [{ ...m(131, 150, 'Banja Luka', 'BA', 44.77, 17.19, '2024-07-14', '2024-07-21'), transport: ['bus'] }, { ...m(132, 150, 'Brcko', 'BA', 44.87, 18.81, '2024-07-21', '2024-07-21'), transport: ['bus'] }],
    [], [{ place: 'Novi Sad', start_day: '2023-05-01', end_day: '2025-05-31' }]);
  assert.deepEqual(plain(bl.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`),
    ['bus Novi Sad - Banja Luka', 'bus Banja Luka - Brcko', 'bus Brcko - Belgrade', 'train Belgrade - Novi Sad']);
  // ... flown in from home the same (Larnaca - Abu Dhabi, the bus to Dubai)
  const du2 = mpTripRoutes([t(162, 'AE', '2025-11-22', '2025-11-29', ['plane'])], [{ ...m(8, 162, 'Dubai', 'AE', 25.20, 55.27, '2025-11-22', '2025-11-29'), transport: ['bus', 'car'] }],
    [{ day: '2025-11-22', from: { code: 'LCA', name: 'Larnaca', lat: 34.88, lng: 33.62 }, to: { code: 'AUH', name: 'Abu Dhabi', lat: 24.43, lng: 54.65 } }],
    [{ place: 'Cyprus', start_day: '2025-06-16', end_day: '2026-10-18' }]);
  assert.ok(plain(du2.ground).some(x => x.mode === 'bus' && x.from.name === 'Abu Dhabi' && x.to.name === 'Dubai'));
  // lived in Balakhna (2020-22): from it only to Nizhny, every other way from Nizhny
  const rp = [{ place: 'Russia', start_day: '2020-10-01', end_day: '2022-03-03' }];
  const ba = mpTripRoutes([t(301, 'RU', '2021-06-01', '2021-06-03', ['train']), t(302, 'RU', '2021-07-01', '2021-07-01', ['car'])],
    [{ ...m(401, 301, 'Saint Petersburg', 'RU', 59.93, 30.34, '2021-06-01', '2021-06-03'), transport: ['train'] }, { ...m(402, 302, 'Nizhny Novgorod', 'RU', 56.30, 43.94, '2021-07-01', '2021-07-01'), transport: ['car'] }],
    [], rp);
  assert.deepEqual(plain(ba.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`),
    ['train Nizhny Novgorod - Saint Petersburg', 'train Saint Petersburg - Nizhny Novgorod', 'car Balakhna - Nizhny Novgorod', 'car Nizhny Novgorod - Balakhna']);
  // ... but to a place nearer Balakhna than Nizhny is (Zavolzhye) from Balakhna
  const za = mpTripRoutes([t(303, 'RU', '2021-06-05', '2021-06-05', ['train'])], [{ ...m(403, 303, 'Zavolzhye', 'RU', 56.64, 43.39, '2021-06-05', '2021-06-05'), transport: ['train'] }], [], rp);
  assert.deepEqual(plain(za.ground).map(x => `${x.from.name} - ${x.to.name}`), ['Balakhna - Zavolzhye', 'Zavolzhye - Balakhna']);
  // a place by the city on its first day (Pushkin, Petersburg's first day) a day out, not the way in
  const pu = mpTripRoutes([t(226, 'RU', '2014-08-24', '2014-08-30', ['train'])],
    [{ ...m(269, 226, 'Saint Petersburg', 'RU', 59.93, 30.34, '2014-08-24', '2014-08-30'), transport: null }, { ...m(279, 226, 'Pushkin', 'RU', 59.72, 30.42, '2014-08-24', '2014-08-24'), transport: ['train'] }],
    [], [{ place: 'Moscow', start_day: '2018-06-01', end_day: '2020-09-30' }]);
  assert.deepEqual(plain(pu.ground).filter(x => x.to.name === 'Pushkin' || x.from.name === 'Pushkin').map(x => `${x.from.name} - ${x.to.name}`), ['Saint Petersburg - Pushkin', 'Pushkin - Saint Petersburg']);
  // ... only on the longer one's first day: Antalya 21 Mar 2022 isn't a day out of Antalya Oct 2024
  const ay = mpTripRoutes([t(210, 'TR', '2022-03-13', '2022-03-21', ['car']), t(154, 'TR', '2024-10-04', '2024-10-07', ['plane'])],
    [{ ...m(236, 210, 'Fethiye', 'TR', 36.6214, 29.1164, '2022-03-13', '2022-03-18'), transport: ['car'] }, { ...m(237, 210, 'Antalya', 'TR', 36.8969, 30.7133, '2022-03-21', '2022-03-21'), transport: ['car'] },
      { ...m(138, 154, 'Antalya', 'TR', 36.8969, 30.7133, '2024-10-04', '2024-10-07'), transport: null }],
    [], [{ place: 'Antalya', start_day: '2022-03-25', end_day: '2023-02-17' }]);
  assert.ok(plain(ay.ground).some(x => x.from.name === 'Fethiye' && x.to.name === 'Antalya'));
  // days out on two days running, each by train and back (Oxford, then Cambridge): each from London
  const ox = mpTripRoutes([t(165, 'GB', '2026-04-04', '2026-04-11', ['plane'])],
    [{ ...m(16, 165, 'London', 'GB', 51.5074, -0.1278, '2026-04-04', '2026-04-11'), transport: ['plane'] }, { ...m(267, 165, 'Oxford', 'GB', 51.752, -1.2577, '2026-04-05', '2026-04-05'), transport: ['train'] },
      { ...m(268, 165, 'Cambridge', 'GB', 52.2053, 0.1218, '2026-04-06', '2026-04-06'), transport: ['train'] }],
    [], [{ place: 'Cyprus', start_day: '2025-06-16', end_day: '2026-10-18' }]);
  assert.deepEqual(plain(ox.ground).map(x => `${x.from.name} - ${x.to.name}`), ['London - Oxford', 'Oxford - London', 'London - Cambridge', 'Cambridge - London']);
  // Sarajevo home to Novi Sad through Belgrade (the bus, then the train), never straight; Banja Luka not so
  const sa = mpTripRoutes([t(131, 'BA', '2023-12-11', '2023-12-13', ['bus'])], [{ ...m(82, 131, 'Sarajevo', 'BA', 43.8563, 18.4131, '2023-12-11', '2023-12-13'), transport: null }],
    [], [{ place: 'Novi Sad', start_day: '2023-05-01', end_day: '2025-05-31' }]);
  assert.deepEqual(plain(sa.ground).filter(x => x.day === '2023-12-13').map(x => `${x.mode} ${x.from.name} - ${x.to.name}`), ['bus Sarajevo - Belgrade', 'train Belgrade - Novi Sad']);
  // ... an airport only 55 km off (Kayseri for Goreme, by taxi) the same
  const cap = mpTripRoutes([t(182, 'TR', '2023-03-19', '2023-03-22', ['plane'])], [{ ...m(180, 182, 'Cappadocia', 'TR', 38.6431, 34.8289, '2023-03-19', '2023-03-22'), transport: ['plane', 'car'] }],
    [{ day: '2023-03-19', from: { code: 'AYT', name: 'Antalya', lat: 36.90, lng: 30.80 }, to: { code: 'ASR', name: 'Kayseri', lat: 38.7704, lng: 35.4954 } }],
    [{ place: 'Antalya', start_day: '2022-08-01', end_day: '2023-04-21' }]);
  assert.ok(plain(cap.ground).some(x => x.mode === 'car' && x.from.name === 'Kayseri' && x.to.name === 'Cappadocia'));
  // ... an airport 40 km off by the city's own way (Kemer, the bus from Antalya's), not Moscow's own
  const ke = mpTripRoutes([t(154, 'TR', '2024-10-03', '2024-10-07', ['plane'])], [{ ...m(138, 154, 'Kemer', 'TR', 36.5983, 30.5594, '2024-10-03', '2024-10-07'), transport: ['bus'] }],
    [{ day: '2024-10-03', from: { code: 'BEG', name: 'Belgrade', lat: 44.82, lng: 20.29 }, to: { code: 'IST', name: 'Istanbul', lat: 41.26, lng: 28.74 } },
      { day: '2024-10-03', from: { code: 'IST', name: 'Istanbul', lat: 41.26, lng: 28.74 }, to: { code: 'AYT', name: 'Antalya', lat: 36.8987, lng: 30.8005 } },
      { day: '2024-10-07', from: { code: 'AYT', name: 'Antalya', lat: 36.8987, lng: 30.8005 }, to: { code: 'IST', name: 'Istanbul', lat: 41.26, lng: 28.74 } },
      { day: '2024-10-07', from: { code: 'IST', name: 'Istanbul', lat: 41.26, lng: 28.74 }, to: { code: 'BEG', name: 'Belgrade', lat: 44.82, lng: 20.29 } }],
    [{ place: 'Novi Sad', start_day: '2023-05-01', end_day: '2025-05-31' }]);
  assert.deepEqual(plain(ke.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`), ['bus Antalya - Kemer', 'bus Kemer - Antalya']);
  const mo = mpTripRoutes([t(1, 'RU', '2025-05-20', '2025-05-22', ['plane'])], [{ ...m(1, 1, 'Moscow', 'RU', 55.7558, 37.6173, '2025-05-20', '2025-05-22'), transport: ['plane', 'train'] }],
    [{ day: '2025-05-20', from: { code: 'BEG', name: 'Belgrade', lat: 44.82, lng: 20.29 }, to: { code: 'DME', name: 'Moscow', lat: 55.4088, lng: 37.9063 } }],
    [{ place: 'Novi Sad', start_day: '2023-05-01', end_day: '2025-05-31' }]);
  assert.ok(!mo.ground.some(x => x.day === '2025-05-20'));
  // San Francisco on Sunnyvale's last day, flown from: on the way out, not a day out and back
  const sv = mpTripRoutes([t(104, 'US', '2019-10-25', '2019-10-31', ['plane'])],
    [{ ...m(60, 104, 'Las Vegas', 'US', 36.1699, -115.1398, '2019-10-23', '2019-10-25'), transport: ['bus', 'plane'] }, { ...m(61, 104, 'Sunnyvale', 'US', 37.3688, -122.0363, '2019-10-25', '2019-10-31'), transport: ['plane', 'car'] }, { ...m(310, 104, 'San Francisco', 'US', 37.7749, -122.4194, '2019-10-31', '2019-10-31'), transport: ['car', 'plane'] }],
    [{ day: '2019-10-25', from: { code: 'LAS', name: 'Las Vegas', lat: 36.08, lng: -115.15 }, to: { code: 'SFO', name: 'San Francisco', lat: 37.6198, lng: -122.3748 } },
      { day: '2019-10-31', from: { code: 'SFO', name: 'San Francisco', lat: 37.6198, lng: -122.3748 }, to: { code: 'IAH', name: 'Houston', lat: 29.98, lng: -95.34 } }],
    [{ place: 'Nizhny Novgorod', start_day: '2019-01-01', end_day: '2019-12-31' }]);
  assert.deepEqual(plain(sv.ground).filter(x => x.day >= '2019-10-25').map(x => `${x.day} ${x.from.name} - ${x.to.name}`), ['2019-10-25 San Francisco - Sunnyvale', '2019-10-31 Sunnyvale - San Francisco']);
  // a trip begun at Balakhna, no way put in: Balakhna its home -- Diveevo by bus there and back, nothing from Nizhny
  const dv = mpTripRoutes([t(237, 'RU', '2000-07-01', '2000-07-01', ['bus'])],
    [{ ...m(295, 237, 'Balakhna', 'RU', 56.495, 43.6, '2000-07-01', '2000-07-01'), transport: [] }, { ...m(318, 237, 'Diveevo', 'RU', 55.0417, 43.2403, '2000-07-01', '2000-07-01'), transport: ['bus'] }],
    [], [{ place: 'Moscow', start_day: '2018-06-01', end_day: '2020-09-30' }]);
  assert.deepEqual(plain(dv.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`), ['bus Balakhna - Diveevo', 'bus Diveevo - Balakhna']);
  // Alanya, then Side on the way home by car (nearer home, left the way Alanya was reached), not a day out from Alanya
  const si = mpTripRoutes([t(209, 'TR', '2022-07-24', '2022-07-24', ['car'])],
    [m(229, 209, 'Alanya', 'TR', 36.5444, 31.9954, '2022-07-24', '2022-07-24'), { ...m(307, 209, 'Side', 'TR', 36.7643, 31.3868, '2022-07-24', '2022-07-24'), transport: ['car'] }],
    [], [{ place: 'Antalya', start_day: '2022-06-23', end_day: '2022-08-02' }]);
  assert.deepEqual(plain(si.ground).map(x => `${x.from.name} - ${x.to.name}`), ['Antalya - Alanya', 'Alanya - Side', 'Side - Antalya']);
  // ... to Podgorica itself the trains alone (the night train 25-26 Dec 2023, flown on to Istanbul)
  const pg = mpTripRoutes([t(132, 'ME', '2023-12-26', '2023-12-26', ['train', 'plane'])], [{ ...m(108, 132, 'Podgorica', 'ME', 42.43, 19.26, '2023-12-26', '2023-12-26'), transport: ['train', 'plane'] }],
    [{ day: '2023-12-26', from: { code: 'TGD', name: 'TGD', lat: 42.36, lng: 19.25 }, to: { code: 'SAW', name: 'SAW', lat: 40.90, lng: 29.31 } }],
    [{ place: 'Novi Sad', start_day: '2023-05-01', end_day: '2025-05-31' }]);
  assert.deepEqual(plain(pg.ground).map(x => `${x.mode} ${x.from.name} - ${x.to.name}`).slice(0, 2), ['train Novi Sad - Belgrade', 'train Belgrade - Podgorica']);
});
check('a train Nizhny - Saint Petersburg drawn through Moscow, either way; a bus not; Petersburg - Finland through Vyborg', () => {
  const nn = { lat: 56.30, lng: 43.94 }, sp = { lat: 59.93, lng: 30.34 }, hel = { lat: 60.17, lng: 24.94 }, tal = { lat: 59.44, lng: 24.75 };
  assert.equal(mpTripVia({ mode: 'train', from: nn, to: sp })[0].lat, 55.7558);
  assert.equal(mpTripVia({ mode: 'train', from: sp, to: nn })[0].lng, 37.6173);
  assert.equal(mpTripVia({ mode: 'bus', from: nn, to: sp }).length, 0);
  // a ferry Stockholm - Turku by the sea, past Mariehamn; a bus there not
  const sto = { lat: 59.33, lng: 18.07 }, tku = { lat: 60.45, lng: 22.27 };
  assert.ok(mpTripVia({ mode: 'ship', from: tku, to: sto }).some(p => p.lng === 19.9));
  assert.equal(mpTripVia({ mode: 'bus', from: sto, to: tku }).length, 0);
  // Jerusalem - Masada along the Dead Sea, each way its own order (the two 52 km apart); Bethlehem not
  const jer = { lat: 31.7683, lng: 35.2137 }, mas = { lat: 31.3156, lng: 35.3536 };
  assert.deepEqual(plain(mpTripVia({ mode: 'bus', from: jer, to: mas })).map(p => p.lng), [35.458, 35.3878, 35.388]);
  assert.deepEqual(plain(mpTripVia({ mode: 'bus', from: mas, to: jer })).map(p => p.lng), [35.388, 35.3878, 35.458]);
  assert.equal(mpTripVia({ mode: 'bus', from: jer, to: { lat: 31.7054, lng: 35.2024 } }).length, 0);
  assert.equal(mpTripVia({ mode: 'train', from: nn, to: { lat: 55.76, lng: 37.62 } }).length, 0);
  assert.equal(mpTripVia({ mode: 'train', from: { lat: 53.90, lng: 27.56 }, to: sp })[0].lng, 30.2049);
  // Brcko - Belgrade through Bijeljina, Raca and Sremska Mitrovica, not Croatia
  assert.deepEqual(plain(mpTripVia({ mode: 'bus', from: { lat: 44.8727, lng: 18.8106 }, to: { lat: 44.8125, lng: 20.4612 } })).map(p => p.lng), [19.2144, 19.3196, 19.6122]);
  // Nizhny - Yekaterinburg through Kirov and Perm, either way its own order
  const ekb = { lat: 56.8389, lng: 60.6057 };
  // ... Perm - Omsk through Yekaterinburg, Tyumen and Ishim (not Kazakhstan)
  assert.deepEqual(plain(mpTripVia({ mode: 'train', from: { lat: 58.0105, lng: 56.2502 }, to: { lat: 54.9885, lng: 73.3242 } })).map(p => p.lng), [60.6057, 65.5272, 69.49]);
  assert.deepEqual(plain(mpTripVia({ mode: 'train', from: nn, to: ekb })).map(p => p.lng), [49.6412, 56.1866]);
  assert.deepEqual(plain(mpTripVia({ mode: 'train', from: ekb, to: nn })).map(p => p.lng), [56.1866, 49.6412]);
  // Nizhny - Volgograd through Penza, Rtishchevo, Saratov and Petrov Val, not Povorino
  const vol = { lat: 48.708, lng: 44.513 };
  assert.deepEqual(plain(mpTripVia({ mode: 'train', from: nn, to: vol })).map(p => p.lng), [45.0323, 43.7868, 45.9982, 45.1798]);
  assert.deepEqual(plain(mpTripVia({ mode: 'train', from: vol, to: nn })).map(p => p.lng), [45.1798, 45.9982, 43.7868, 45.0323]);
  // Saratov - Rtishchevo from the main line's point, the rails and not the road
  const sar = { lat: 51.533, lng: 46.034 }, rti = { lat: 52.2611, lng: 43.7868 };
  assert.deepEqual(plain(mpTripVia({ mode: 'train', from: sar, to: rti })).map(p => p.lng), [45.9982]);
  assert.deepEqual(plain(mpTripVia({ mode: 'train', from: rti, to: sar })).map(p => p.lng), [45.9982]);
  assert.equal(mpTripVia({ mode: 'train', from: rti, to: nn }).length, 0);
  // Paris - Luxembourg by the rails through Metz, either way its own order
  const par = { lat: 48.857, lng: 2.352 }, lux = { lat: 49.6116, lng: 6.1319 };
  assert.deepEqual(plain(mpTripVia({ mode: 'train', from: par, to: lux })).map(p => p.lng), [2.3591, 6.1773, 6.1342]);
  assert.deepEqual(plain(mpTripVia({ mode: 'train', from: lux, to: par })).map(p => p.lng), [6.1342, 6.1773, 2.3591]);
  // ... a change at Metz on it, either way; none on a bus, nor on another train from Paris
  assert.deepEqual(plain(mpTripChanges({ mode: 'train', from: lux, to: par })).map(c => c.name), ['Metz']);
  assert.deepEqual(plain(mpTripChanges({ mode: 'train', from: par, to: lux })).map(c => c.name), ['Metz']);
  assert.equal(mpTripChanges({ mode: 'bus', from: lux, to: par }).length, 0);
  assert.equal(mpTripChanges({ mode: 'train', from: par, to: { lat: 51.5072, lng: -0.1276 } }).length, 0);
  assert.deepEqual(plain(mpTripVia({ mode: 'bus', from: sp, to: hel })).map(p => p.lng), [28.7299, 27.1979]);
  assert.deepEqual(plain(mpTripVia({ mode: 'bus', from: hel, to: sp })).map(p => p.lng), [27.1979, 28.7299]);
  const msk = { lat: 55.76, lng: 37.62 };
  assert.deepEqual(plain(mpTripVia({ mode: 'train', from: hel, to: msk })).map(p => p.lng), [26.7042, 28.7299, 30.3351]);
  assert.deepEqual(plain(mpTripVia({ mode: 'train', from: msk, to: hel })).map(p => p.lng), [30.3351, 28.7299, 26.7042]);
  assert.equal(mpTripVia({ mode: 'bus', from: sp, to: tal }).length, 0);
  const ns = { lat: 45.25, lng: 19.84 }, bl = { lat: 44.77, lng: 17.19 };
  assert.deepEqual(plain(mpTripVia({ mode: 'bus', from: ns, to: bl })).map(p => p.lng), [19.2144, 17.909]);
  assert.deepEqual(plain(mpTripVia({ mode: 'car', from: bl, to: ns })).map(p => p.lng), [17.909, 19.2144]);
  assert.deepEqual(plain(mpTripVia({ mode: 'bus', from: { lat: 50.45, lng: 30.52 }, to: { lat: 55.76, lng: 37.62 } })).map(p => p.lng), [31.2893, 31.7814, 31.9201, 32.1899]);
  assert.deepEqual(plain(mpTripVia({ mode: 'car', from: { lat: 36.62, lng: 29.12 }, to: { lat: 36.90, lng: 30.71 } })).map(p => p.lng), [29.6377, 30.146, 30.5596]);
  assert.deepEqual(plain(mpTripVia({ mode: 'bus', from: { lat: 54.69, lng: 25.28 }, to: { lat: 54.35, lng: 18.65 } })).map(p => p.lng), [22.9302, 20.4942]);
});
check('a way along the roads: one key either way round, the path kept turned for the other way; the straight line till found', () => {
  const sp = { lat: 59.93, lng: 30.34, name: 'SP' }, hel = { lat: 60.17, lng: 24.94, name: 'H' };
  const a = mpTripGroundKey({ mode: 'bus', from: sp, to: hel }), b = mpTripGroundKey({ mode: 'car', from: hel, to: sp });
  assert.equal(a.key, b.key);
  assert.notEqual(a.back, b.back);
  assert.equal(mpTripGroundKey({ mode: 'walk', from: sp, to: hel }), null);
  assert.equal(mpTripGroundKey({ mode: 'train', from: sp, to: hel }).kind, 'rail');
  const pts = [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]];
  assert.equal(mpTripPolyline(pts), '_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.deepEqual(plain(mpTripUnpolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')), pts);
  assert.deepEqual(plain(mpTripSimplify([[0, 0], [0.5, 0.001], [1, 0], [1, 1]])), [[0, 0], [1, 0], [1, 1]]);
  const path = [[60, 30], [60.5, 28], [60.2, 25]];
  const rows = new Map([[a.key, { path: mpTripPolyline(a.back ? [...path].reverse() : path), km: 400 }]]);
  const there = mpTripGroundLine({ mode: 'bus', from: sp, to: hel }, rows), back = mpTripGroundLine({ mode: 'bus', from: hel, to: sp }, rows);
  assert.deepEqual(plain(there.pts), [[59.93, 30.34], ...path, [60.17, 24.94]]);
  assert.deepEqual(plain(back.pts), [[60.17, 24.94], ...[...path].reverse(), [59.93, 30.34]]);
  assert.equal(there.km, 400);
  const none = mpTripGroundLine({ mode: 'bus', from: sp, to: hel }, new Map());
  assert.ok(none.pts.some(p => Math.abs(p[1] - 28.7299) < 1e-9), 'the straight line through Vyborg');
});
check('a ticket\'s train on the street map goes from its station, not from the city\'s middle, either way round', () => {
  const paris = { name: 'Paris', lat: 48.8566, lng: 2.3522 }, london = { name: 'London', lat: 51.5072, lng: -0.1276 };
  const key = mpTripGroundKey({ mode: 'train', from: paris, to: london });
  // from the middle by the Gare du Nord on
  const path = [[48.857, 2.352], [48.87, 2.353], [48.89, 2.357], [50, 2.5], [51.54, -0.12], [51.507, -0.128]];
  const rows = new Map([[key.key, { path: mpTripPolyline(key.back ? [...path].reverse() : path), km: 490, source: 'rail' }]]);
  const nord = 'Париж Северный (Gare du Nord)', panc = 'Лондон Сент-Панкрас';
  const there = plain(mpTripTicketLine({ mode: 'train', day: '2026-10-16', from_place: nord, to_place: panc }, { from: paris, to: london }, rows));
  assert.deepEqual(there, [[48.8804, 2.355], [48.89, 2.357], [50, 2.5], [51.54, -0.12], [51.5319, -0.1266]]);
  const back = plain(mpTripTicketLine({ mode: 'train', day: '2026-10-16', from_place: panc, to_place: nord }, { from: london, to: paris }, rows));
  assert.deepEqual(back, [...there].reverse());
  const city = plain(mpTripTicketLine({ mode: 'train', day: '2026-10-16', from_place: 'Париж', to_place: panc }, { from: paris, to: london }, rows));
  assert.deepEqual(city[0], [48.8566, 2.3522]);
});
check('a way kept for one 3 km off its ends drawn for it, the rails before the roads, either way round', () => {
  const pg = { lat: 42.4304, lng: 19.2594 }, bgCity = { lat: 44.7866, lng: 20.4489 }, bgGate = { lat: 44.8125, lng: 20.4612 };
  const kCity = mpTripGroundKey({ mode: 'train', from: pg, to: bgCity }), kGate = mpTripGroundKey({ mode: 'train', from: pg, to: bgGate });
  const rail = [[42.5, 19.3], [44.7, 20.4]], road = [[42.6, 19.9], [44.6, 20.5]];
  const rows = new Map([[kCity.key, { path: mpTripPolyline(kCity.back ? [...rail].reverse() : rail), km: 416, source: 'rail' }],
    [kGate.key, { path: mpTripPolyline(kGate.back ? [...road].reverse() : road), km: 430, source: 'road' }]]);
  const line = mpTripGroundLine({ mode: 'train', from: bgGate, to: pg }, rows);
  assert.deepEqual(plain(line.pts.slice(1, -1)), [...rail].reverse());
  assert.equal(line.km, 416);
  assert.equal(mpTripGroundFind({ mode: 'bus', from: bgGate, to: pg }, rows), null);
  assert.equal(mpTripGroundFind({ mode: 'train', from: { lat: 45.25, lng: 19.84 }, to: pg }, rows), null);
});
check('a flight after 24 Feb 2022 round Ukraine the way flown: to Europe over the EU, to Turkey over Georgia, Belarus to the south over Russia', () => {
  // Ukraine and Belarus, near enough
  const UA = { geometry: { type: 'Polygon', coordinates: [[[22, 48], [24, 51.8], [33.8, 52.3], [38.3, 50], [40.2, 49.6], [38, 47], [36.6, 45.3], [33, 44.4], [29.7, 45.3], [22, 48]]] } };
  const BY = { geometry: { type: 'Polygon', coordinates: [[[23.5, 51.8], [24, 53.8], [26.5, 55.7], [28.2, 56.2], [31.8, 55.2], [32.7, 53.3], [30.8, 51.4], [24, 51.8], [23.5, 51.8]]] } };
  const sky = { UA, BY };
  const svo = { lat: 55.97, lng: 37.41 }, beg = { lat: 44.82, lng: 20.29 }, ist = { lat: 41.26, lng: 28.74 }, msq = { lat: 53.88, lng: 28.03 },
    evn = { lat: 40.15, lng: 44.4 }, ayt = { lat: 36.9, lng: 30.8 };
  const lngs = v => plain(v).map(p => p.lng);
  assert.equal(mpTripFlightVia({ day: '2021-06-01', from: svo, to: ist }, sky), null);
  assert.deepEqual(lngs(mpTripFlightVia({ day: '2025-06-13', from: svo, to: beg }, sky)), [27.6, 21]);
  assert.deepEqual(lngs(mpTripFlightVia({ day: '2025-05-20', from: beg, to: svo }, sky)), [21, 27.6]);
  assert.ok(lngs(mpTripFlightVia({ day: '2022-03-03', from: svo, to: ist }, sky)).includes(27.6), 'Moscow - Istanbul over the EU');
  assert.ok(lngs(mpTripFlightVia({ day: '2025-12-28', from: ayt, to: svo }, sky)).includes(43.3), 'Antalya - Moscow over Georgia');
  assert.ok(lngs(mpTripFlightVia({ day: '2022-09-23', from: msq, to: evn }, sky)).includes(34.5), 'Minsk - Yerevan over Russia');
  assert.equal(mpTripFlightVia({ day: '2025-01-01', from: ist, to: evn }, sky), null);
  // ... Vnukovo - Istanbul (Turkish Airlines, Mar 2022) over Belarus and Lithuania, down Poland from Warsaw to Bulgaria (a photo of the screen)
  assert.deepEqual(lngs(mpTripFlightVia({ day: '2022-03-03', from: { ...svo, code: 'VKO' }, to: { ...ist, code: 'IST' } }, sky)), [30, 25, 21.8, 20.4, 20.2, 20.8, 22.3, 24.2, 26.4]);
  // ... Sabiha - Vnukovo (AJet, Dec 2026) over the Black Sea, then north east of Ukraine
  assert.deepEqual(lngs(mpTripFlightVia({ day: '2026-12-31', from: { lat: 40.9, lng: 29.31, code: 'SAW' }, to: { ...svo, code: 'VKO' } }, sky)), [37.3, 41.2, 40.6]);
  const kut = { lat: 42.18, lng: 42.48, code: 'KUT' }, auh = { lat: 24.43, lng: 54.65, code: 'AUH' };
  assert.deepEqual(lngs(mpTripFlightVia({ day: '2024-02-11', from: kut, to: auh }, sky)), [43.4, 44.4, 47.9, 51.6]);
  assert.deepEqual(lngs(mpTripFlightVia({ day: '2025-11-22', from: { lat: 34.88, lng: 33.62, code: 'LCA' }, to: auh }, sky)), [32.3, 35, 45]);
  // ... Seoul's round North Korea, Rostov - Moscow (2018) round Ukraine, before 2022 too
  assert.deepEqual(lngs(mpTripFlightVia({ day: '2016-12-03', from: { lat: 43.40, lng: 132.15, code: 'VVO' }, to: { lat: 37.47, lng: 126.45, code: 'ICN' } }, sky)), [131.2, 129.2]);
  assert.deepEqual(lngs(mpTripFlightVia({ day: '2018-05-15', from: { lat: 55.98, lng: 37.39, code: 'SVO' }, to: { lat: 47.49, lng: 39.92, code: 'ROV' } }, sky)), [39.4, 40.9]);
  const pts = mpTripFlightPoints(svo, mpTripFlightVia({ day: '2025-06-13', from: svo, to: beg }, sky), beg);
  assert.equal(pts[0][2], 0);
  assert.ok(Math.abs(pts.at(-1)[2]) < 1e-9);
  assert.ok(Math.max(...pts.map(p => p[2])) > 0.03);
});
check('dates and flags', () => {
  assert.equal(mpTripDates({ start_day: '2026-10-05', end_day: '2026-10-16' }), '5 – 16 Oct');
  assert.equal(mpTripDates({ start_day: '2025-12-29', end_day: '2026-01-10' }), '29 Dec – 10 Jan');
  assert.equal(mpTripFlag('GB'), '🇬🇧');
  assert.equal(mpTripFlag(null), '🧳');
});
check("a trip's countries: its own, else its places' -- today's codes, not the old ones Intl names alike", () => {
  assert.deepEqual(plain(mpTripCountries({ title: 'Vietnam, Cambodia', country: null })), ['VN', 'KH']);
  assert.deepEqual(plain(mpTripCountries({ title: 'Russia', country: null })), ['RU']);
  assert.deepEqual(plain(mpTripCountries({ title: 'Belgrade, Turkey', country: null })), ['RS', 'TR']);
  assert.deepEqual(plain(mpTripCountries({ title: 'Central Asia', country: null })), []);
  assert.deepEqual(plain(mpTripCountries({ title: 'Paris', country: 'FR' })), ['FR']);
});
check("a trip by its cities: a day the shortest city's, a day of two the later one's, one paid ahead by the days", () => {
  const trip = { id: 1, start_day: '2026-10-05', end_day: '2026-10-15' };
  const paris = { id: 1, city: 'Paris', start_day: '2026-10-05', end_day: '2026-10-11' }, lux = { id: 2, city: 'Luxembourg', start_day: '2026-10-09', end_day: '2026-10-09' },
    rochelle = { id: 3, city: 'La Rochelle', start_day: '2026-10-11', end_day: '2026-10-15' };
  const R = (id, day) => ({ id, day, usd: 11, amount: 11, currency: 'EUR' });
  const split = mpTripCitySplit(trip, [R('a', '2026-10-06'), R('b', '2026-10-09'), R('c', '2026-10-11'), R('d', '2026-09-01')], [rochelle, lux, paris]);
  const of = c => plain(split.find(x => x.stay === c).rows).map(r => [r.id, r.usd]);
  // Paris 5-10 but the 9th: 5 days, Luxembourg 1, La Rochelle 11-15: 5
  assert.deepEqual(of(paris), [['a', 11], ['d', 5]]);
  assert.deepEqual(of(lux), [['b', 11], ['d', 1]]);
  assert.deepEqual(of(rochelle), [['c', 11], ['d', 5]]);
});
check('a trip found from the spending: the plane that landed there the day it began (London, 17.12.2026)', () => {
  const countryOf = new Map([['TBS', 'GE'], ['LTN', 'GB'], ['STN', 'GB'], ['SAW', 'TR']]);
  const legs = [{ day: '2026-12-17', mode: 'plane', from_iata: 'TBS', to_iata: 'LTN' },
    { day: '2026-12-30', mode: 'plane', from_iata: 'STN', to_iata: 'SAW' },
    { day: '2026-10-16', mode: 'plane', from_iata: 'TBS', to_iata: 'LTN' }];
  assert.deepEqual([...mpTripFoundWays({ id: 1, country: 'GB', start_day: '2026-12-17', end_day: '2026-12-18' }, legs, countryOf)], ['plane']);
  assert.deepEqual([...mpTripFoundWays({ id: 2, country: 'FR', start_day: '2026-12-17', end_day: '2026-12-18' }, legs, countryOf)], []);
  assert.deepEqual([...mpTripFoundWays({ id: 3, country: 'GB', start_day: '2026-11-01', end_day: '2026-11-05' }, legs, countryOf)], []);
});
check('not all recorded: cash taken out before a trip gone unidentified, or a card with no statements', () => {
  const t = { start_day: '2022-08-03', end_day: '2022-08-10' };
  const cashIn = [{ day: '2022-08-02', currency: 'TRY' }];
  // lira taken out in Antalya the day before Israel, gone unidentified during it: marked (the user, 18.12.2026)
  assert.match(mpTripUnrecorded(t, { cashIn, unidentified: [{ day: '2022-08-07', currency: 'TRY' }] }), /TRY/);
  // the unidentified spending in another currency than the cash taken out: nothing lost on the trip
  assert.equal(mpTripUnrecorded(t, { cashIn, unidentified: [{ day: '2022-08-07', currency: 'USD' }] }), '');
  // cash taken out long before: not for this trip
  assert.equal(mpTripUnrecorded(t, { cashIn: [{ day: '2022-07-01', currency: 'TRY' }], unidentified: [{ day: '2022-08-07', currency: 'TRY' }] }), '');
  // no cash gone unidentified, however little was paid (London, 18.12.2026)
  assert.equal(mpTripUnrecorded({ start_day: '2026-12-17', end_day: '2026-12-18' }, { cashIn: [{ day: '2026-12-17', currency: 'USD' }] }), '');
  assert.match(mpTripUnrecorded({ start_day: '2024-02-13', end_day: '2024-02-23' }, { noStatements: [{ day: '2024-02-15', account: 'UniCredit' }] }), /UniCredit/);
});
check('a found trip\'s days by its tickets: the flight in, the flight out (London, 17 - 30 Dec 2026)', () => {
  const countryOf = new Map([['TBS', 'GE'], ['LTN', 'GB'], ['STN', 'GB'], ['SAW', 'TR'], ['VKO', 'RU']]);
  const legs = [{ day: '2026-12-17', mode: 'plane', from_iata: 'TBS', to_iata: 'LTN' }, { day: '2026-12-30', mode: 'plane', from_iata: 'STN', to_iata: 'SAW' },
    { day: '2026-12-31', mode: 'plane', from_iata: 'SAW', to_iata: 'VKO' }];
  const [t] = mpTripsByTickets([{ country: 'GB', start_day: '2026-12-17', end_day: '2026-12-18' }], legs, countryOf);
  assert.equal(t.start_day, '2026-12-17');
  assert.equal(t.end_day, '2026-12-30');
  // no ticket: the days found from the spending
  const [f] = mpTripsByTickets([{ country: 'FR', start_day: '2026-12-17', end_day: '2026-12-18' }], legs, countryOf);
  assert.equal(f.end_day, '2026-12-18');
});
check('a trip with no cities put in: its cities by its tickets (London 17-30 Dec 2026; Moscow crossed from VKO to the train, then Nizhny)', () => {
  const p = (name, country, code) => ({ name, country, code, lat: 1, lng: 2 });
  const flights = [{ day: '2026-12-17', from: p('Tbilisi', 'GE', 'TBS'), to: p('London', 'GB', 'LTN') }, { day: '2026-12-30', from: p('London', 'GB', 'STN'), to: p('Istanbul', 'TR', 'SAW') },
    { day: '2026-12-31', from: p('Istanbul', 'TR', 'SAW'), to: p('Moscow', 'RU', 'VKO') }];
  const tickets = [{ day: '2026-12-31', mode: 'train', from: p('Moscow', undefined, 'Москва Курская'), to: p('Nizhny Novgorod', undefined, 'Нижний Новгород Московский') }];
  const show = cs => JSON.parse(JSON.stringify(cs.map(c => `${c.city} ${c.start_day} ${c.end_day}`)));
  assert.deepEqual(show(mpTripTicketCities({ id: 243, country: 'GB', start_day: '2026-12-17', end_day: '2026-12-30' }, flights, tickets)), ['London 2026-12-17 2026-12-30']);
  assert.deepEqual(show(mpTripTicketCities({ id: 244, country: 'RU', start_day: '2026-12-31', end_day: '2026-12-31' }, flights, tickets)),
    ['Moscow 2026-12-31 2026-12-31', 'Nizhny Novgorod 2026-12-31 2026-12-31']);
  // a plane to a plane at one airport, the same day: only changed in
  const changed = [{ day: '2027-01-02', from: p('Tbilisi', 'GE', 'TBS'), to: p('Moscow', 'RU', 'SVO') }, { day: '2027-01-02', from: p('Moscow', 'RU', 'SVO'), to: p('Kazan', 'RU', 'KZN') }];
  assert.deepEqual(show(mpTripTicketCities({ id: 9, country: 'RU', start_day: '2027-01-02', end_day: '2027-01-05' }, changed, [])), ['Kazan 2027-01-02 2027-01-05']);
});
check('a plane flies along its arc: from the one airport, up, to the other', () => {
  const from = { lat: 41.7, lng: 44.8 }, to = { lat: 51.9, lng: -0.4 };
  const a = mpTripArcPoint(from, to, 0), b = mpTripArcPoint(from, to, 1), m = mpTripArcPoint(from, to, 0.5);
  assert.ok(Math.abs(a.lat - 41.7) < 1e-6 && Math.abs(a.lng - 44.8) < 1e-6 && Math.abs(a.alt) < 1e-9);
  assert.ok(Math.abs(b.lat - 51.9) < 1e-6 && Math.abs(b.lng + 0.4) < 1e-6);
  assert.ok(m.alt > 0.03 && m.alt < 0.1);
});
check('a trip not begun yet: all its days, none "so far"', () => {
  const f = mpTripFigures({ start_day: '2026-12-31', end_day: '2027-01-10' }, [{ usd: 20, category: 'Flights' }], [], '2026-12-19');
  assert.equal(f.days, 11);
  assert.equal(f.of, null);
});
check('a trip still going: a day is reckoned over its days so far', () => {
  const t = { start_day: '2026-12-17', end_day: '2026-12-30' };
  assert.equal(mpTripFigures(t, [{ usd: 20, category: 'Food' }], [], '2026-12-18').days, 2);
  assert.equal(mpTripFigures(t, [{ usd: 20, category: 'Food' }], [], '2027-01-05').days, 14);
  // shown beside all its days: "2 of 14 d"; none once it's over
  assert.equal(mpTripFigures(t, [{ usd: 20, category: 'Food' }], [], '2026-12-18').of, 14);
  assert.equal(mpTripFigures(t, [{ usd: 20, category: 'Food' }], [], '2027-01-05').of, null);
  // the ticket paid ahead and the hotel over all 14 days, the food over the 2 so far
  const rows = [{ day: '2026-12-07', usd: 140, category: 'Flights' }, { day: '2026-12-17', usd: 280, category: 'Hotels' },
    { day: '2026-12-18', usd: 20, category: 'Food' }];
  assert.equal(mpTripFigures(t, rows, [], '2026-12-18').perDay, 10 + 20 + 10);
  assert.equal(mpTripFigures(t, rows, [], '2027-01-05').perDay, 440 / 14);
  // spent so far: the ticket and the hotel by 2 of 14 days, the food whole
  const so = mpTripFigures(t, rows, [], '2026-12-18').soFar;
  assert.equal(so.usd, 20 + 40 + 20);
  assert.equal(mpTripFigures(t, rows, [], '2027-01-05').soFar, null);
  // each category's a day, by the same rule: the same "so far"
  const aDay = cs => Object.fromEntries(cs.map(c => [c.category, c.perDay]));
  assert.deepEqual(aDay(mpTripFigures(t, rows, [], '2026-12-18').byCat), { Flights: 10, Hotels: 20, Food: 10 });
  assert.deepEqual(aDay(so.byCat), { Flights: 10, Hotels: 20, Food: 10 });
});
check('a trip by a ticket alone, its ticket shared with the trip it leaves (London - Istanbul - Moscow, 30-31 Dec 2026)', () => {
  const countryOf = new Map([['TBS', 'GE'], ['LTN', 'GB'], ['STN', 'GB'], ['SAW', 'TR'], ['VKO', 'RU']]);
  const legs = [{ day: '2026-12-17', mode: 'plane', from_iata: 'TBS', to_iata: 'LTN' }, { day: '2026-12-30', mode: 'plane', from_iata: 'STN', to_iata: 'SAW' },
    { day: '2026-12-31', mode: 'plane', from_iata: 'SAW', to_iata: 'VKO' }];
  const periods = [{ start_day: '2026-10-19', end_day: null, place: 'Georgia' }];
  const home = mpTripsByTickets([], [{ day: '2026-10-19', mode: 'plane', from_iata: 'LTN', to_iata: 'TBS' }], countryOf, periods);
  assert.equal(home.length, 0);
  const found = mpTripsByTickets([{ country: 'GB', start_day: '2026-12-17', end_day: '2026-12-18' }], legs, countryOf, periods);
  // Istanbul is a change of planes: no trip; Tbilisi is home: none
  assert.deepEqual(found.map(f => [f.country, f.start_day, f.end_day]), [['GB', '2026-12-17', '2026-12-30'], ['RU', '2026-12-31', '2026-12-31']]);
  const trips = found.map((f, i) => ({ ...f, id: i + 1, title: f.country }));
  const ticket = { id: 9, day: '2026-12-07', category: 'Flights', amount: -246.94, currency: 'USD', usd: 246.94, external_source: 'revolut', external_id: 'wingie' };
  const legsOf = new Map([['revolut|wingie', [{ day: '2026-12-30', from: 'GB', to: 'TR' }, { day: '2026-12-31', from: 'TR', to: 'RU' }]]]);
  const spend = mpTripsSpend(trips, [ticket], periods, new Map(), legsOf);
  assert.equal(spend.get(1).length, 1);
  assert.equal(spend.get(2).length, 1);
  assert.equal(Math.round(spend.get(1)[0].usd * 100), 12347);
});
check("the pie's colours are the Expenses groups': a hotel the housing's, cafés the food's, transport, fun, visas the travel's", () => {
  const src = readFileSync(new URL('../js/app/expenses-data.js', import.meta.url), 'utf8');
  const pick = re => src.match(re)[0];
  vm.runInContext(`${pick(/^const MP_EXP_CATS = \[[^]*?\n\];\n/m)}${pick(/^const MP_EXP_GROUP_META = [^]*?\]\)\);\n/m)}${pick(/^const MP_EXP_META = .*\n/m)}${pick(/^const mpExpMeta = .*\n/m)}${pick(/^const MP_EXP_GROUPS = [^]*?\};\n/m)}
    Object.assign(globalThis, { mpTripMeta, mpExpMeta, mpTripCatsInOrder, mpTripCatsGrouped, mpTripGroupOf });`, ctx);
  const color = c => ctx.mpTripMeta(c).color, group = g => ctx.mpExpMeta(g).color;
  for (const [c, g] of [['Hotels', 'Housing'], ['Restaurants & cafés', 'Food'], ['Public transport', 'Transport'], ['Entertainment', 'Fun'], ['Visas', 'Travel']]) {
    assert.equal(color(c), group(g), c);
  }
  const cats = ['Fees', 'Visas', 'Cinema', 'Phone & internet', 'Travel', 'Groceries', 'Entertainment', 'Hotels', 'Public transport', 'Restaurants & cafés'];
  assert.deepEqual(plain(ctx.mpTripCatsInOrder(cats.map((category, i) => ({ category, usd: 100 - i })))).map(c => c.category),
    ['Hotels', 'Phone & internet', 'Restaurants & cafés', 'Groceries', 'Public transport', 'Travel', 'Visas', 'Entertainment', 'Cinema', 'Fees']);
  // "by group": the Expenses groups, in the same order, the sums whole
  const grouped = plain(ctx.mpTripCatsGrouped(ctx.mpTripCatsInOrder(cats.map(category => ({ category, usd: 10, n: 1 })))));
  assert.deepEqual(grouped.map(c => `${c.category} ${c.usd} ${c.n}`), ['Housing 20 2', 'Food 20 2', 'Transport 10 1', 'Travel 20 2', 'Fun 20 2', 'Fees 10 1']);
  assert.equal(ctx.mpTripGroupOf('Other travel'), 'Travel');
  assert.equal(ctx.mpTripMeta('Hotels').icon, '🏨');
  assert.equal(ctx.mpTripMeta('Travel').icon, '✈️');
  assert.equal(new Set(['Hotels', 'Visas', 'Travel', 'Restaurants & cafés', 'Groceries', 'Entertainment', 'Cinema', 'Public transport', 'Phone & internet', 'Fees'].map(color)).size, 10);
});
check('the way into a country and out of it is Travel, the rides within it Public transport', () => {
  const fr = { id: 1, title: 'France', country: 'FR', start_day: '2026-10-05', end_day: '2026-10-15' };
  const lux = { id: 2, title: 'Luxembourg', country: 'LU', start_day: '2026-10-13', end_day: '2026-10-13' };
  const pt = (day, description) => ({ day, description, category: 'Travel public transport', amount: 10, usd: 10, currency: 'EUR', external_source: 's', external_id: day + description });
  const spend = mpTripsSpend([fr, lux], [pt('2026-10-13', 'SNCF'), pt('2026-10-12', 'Metro')]);
  const { mpTripIsWay } = ctx, ways = t => spend.get(t.id).filter(r => mpTripIsWay(r, t)).map(r => r.description);
  assert.deepEqual(plain(ways(lux)), ['SNCF']);
  assert.deepEqual(plain(ways(fr)), ['SNCF']);
  const mk = { start_day: '2025-10-26', end_day: '2025-10-26' };
  assert.equal(mpTripIsWay(pt('2025-10-26', 'FlixBus'), mk), true);
  assert.equal(mpTripIsWay(pt('2025-10-26', 'Transport for London'), mk), false);
  assert.equal(mpTripIsWay(pt('2026-10-11', 'SNCF'), fr), false);
  assert.equal(mpTripIsWay(pt('2026-12-15', 'Refund'), fr, true), true);
  // the fee kept of a ticket handed back
  assert.equal(mpTripIsWay({ ...pt('2026-12-07', 'Not refunded: ticket'), category: 'Mistakes' }, fr, true), false);
});
check('Trips counts prepaid usage by default, keeping excluded journeys for maps and city views', () => {
  const trip = { id: 1, country: 'RU', start_day: '2026-12-31', end_day: '2027-01-10' };
  const row = (source, category, usd) => ({ external_source: source, external_id: '1', description: 'Service',
    category, day: trip.start_day, currency: 'RUB', amount: usd * 80, usd });
  const rows = mpTripsSpend([trip], [row('bank', 'Phone & internet', 7), row('bank', 'Groceries', 5),
    row('transit_card', 'Travel public transport', 1), row('mobile_balance', 'Phone & internet', 2)]).get(1);
  const split = () => ctx.mpTripExpenseLists(rows, ctx.mpTripsPrepaidOn(), () => false, r => r);
  assert.equal(mpTripFigures(trip, split().rows).usd, 8);
  ctx.localStorage = { getItem: key => key === 'mp_trips_prepaid' ? '0' : null };
  try {
    const off = split();
    assert.equal(mpTripFigures(trip, off.rows).usd, 5);
    const cities = mpTripCitySplit(trip, off.off, [{ ...trip, city: 'Moscow' }]);
    assert.deepEqual(plain(cities[0].rows.map(r => r.external_source).sort()), ['mobile_balance', 'transit_card']);
  } finally { delete ctx.localStorage; }
  assert.equal(split().rows.length, 3);
});
check('what the employer paid is on its trip and its city, and in no sum unless ticked', () => {
  const src = readFileSync(new URL('../js/app/trips.js', import.meta.url), 'utf8');
  // its own list, not spend: the sums, the years, the globe are all of spend's
  assert.match(src, /spend: spendOf\(\[\.\.\.byId\.values\(\)\]\), employer: spendOf\(employer\)/);
  assert.match(src, /excludedVisits = t => \[\.\.\.employerOut\(t\),/);
  assert.match(src, /off: \[\.\.\.off, \.\.\.excludedVisits\(t\)\]/);
  // ... unless ticked in the trip: then among its rows, and not dimmed
  assert.match(src, /employerIn = t => \(withEmployer\.has\([^\n]*byEmployer: true \}\)\) : \[\]\)/);
  assert.match(src, /employerOut = t => \(withEmployer\.has\([^\n]*\? \[\] : employer\(t\)\)/);
  const gb = { id: 1, title: 'United Kingdom', country: 'GB', start_day: '2025-10-18', end_day: '2025-10-25', transport: [] };
  const ride = { external_source: 'wheely_csv:company', external_id: 'w', day: '2025-10-19', description: 'Wheely ride (London)', category: 'Paid by employer', amount: 25.8, currency: 'GBP', usd: 34.6, account: 'Wheely' };
  const rows = mpTripsSpend([gb], [ride]).get(1);
  assert.equal(rows.length, 1);
  const cities = [{ id: 1, city: 'London', start_day: '2025-10-18', end_day: '2025-10-22' }, { id: 2, city: 'Bath', start_day: '2025-10-23', end_day: '2025-10-25' }];
  assert.deepEqual(plain(mpTripCitySplit(gb, rows, cities).map(x => [x.stay.city, x.rows.length])), [['London', 1], ['Bath', 0]]);
});
check('a hotel paid with a card with no statements is on its trip when it was booked', () => {
  const { mpTripBooked, mpTripStayLeg } = ctx;
  const row = (id, day) => ({ external_source: 'u', external_id: id, day, description: `Card payment (extrapolated, no statements): ${id}`, category: 'Hotels', amount: 1410.5, currency: 'RSD', usd: 13, account: 'UniCredit' });
  const stay = { check_in: '2024-02-17', check_out: '2024-02-18', trip_id: 136, country: 'IN', city: 'Agra' };
  const pays = [{ tx_source: 'u', tx_external_id: 'agra', stay }, { tx_source: 'u', tx_external_id: 'off', stay: { ...stay, cancelled_at: '2024-02-16' } }];
  const rows = mpTripBooked([row('agra', '2024-02-17'), row('off', '2024-02-17'), row('guess', '2024-02-18')], pays);
  assert.deepEqual(plain(rows.map(r => r.external_id)), ['agra']);
  const india = { id: 136, title: 'India', country: 'IN', start_day: '2024-02-13', end_day: '2024-02-23', transport: [] };
  const got = mpTripsSpend([india], rows, [], new Map(), new Map([['u|agra', [mpTripStayLeg(stay)]]])).get(136);
  assert.deepEqual(plain(got.map(r => r.external_id)), ['agra']);
});
console.log(failed ? `${failed} failed` : 'all ok');
process.exit(failed ? 1 : 0);
