// The Expenses tab's data: categories and their colours, loading a period,
// the period controls, places, notes and the edit dialogs' base.

// Expenses over a period, by category, as in Revolut's spending view. The database
// sorts them (migration 132: bank_transactions.expense_category, by hand or by the
// rules in expense_rules; the tab's rows in `expenses`, in dollars at each day's
// rate) -- the page only reads and draws.
// [category, icon, colour], in the order the chart stacks them; the database's
// labels of what isn't spending have no entry here.
// The order is the chart's over time (bottom to top) and its legend, the same
// for every period: housing, food, transport, travel, then the rest; transfers
// to people, cash and the unsorted last.
const MP_EXP_CATS = [
  ['Rent & housing', '🏠', '#ff7a45'],
  ['Nizhny flat bills', '🏢', '#c4501b'],
  ['Bills & utilities', '💡', '#ffb020'],
  ['Phone & internet', '📱', '#ffa657'],
  ['Household', '🧽', '#e8590c'],
  ['Food delivery', '🛵', '#7ee787'],
  ['Restaurants & cafés', '🍽', '#3fb950'],
  ['Groceries', '🛒', '#1a7f37'],
  ['Travel restaurants', '🍝', '#56d364'],
  ['Travel food delivery', '🛵', '#aff5b4'],
  ['Travel groceries', '🧺', '#2ea043'],
  ['Taxi', '🚕', '#58a6ff'],
  ['Public transport', '🚇', '#1f6feb'],
  ['Other transport', '⛽', '#a5d6ff'],
  ['Flights', '✈️', '#a371f7'],
  ['Intercity trains', '🚆', '#9575e3'],
  ['Hotels', '🏨', '#6e40c9'],
  ['Visas', '🛂', '#8957e5'],
  ['Travel entertainment', '🎡', '#b392f0'],
  ['Travel taxi', '🚖', '#9a6cf0'],
  ['Travel public transport', '🚆', '#c9b3f7'],
  ['Travel souvenirs', '🗿', '#8a63d2'],
  ['Other travel', '🧳', '#d2a8ff'],
  ['Entertainment', '🎟', '#00c2c7'],
  ['Cinema', '🎬', '#39a0a6'],
  ['Games', '🎮', '#0a7d83'],
  ['Clothes', '👕', '#bb8009'],
  ['Electronics', '💻', '#7d4e00'],
  ['Gifts', '🎁', '#e0b660'],
  ['Shopping', '🛍', '#d29922'],
  ['Health & sport', '💊', '#db61a2'],
  ['Psychotherapy', '🛋', '#a0457e'],
  ['Personal care', '🪥', '#f0a3c8'],
  ['Education', '🎓', '#ffa198'],
  ['Subscriptions & services', '🧾', '#ffdf5d'],
  ['AI subscriptions', '🤖', '#b8a300'],
  ['Relationships', '💝', '#ff6b9d'],
  ['Government & taxes', '🏛', '#8b949e'],
  ['Fees', '🏦', '#6e7681'],
  ['Mistakes', '🤦', '#a04040'],
  ['Transfers to people', '👥', '#f85149'],
  ['Cash', '💵', '#d0d7de'],
  ['Other', '•', '#4b5560'],
];
// Categories shown side by side as one group (the food: shades of one green; the
// transport: of one blue; the travel: of one purple; the fun: of one teal; the shopping: of one gold; the housing: of one orange; the health: of one pink;
// the subscriptions: of one yellow, the AI ones apart, 01.12.2026) --
// in the donut and the list, ordered by the group's total, then each one's.
const MP_EXP_GROUPS = { 'Travel restaurants': 'Food', 'Travel groceries': 'Food', 'Travel food delivery': 'Food', 'Rent & housing': 'Housing', 'Nizhny flat bills': 'Housing', 'Bills & utilities': 'Housing',
  'Phone & internet': 'Housing', 'Household': 'Housing',
  'Food delivery': 'Food', 'Restaurants & cafés': 'Food', 'Groceries': 'Food',
  'Taxi': 'Transport', 'Public transport': 'Transport', 'Other transport': 'Transport',
  'Flights': 'Travel', 'Intercity trains': 'Travel', 'Hotels': 'Travel', 'Visas': 'Travel', 'Travel entertainment': 'Travel',
  'Travel taxi': 'Travel', 'Travel public transport': 'Travel', 'Travel souvenirs': 'Travel', 'Other travel': 'Travel',
  'Entertainment': 'Fun', 'Games': 'Fun', 'Cinema': 'Fun',
  'Clothes': 'Shopping', 'Electronics': 'Shopping', 'Gifts': 'Shopping', 'Shopping': 'Shopping',
  'Health & sport': 'Health', 'Psychotherapy': 'Health', 'Personal care': 'Health',
  'Subscriptions & services': 'Subscriptions', 'AI subscriptions': 'Subscriptions' };
// The transport and the fun away from home: in Travel, or, the box unticked (the user, 29.12.2026), with the
// transport and the fun at home -- after them in the list, in shades of their colour
const MP_EXP_AWAY = { 'Travel taxi': ['Transport', '#79c0ff'], 'Travel public transport': ['Transport', '#388bfd'], 'Travel entertainment': ['Fun', '#56d4dd'] };
let mpExpAwayInTravel = true;
const mpExpGroupOf = c => (!mpExpAwayInTravel && MP_EXP_AWAY[c]?.[0]) || MP_EXP_GROUPS[c];
function mpExpCatsNow() {
  if (mpExpAwayInTravel) return MP_EXP_CATS;
  const out = MP_EXP_CATS.filter(c => !MP_EXP_AWAY[c[0]]);
  for (const c of MP_EXP_CATS.filter(c => MP_EXP_AWAY[c[0]])) out.splice(out.findLastIndex(x => mpExpGroupOf(x[0]) === MP_EXP_AWAY[c[0]][0]) + 1, 0, c);
  return out;
}
// The income bars' kinds (income_rules' categories), bottom to top
const MP_INCOME_COLORS = { Salary: '#56d4a0', 'Flat rent': '#79c0ff', Interest: '#39c5cf', Coupons: '#e3b341',
  Cashback: '#ff7b72', Other: '#d2a8ff' };
// What's spent day by day, for a part-only bar's frame (the records start in it,
// or it isn't over yet): see where the bars are drawn
const MP_EXP_REGULAR = new Set(['Food delivery', 'Restaurants & cafés', 'Groceries',
  'Taxi', 'Public transport', 'Other transport', 'Health & sport']);
// ... and once a month: the month's payment, or none (one's own flat, grandma's)
// (not the subscriptions: Anthropic's year isn't bought every month; the
// Nizhny Novgorod flat's bills go on wherever one lives)
const MP_EXP_MONTHLY = new Set(['Rent & housing', 'Nizhny flat bills', 'Bills & utilities', 'Phone & internet']);
const MP_EXP_MONTHLY_ANYWHERE = new Set(['Nizhny flat bills']);
// the first days at a new place, left out of the transport's pace: settling in
const MP_EXP_SETTLE_DAYS = 7;
const MP_EXP_TRANSPORT = new Set(['Taxi', 'Public transport', 'Other transport']);
// A group's colour ("by group"): the colour of its main category -- the one
// the group stands for (housing: the rent's orange, not the bills' yellow)
const MP_EXP_GROUP_META = Object.fromEntries(Object.entries({
  Housing: ['🏠', 'Rent & housing'], Food: ['🍽', 'Restaurants & cafés'], Transport: ['🚕', 'Public transport'],
  Travel: ['✈️', 'Visas'], Fun: ['🎟', 'Entertainment'], Shopping: ['🛍', 'Clothes'], Health: ['💊', 'Health & sport'],
  Subscriptions: ['🧾', 'Subscriptions & services'],
}).map(([g, [icon, main]]) => [g, { icon, color: MP_EXP_CATS.find(c => c[0] === main)[2] }]));
// A category's icon and colour (one the page doesn't know yet, or a label of what isn't spending: grey, like Other),
// an income kind's, and the round mark of either: the Expenses list and the account window's feed.
const MP_EXP_META = Object.fromEntries(MP_EXP_CATS.map(c => [c[0], { icon: c[1], color: c[2] }]));
const mpExpMeta = k => MP_EXP_META[k] ?? MP_EXP_GROUP_META[k] ?? { icon: '•', color: '#4b5560' };
const mpIncomeMeta = k => ({ icon: ({ Salary: '💼', 'Flat rent': '🏠' })[k] ?? '💰', color: MP_INCOME_COLORS[k] ?? '#8b949e' });
const mpExpDot = ({ icon, color }) => `<div class="exp-dot" style="background:${color}33;color:${color}">${icon}</div>`;
let mpExpCache = null;
// receipt_lines' columns (migration ...179): the tab's bulk load and the Items dialog's fresh read
// my_qty: of a shared bill's line, how many were mine (migration ...264); read without it while that's not in
const MP_RECEIPT_LINE_COLS_BASE = 'receipt_id, line_no, name_printed, name_en, product_id, qty, unit, unit_price_list, unit_price_paid, line_total, note, is_other, category';
const MP_RECEIPT_LINE_COLS = `${MP_RECEIPT_LINE_COLS_BASE}, my_qty`;
const mpExpFolded = new Set();  // groups folded in the list of the expenses tab
const mpExpOpen = new Set();    // categories open onto their rows -- kept across re-renders
// Every row of a query, four pages at a time: a long history (17 000 expense rows) was read one page after another
async function mpExpPages(q) {
  const out = [];
  for (let from = 0; ; from += 4000) {
    const parts = await Promise.all([0, 1, 2, 3].map(i => q().range(from + i * 1000, from + i * 1000 + 999)));
    for (const { data, error } of parts) {
      if (error) throw new Error(error.message);
      out.push(...data);
      if (data.length < 1000) return out;
    }
  }
}
// What the rows of any period are read with, the same for all of them: the rates, the notes, the
// places, the times set by hand, the receipts, the chains. Loaded once with the tab and shared by
// the history's spans (mpExpCache.refs) -- each span read them anew, most of a load's requests
// (12.12.2026). An edit by hand goes into them too (mpExpEdited), else a span that comes after it
// would bring the old value back. failed: a query of them didn't answer -- the next span asks again.
async function mpExpLoadRefs() {
  const page = mpExpPages;
  let failed = false;
  const none = v => () => { failed = true; return v; };
  const bank = cols => sb.from('bank_transactions').select(cols);
  const [eur, rub, { data: periods }, notes, placed, timed, ownAcc, placeList, receiptsList, receiptLineRows, chains, incomeExpect, tripRows, tripCityRows, tripMoves, legPays, airports, allLegs, rideLegs, stayPays, revTimes, transit] = await Promise.all([
    // for showing in euros or roubles
    ...['EUR', 'RUB'].map(c => page(() => sb.from('fx_history').select('day, usd_per_unit').eq('currency', c).order('day'))),
    // where one was, with whom (migration 128); none yet or no table: no bands
    sb.from('life_periods').select('start_day, end_day, place, company, note').order('start_day'),
    // the notes, out and in, from the rows themselves (bank_transactions.expense_note):
    // expenses.note is refresh_expenses' copy, behind a note just written until the next run
    page(() => bank('external_source, external_id, expense_note').not('expense_note', 'is', null).order('id')).catch(none([])),
    // where a payment was made (migration 163): no column yet -- no places
    // and, a delivery, where it was brought to (migration 165): no column yet -- the place alone
    page(() => bank('external_source, external_id, place_id, delivery_place_id, from:places!place_id(name, url, country, lat, lng), to:places!delivery_place_id(name, url)').or('place_id.not.is.null,delivery_place_id.not.is.null').order('id'))
      .catch(() => page(() => bank('external_source, external_id, from:places!place_id(name, url)').not('place_id', 'is', null).order('id')).catch(none([]))),
    // a time set by hand -- the statement has the day only (migrations 166, 167)
    page(() => bank('external_source, external_id, authorized_at, authorized_approx').not('authorized_at', 'is', null).order('id')).catch(none([])),
    // a receipt's own row: its account
    page(() => bank('external_id, account, product').eq('external_source', 'receipt_csv').order('id')).catch(none([])),
    // the places one's rows can be set to (the Place column's picker)
    page(() => sb.from('places').select('id, name, lat, lng, url, google_id, city, street, house, country').order('name'))
      .catch(() => page(() => sb.from('places').select('id, name, lat, lng, url, google_id').order('name')).catch(none([]))),
    // the receipt in force for a row out, with its lines (migration ...179,
    // design: docs/items-design.md, not tracked in git): none yet or no table
    // -- the items cell just offers "add items"
    // bill_total: a shared bill's printed total (migration ...264); read without it while that's not in
    page(() => sb.from('receipts_active').select('id, tx_source, tx_external_id, source, chain, store_printed, currency, note, receipt_key, purchased_on, purchased_at, city, country, bill_total'))
      .catch(() => page(() => sb.from('receipts_active').select('id, tx_source, tx_external_id, source, chain, store_printed, currency, note, receipt_key, purchased_on')).catch(none([]))),
    page(() => sb.from('receipt_lines').select(MP_RECEIPT_LINE_COLS).order('line_no'))
      .catch(() => page(() => sb.from('receipt_lines').select(MP_RECEIPT_LINE_COLS_BASE).order('line_no')).catch(none([]))),
    // rows that are one move in several steps (migration 160): none yet or no table -- no chains
    page(() => sb.from('expense_chains').select('external_source, external_id, chain')).catch(none([])),
    // the income one expects (migration 161): none yet or no table -- the income bars unframed
    page(() => sb.from('income_expectations').select('category, amount, currency, from_day, to_day')).catch(none([])),
    // a row's trip, as the Trips tab finds it (mpTripsSpend): its flag by the row (18.12.2026) -- the
    // trips, their cities, the expenses put in one by hand, the tickets' legs and the airports' countries
    page(() => sb.from('trips').select('*').order('start_day').order('id')).catch(none([])),
    page(() => sb.from('trip_cities').select('trip_id, city, start_day, end_day').order('start_day').order('id')).catch(() => []),
    page(() => sb.from('trip_expense_moves').select('external_source, external_id, trip_id').order('created_at')).catch(() => []),
    page(() => sb.from('travel_leg_payments').select('tx_source, tx_external_id, kind, leg:travel_legs(id, day, trip_id, shared_trip_id, from_iata, to_iata, mode, from_place, to_place, number, departs_at, refunded_at)').eq('kind', 'payment').order('id')).catch(() => []),
    page(() => sb.from('airports').select('iata, country, lat, lon').order('iata')).catch(() => []),
    page(() => sb.from('travel_legs').select('day, mode, from_iata, to_iata, departs_at, arrives_at').is('refunded_at', null).order('day').order('id')).catch(() => []),
    // a ride's legs (migration ...348): none yet or no table -- its place and where it went alone
    page(() => sb.from('ride_legs').select('tx_source, tx_external_id, seq, mode, line, stops, path, departs_at, departs_approx, arrives_at, arrives_approx').order('id')).catch(() => []),
    // the hotels' stays (migration ...349): a hotel's payment is its stay's trip's
    page(() => sb.from('hotel_stay_payments').select('tx_source, tx_external_id, kind, stay:hotel_stays(check_in, check_out, trip_id, country, city)').eq('kind', 'payment').order('id')).catch(() => []),
    page(() => sb.from('revolut_payment_times').select('external_id,started_utc').order('external_id')).catch(none([])),
    page(() => sb.from('transit_card_ledger').select('card_id,name,currency,opening_balance,id,day,seq,description,amount,balance')
      .order('card_id').order('day').order('seq')).catch(() => null),
  ]);
  const rates = { EUR: eur.map(r => [r.day, Number(r.usd_per_unit)]), RUB: rub.map(r => [r.day, Number(r.usd_per_unit)]) };
  const usdPer = (c, day) => {
    if (c === 'USD') return 1;
    const rs = rates[c];
    if (!rs?.length) return NaN;
    let lo = 0, hi = rs.length - 1, rate = rs[0][1];
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (rs[mid][0] <= day) { rate = rs[mid][1]; lo = mid + 1; } else hi = mid - 1; }
    return rate;
  };
  const linesByReceipt = new Map();
  for (const l of receiptLineRows || []) {
    if (!linesByReceipt.has(l.receipt_id)) linesByReceipt.set(l.receipt_id, []);
    linesByReceipt.get(l.receipt_id).push(l);
  }
  const receiptOf = new Map((receiptsList || []).map(r => [`${r.tx_source}|${r.tx_external_id}`,
    { id: r.id, source: r.source, chain: r.chain, store: r.store_printed, currency: r.currency, note: r.note, key: r.receipt_key, day: r.purchased_on,
      purchasedAt: r.purchased_at, city: r.city, country: r.country, billTotal: r.bill_total ?? null, lines: linesByReceipt.get(r.id) || [] }]));
  // A fully repaid purchase has only a 'Bought for others' expense.
  // Keep its bank category for the zero-cost visit in the category list.
  const repaid = [...receiptOf].filter(([, r]) => r.billTotal != null && r.lines.length
    && r.lines.every(l => l.my_qty != null && Number(l.my_qty) === 0 && Number(l.line_total) === 0));
  for (let i = 0; i < repaid.length; i += 50) {
    const ids = repaid.slice(i, i + 50).map(([k]) => k.slice(k.indexOf('|') + 1));
    const { data, error } = await bank('external_source,external_id,expense_category').in('external_id', ids);
    if (error) failed = true;
    for (const b of data || []) {
      const receipt = receiptOf.get(`${b.external_source}|${b.external_id}`);
      if (receipt) receipt.repaidCat = b.expense_category || 'Other';
    }
  }
  const keyed = (rows, v) => new Map(rows.map(r => [`${r.external_source}|${r.external_id}`, v(r)]));
  const countryOf = new Map((airports || []).map(a => [a.iata, a.country]));
  const legs = new Map(), trains = new Map();
  for (const lp of (legPays || []).filter(x => x.leg)) {
    const k = `${lp.tx_source}|${lp.tx_external_id}`;
    if (lp.leg.mode === 'train' && !lp.leg.refunded_at) {
      if (!trains.has(k)) trains.set(k, []);
      trains.get(k).push(lp.leg);
    }
    if (!legs.has(k)) legs.set(k, []);
    legs.get(k).push({ day: lp.leg.day, trip_id: lp.leg.trip_id, shared_trip_id: lp.leg.shared_trip_id || null,
      from: countryOf.get(lp.leg.from_iata) || null, to: countryOf.get(lp.leg.to_iata) || null });
  }
  for (const list of trains.values()) list.sort((a, b) => a.day.localeCompare(b.day)
    || (a.departs_at && b.departs_at ? Date.parse(a.departs_at) - Date.parse(b.departs_at) : a.id - b.id));
  for (const p of (stayPays || []).filter(x => x.stay)) {
    const k = `${p.tx_source}|${p.tx_external_id}`;
    legs.set(k, [...(legs.get(k) || []), mpTripStayLeg(p.stay)]);
  }
  const tripInputs = { trips: mpExpTripsNow(tripRows || [], allLegs || [], countryOf, periods || []), cities: tripCityRows || [], legs, flights: typeof mpTripFlightTimes === 'function' ? mpTripFlightTimes(allLegs || [], countryOf, airports || []) : [],
    moves: new Map((tripMoves || []).map(m => [`${m.external_source}|${m.external_id}`, m.trip_id])) };
  const timedFlights = (allLegs || []).filter(l => l.mode === 'plane' && l.departs_at && l.arrives_at)
    .map(l => ({ out: Date.parse(l.departs_at), end: Date.parse(l.arrives_at), country: countryOf.get(l.to_iata),
      origin: l.from_iata, destination: l.to_iata,
      from: MP_AIRPORT_TZ[l.from_iata], to: MP_AIRPORT_TZ[l.to_iata] })).sort((a,b) => a.out - b.out);
  const revolutTime = new Map(revTimes.map(t => [t.external_id, Date.parse(t.started_utc)]));
  return { failed, trains, transit, timedFlights, revolutTime, usdPer, placeList, receiptOf, periods: periods || [], incomeExpect, tripInputs,
    rideOf: mpRidesByRow(rideLegs || []), noteOf: keyed(notes, n => n.expense_note), placeOf: keyed(placed, p => p), timeOf: keyed(timed, t => t),
    ownAccOf: new Map(ownAcc.map(t => [t.external_id, t])), chainOf: keyed(chains, c => c.chain) };
}
// The trips as the Trips tab would keep them now, without waiting for it to be opened: the ones found
// from the spending set by their tickets, and a trip by a ticket alone (mpTripsByTickets) -- the
// Trips tab writes them, here they're only worked out (a new one with an id of its own, below 0)
function mpExpTripsNow(kept, legs, countryOf, periods) {
  if (typeof mpTripsByTickets !== 'function' || typeof mpTripsMerge !== 'function') return kept;
  const found = kept.filter(t => t.found && !t.edited && !t.hidden).map(t => ({ country: t.country, start_day: t.start_day, end_day: t.end_day }));
  const { insert, update = [], remove } = mpTripsMerge(mpTripsByTickets(found, legs, countryOf, periods), kept);
  const moved = new Map(update.map(u => [u.id, u]));
  return [...kept.filter(t => !remove.includes(t.id)).map(t => ({ ...t, ...moved.get(t.id) })),
    ...insert.map((t, i) => ({ ...t, id: -1 - i }))];
}
// A row's note, place, time or account (which: noteOf, placeOf, timeOf, ownAccOf) set by hand,
// for the spans of the history still to come
function mpExpEdited(which, key, value) { mpExpCache?.refs?.[which].set(key, value); }
// range {from, to} (YYYY-MM-DD): only the rows of that period; null: the whole history.
// shared: gives the lookups the tab has (mpExpLoadRefs); without it they're read anew
async function mpExpLoad(range, shared) {
  const page = mpExpPages;
  const within = (b, col) => (range ? b.gte(col, range.from).lte(col, range.to) : b);
  const [rows, inc, pairs, unpairedIn, own] = await Promise.all([
    page(() => within(sb.from('expenses')
      .select('id, day, paid_day, paid_at, account, description, amount, currency, usd, category, counted, extrapolated, note, external_source, external_id, receipt_split'), 'day')
      .order('day').order('id')),
    // income (migration 141): none yet or no table -- no line
    // page by page: the interest a day (savings, money market funds) runs past 1000 rows
    // (the timed view of migration ...188; the plain table until it's applied)
    page(() => within(sb.from('income_timed').select('day, account, usd, category, description, amount, currency, external_source, external_id, clock'), 'day').order('day').order('id'))
      .catch(() => page(() => sb.from('income_report').select('day, account, usd, category, description, amount, currency, external_source, external_id').order('day').order('id')).catch(() => [])),
    // the pairs that net out, and the money in that's no income, no refund, no
    // pair's leg (kept by refresh_expenses, migration 156): none yet -- the rows out alone
    page(() => within(sb.from('transfer_pair_timed').select('*'), 'out_day').order('pair_id'))
      .catch(() => page(() => within(sb.from('transfer_pair_report').select('*'), 'out_day').order('pair_id')).catch(() => [])),
    page(() => within(sb.from('unpaired_in_timed').select('*'), 'day').order('external_source').order('external_id'))
      .catch(() => page(() => sb.from('unpaired_in_rows').select('*').order('external_source').order('external_id')).catch(() => [])),
    shared ? null : mpExpLoadRefs(),
  ]);
  // taken only now, nothing awaited after it: an edit made while the rows were coming is in them
  const refs = own || shared();
  const { usdPer, placeList, receiptOf, periods, incomeExpect, noteOf, placeOf, timeOf, ownAccOf, chainOf, rideOf } = refs;
  const spent = [], skipped = [];
  for (const r of rows) {
    // the time as the statement gives it (stored as UTC, shown as is); none for
    // 00:00 -- a statement with no time
    const at = r.paid_at ? r.paid_at.slice(11, 16) : '';
    const row = { id: r.id, day: r.day, paid_day: r.paid_day, tx_date: r.day, at: at === '00:00' ? '' : at, ts: r.paid_at || r.day, account: r.account, description: r.description,
      amt: Number(r.amount), ccy: r.currency, usd: r.usd == null ? NaN : Number(r.usd), cat: r.category,
      extrapolated: r.extrapolated, note: r.note, src: r.external_source, xid: r.external_id,
      // a receipt's lines of another category, split off the purchase (migration ...255)
      split: !!r.receipt_split };
    (r.counted ? spent : skipped).push(row);
  }
  for (const r of [...spent, ...skipped]) { const k = `${r.src}|${r.xid}`; if (noteOf.has(k)) r.note = noteOf.get(k); }
  for (const r of inc) { r.src = r.external_source; r.xid = r.external_id; r.note = noteOf.get(`${r.src}|${r.xid}`) || null; }
  for (const r of [...spent, ...skipped, ...inc]) {
    const p = placeOf.get(`${r.src}|${r.xid}`);
    if (r.cat === 'Bought for others') r.repaidCat = receiptOf.get(`${r.src}|${r.xid}`)?.repaidCat;
    r.place = p?.from || null;
    r.deliveredTo = p?.to || null;
    r.placeId = p?.place_id ?? null;
    r.deliveredToId = p?.delivery_place_id ?? null;
    r.ride = rideOf?.get(`${r.src}|${r.xid}`) || null;
    // Only ticketed trains, never infer a long-distance journey from the merchant.
    if (!r.ride && !r.split && r.cat !== 'Mistakes' && r.amt > 0) {
      r.trains = refs.trains?.get(`${r.src}|${r.xid}`);
      if (['Travel public transport', 'Other transport', 'Public transport'].includes(r.cat) && r.trains?.some(leg => {
        const ends = mpTripLegPoints(leg);
        return ends && ends.from.name !== ends.to.name;
      })) r.cat = 'Intercity trains';
    }
  }
  // no time in the statement: its ride's
  for (const r of [...spent, ...skipped]) {
    const t = !r.at && r.ride && mpRideTime(r.ride);
    if (t) Object.assign(r, t, { rideTime: true });
  }
  // a time set by hand: it's the row's time, "~" before it when a guess; none yet -- the statement's
  for (const r of [...spent, ...skipped]) {
    const t = timeOf.get(`${r.src}|${r.xid}`);
    if (!t) continue;
    r.at = t.authorized_at.slice(11, 16);
    r.ts = t.authorized_at;
    r.handTime = true;
    r.approx = !!t.authorized_approx;
  }
  // a receipt's own row: its account is its own (unknown or set by hand) -- or the bank's, when a
  // pending hold stands under it (migration ...266); that one isn't changed by hand
  for (const r of [...spent, ...skipped]) {
    if (r.src === 'receipt_csv') {
      const own = ownAccOf.get(r.xid);
      r.accountOwn = r.account === (own?.account ?? '<unknown>');
      if (r.accountOwn) r.cardProduct = own?.product;
    }
  }
  // a place shown by its name, with as much of its address as tells it from another of that name
  for (const r of [...spent, ...skipped, ...inc]) {
    const from = placeList.find(p => p.id === r.placeId), to = placeList.find(p => p.id === r.deliveredToId);
    if (from) r.place = { name: mpPlaceLabel(from, placeList), url: from.url };
    if (to) r.deliveredTo = { name: mpPlaceLabel(to, placeList), url: to.url };
  }
  // the statement's time of the income rows and of the transfer legs (their
  // tables have none): from the bank row, by its day; 00:00 is no time
  // the time of each bank row, from the timed views (migration ...188): none for 00:00
  const clockOf = new Map();
  const putClock = (src, id, clock) => { if (src && id && clock && clock !== '00:00') clockOf.set(`${src}|${id}`, clock); };
  for (const r of inc) putClock(r.external_source, r.external_id, r.clock);
  for (const p of pairs) { putClock(p.out_source, p.out_id, p.out_clock); putClock(p.in_source, p.in_id, p.in_clock); }
  for (const r of unpairedIn) putClock(r.external_source, r.external_id, r.clock);
  for (const r of inc) {
    const at = clockOf.get(`${r.src}|${r.xid}`);
    if (at) { r.at = at; r.ts = `${r.day} ${at}`; }
  }
  for (const r of unpairedIn) {
    r.src = r.external_source; r.xid = r.external_id;
    const at = clockOf.get(`${r.src}|${r.xid}`);
    if (at) { r.at = at; r.ts = `${r.day} ${at}`; }
  }
  return { spent, skipped, refs, usdPer, placeList, receiptOf, periods, incomeDays: mpExpIncomeDays(inc), incomeRows: inc,
    pairs, unpairedIn, incomeExpect, clockOf, chainOf, range };
}
// Income over the days it was earned in: each payment over the days since the
// one before it from the same source (account and kind) -- a salary paid on
// the 28th-30th would fall in one month twice and in the next not at all, a
// month's back pay all in one; a first payment over the source's usual gap.
// At most 120 days. -> [{day, usd, paid}], paid: the payment's day, for its rate.
// A card payment's merchant alone, as Revolut shows it: TBC writes "POS - SPAR,
// 29.78 GEL, Oct 30 2026 12:00AM, <its category>, MCC: 5411, VISA, 4315..." --
// the row keeps it (the day it was made, the MCC come from it), the table shows
// "SPAR", the whole text on hover. Booked from 18.12.2026 on it reads "გადახდა - SPAR,
// ბარათი VISA Wallet, ტრანზაქციის თანხა 14.19 GEL, 2026-12-15 00:00:00, ..." ("განაღდება - ATM ...": cash).
// A forecast of a period not over yet, into expense_forecasts (migration ...154):
// one row a day per period and currency, the day's last drawing kept --
// written once a drawing, not again for the same numbers.
const mpExpForecastsKept = new Map();
function mpExpKeepForecast(x) {
  const madeOn = mpIsoDay(new Date());
  const key = [madeOn, x.step, x.period, x.ccy].join('|');
  const row = { made_on: madeOn, step: x.step, period: x.period, period_from: x.from, period_to: x.to, currency: x.ccy,
    actual: +x.actual.toFixed(2), projected: +x.projected.toFixed(2), parts: x.parts };
  const sig = JSON.stringify(row);
  if (mpExpForecastsKept.get(key) === sig) return;
  mpExpForecastsKept.set(key, sig);
  sb.from('expense_forecasts').upsert(row, { onConflict: 'user_id,made_on,step,period,currency' })
    .then(({ error }) => { if (error) console.warn('expense forecast not kept:', error.message); });
}
function mpShortDesc(d) {
  const m = String(d || '').match(/^POS(?: wallet)? - (.+?), [\d.]+ [A-Z]{3}, [A-Z][a-z]{2}\s+\d{1,2} \d{4}\s+\d{1,2}:\d{2}[AP]M,/)
    || String(d || '').match(/^(?:გადახდა|განაღდება) - (.+?), ბარათი [^,]+, ტრანზაქციის თანხა [\d.,]+ [A-Z]{3}, \d{4}-\d{2}-\d{2} /);
  return m ? m[1] : d;
}
function mpExpIncomeDays(rows) {
  const DAY = 86400000, out = [], bySource = new Map();
  for (const r of rows) {
    if (r.usd == null || !Number.isFinite(Number(r.usd))) continue;
    const k = r.account + '\u0000' + r.category;
    if (!bySource.has(k)) bySource.set(k, new Map());
    const days = bySource.get(k);
    days.set(r.day, (days.get(r.day) || 0) + Number(r.usd));
  }
  for (const [key, days] of bySource) {
    const cat = key.split('\u0000')[1];
    const list = [...days].sort((a, b) => a[0].localeCompare(b[0]));
    // a salary is the month it's for, spread over that month: paid by the
    // 12th, the month before (Russia's "расчёт" on the 5th-10th, Serbia's
    // "zarada za" on the 4th-7th), else the month it's paid in (the advance on
    // the 20th, Cyprus' payroll at the month's end, December's paid before the
    // New Year). Spread over the days since the payment before instead, a
    // payday moving by a few days put bits of two salaries into one month -- a
    // steady 5 818 EUR showed as 5 433 to 6 163, the December paid on the
    // 27th made a December of three and a January of one (02.11.2026)
    // Paid in cash (EvenBet, on the 8th and the 25th) it's both halves of the
    // month it's paid in: the cut from 2 x 1 900 to 2 x 900 EUR came in
    // September 2024 at once, the 8th as the month before made August half and half.
    // Paid after the 25th it's the next month's early-month part, given ahead of
    // the New Year (458 EUR on 27.12.2024: no early-January one, a December of
    // three payments and a January of one)
    // A flat's rent is a month's, the month it's paid in: spread over the days
    // since the payment before, the 17 000 RUB of 04.12.2018 after three months
    // with none on record made each of them a third of a rent (03.11.2026)
    const rent = key.endsWith('\u0000Flat rent');
    // Two rents in a month by a month with none: one of them is that month's
    // ("бывало что сразу за несколько месяцев платили"): the later one the next
    // month's, else the earlier one the month before's (07.03 and 20.03.2020
    // with no February: 07.03 is February's)
    const rentMonth = new Map();
    if (rent) {
      const monthPlus = (ym, k) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + k, 1)).toISOString().slice(0, 7);
      const byMonth = new Map();
      list.forEach(([d]) => byMonth.set(d.slice(0, 7), [...(byMonth.get(d.slice(0, 7)) || []), d]));
      const used = new Set(byMonth.keys());
      for (const [ym, ds] of byMonth) {
        if (ds.length < 2) continue;
        const next = monthPlus(ym, 1), prev = monthPlus(ym, -1);
        if (!used.has(next)) { rentMonth.set(ds.at(-1), next); used.add(next); }
        else if (!used.has(prev)) { rentMonth.set(ds[0], prev); used.add(prev); }
      }
    }
    if (key.endsWith('\u0000Salary') || rent) {
      const byPayMonth = key.startsWith('cash\u0000');
      for (const [d, usd] of list) {
        const [y, m, dd] = (rentMonth.get(d) ? rentMonth.get(d) + '-01' : d).split('-').map(Number);
        const shift = rent ? 0 : byPayMonth ? (dd > 25 ? 1 : 0) : (dd <= 12 ? -1 : 0);
        const first = new Date(Date.UTC(y, m - 1 + shift, 1));
        const n = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
        const mo = first.toISOString().slice(0, 8);
        for (let k = 1; k <= n; k++) out.push({ day: `${mo}${String(k).padStart(2, '0')}`, usd: usd / n, paid: d, cat });
      }
      continue;
    }
    const gaps = list.slice(1).map(([d], i) => (Date.parse(d) - Date.parse(list[i][0])) / DAY).sort((a, b) => a - b);
    const usual = gaps.length ? gaps[gaps.length >> 1] : 1;
    list.forEach(([d, usd], i) => {
      const n = Math.max(1, Math.min(120, Math.round(i ? (Date.parse(d) - Date.parse(list[i - 1][0])) / DAY : usual)));
      for (let k = 0; k < n; k++) out.push({ day: new Date(Date.parse(d) - k * DAY).toISOString().slice(0, 10), usd: usd / n, paid: d, cat });
    });
  }
  return out;
}
function mpExpRange() {
  const mode = document.getElementById('exp_period').value;
  const from = document.getElementById('exp_from').value, to = document.getElementById('exp_to').value;
  return { mode, from, to };
}
// The period ending in the month of `anchor` (YYYY-MM-DD) for the chosen mode;
// a month and a year end on the day of `anchor` itself (today: 29.09.2026 -
// 28.10.2026, 29.10.2025 - 28.10.2026).
function mpExpSetPeriod(mode, anchor) {
  const [y, m, d] = anchor.split('-').map(Number);
  const iso = (yy, mm, dd) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10);
  let from, to;
  if (mode === 'year') { from = iso(y - 1, m, d + 1); to = anchor; }
  else if (mode === 'cmonth') { from = iso(y, m, 1); to = iso(y, m + 1, 0); }
  else if (mode === 'month') { from = iso(y, m - 1, d + 1); to = anchor; }
  else if (mode === 'cyear') {
    // the calendar year of `anchor`, to today at most
    const today = new Date().toISOString().slice(0, 10);
    from = iso(y, 1, 1); to = iso(y, 12, 31);
    if (to > today) to = today;
  } else {
    const months = mode === '3m' ? 3 : 1;
    from = iso(y, m - months + 1, 1); to = iso(y, m + 1, 0);
  }
  document.getElementById('exp_from').value = from;
  document.getElementById('exp_to').value = to;
}
// The days with a record: from the first one to today -- a period wholly
// outside them is empty, ‹ › don't go there
function mpExpBounds() {
  const today = new Date().toISOString().slice(0, 10);
  // the first record of the whole history, known at once (mpExpEarliest), not only of the rows loaded
  const first = mpExpFirstDay || (mpExpCache?.spent || []).reduce((m, r) => (r.day < m ? r.day : m), today);
  return { first, today };
}
// the day of the earliest expense row, asked at once when the tab opens (first priority,
// not behind the period's load); the back button and the date pickers wait for it only
let mpExpFirstDay = null, mpExpFirstDayAsked = false;
function mpExpAskFirstDay() {
  if (mpExpFirstDayAsked) return;
  mpExpFirstDayAsked = true;
  mpExpEarliest().then(d => { mpExpFirstDay = d; mpExpUpdateNav(); }).catch(() => {});
}
async function mpExpEarliest() {
  const { data, error } = await sb.from('expenses').select('day').order('day').limit(1);
  if (error) throw new Error(error.message);
  return data?.[0]?.day || null;
}
function mpExpUpdateNav() {
  const { from, to } = mpExpRange();
  const { first, today } = mpExpBounds();
  document.getElementById('exp_prev').disabled = !from || from <= first;
  document.getElementById('exp_next').disabled = !to || to >= today;
  // the date pickers: no day, month or year past today or before the first record
  for (const id of ['exp_from', 'exp_to']) Object.assign(document.getElementById(id), { min: first, max: today });
}
function mpExpShift(dir) {
  const { mode, from, to } = mpExpRange();
  if (!from || !to) return;
  if (dir > 0 ? to >= mpExpBounds().today : from <= mpExpBounds().first) return;
  if (mode === 'custom') {
    const len = Date.parse(to) - Date.parse(from) + 86400000;
    const f = new Date(Date.parse(from) + dir * len), t = new Date(Date.parse(to) + dir * len);
    document.getElementById('exp_from').value = f.toISOString().slice(0, 10);
    document.getElementById('exp_to').value = t.toISOString().slice(0, 10);
  } else {
    const months = mode === 'year' || mode === 'cyear' ? 12 : mode === '3m' ? 3 : 1;
    const [y, m, d] = to.split('-').map(Number);
    // the same day of the month (the last one for a month too short: 31.03 -> 28.02)
    const last = new Date(Date.UTC(y, m + dir * months, 0)).getUTCDate();
    const day = mode === 'year' || mode === 'month' ? Math.min(d, last) : 1;
    mpExpSetPeriod(mode, new Date(Date.UTC(y, m - 1 + dir * months, day)).toISOString().slice(0, 10));
  }
  mpRenderExpenses();
}
// The bars by month / year to today: "this year", "-1 year", ... -> their days
const mpExpRollingDays = new Map();
function mpExpBucketDays(b) {
  if (mpExpRollingDays.has(b)) return mpExpRollingDays.get(b);
  const q = b.match(/^(\d{4}) Q(\d)$/);
  const [y, m0, n] = q ? [Number(q[1]), (q[2] - 1) * 3, 3] : /^\d{4}$/.test(b) ? [Number(b), 0, 12] : [Number(b.slice(0, 4)), b.slice(5, 7) - 1, 1];
  const iso = (mm, dd) => new Date(Date.UTC(y, mm, dd)).toISOString().slice(0, 10);
  return [iso(m0, 1), iso(m0 + n, 0)];
}
// A Google Maps link's place (migration 163): its name, point, Google's id.
// A link to a bare point on the map ("/maps/@41.70,44.78,21z" -- a place
// the map doesn't know) gives the point alone, the name is one's own.
function mpPlaceFromLink(url) {
  if (/yandex\.[a-z.]+\/maps\//.test(url)) return mpPlaceFromYandexLink(url);
  if (!/google\.[a-z.]+\/maps\//.test(url)) return null;
  // a search's link (/maps/search/Superdry/@51.89,-0.36,10z) has no place in it, only the map
  // it was typed over: its centre was taken for the shop (08.12.2026: Superdry at Stansted put
  // near Luton)
  if (/\/maps\/search\//.test(url) && !/!3d-?[\d.]+!4d/.test(url)) return null;
  const name = url.match(/\/maps\/place\/([^/]+)/);
  // the place's own point (!3d<lat>!4d<lng>), else the map's centre (@lat,lng);
  // a link from one place to another lists both -- the last is the one shown
  const pt = [...url.matchAll(/!3d(-?[\d.]+)!4d(-?[\d.]+)/g)].pop() || url.match(/@(-?[\d.]+),(-?[\d.]+)/);
  let clean = url;
  try { const u = new URL(url); u.search = ''; clean = u.toString(); } catch { /* as written */ }
  const gid = [...url.matchAll(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/gi)].pop();
  if (!name && !pt) return null;
  return { name: name ? decodeURIComponent(name[1].replace(/\+/g, ' ')) : '', lat: pt ? Number(pt[1]) : null, lng: pt ? Number(pt[2]) : null, url: clean, google_id: gid ? gid[1] : null };
}
// A full Yandex Maps link without the server (08.12.2026): the point it marks (whatshere / pt),
// else the map's centre (ll -- lng,lat, near the place, not on it). The name is on the
// organisation's page, which resolve-map-link reads.
function mpPlaceFromYandexLink(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const q = u.searchParams;
  const pt = (q.get('whatshere[point]') || q.get('poi[point]') || q.get('pt') || q.get('ll') || '').match(/^(-?[\d.]+),(-?[\d.]+)/);
  if (!pt) return null;
  const org = u.pathname.match(/\/org\/(?:[^/]+\/)?(\d+)/);
  u.search = '';
  return { name: '', lat: Number(pt[2]), lng: Number(pt[1]), url: org ? u.toString() : url, google_id: null };
}
// A place's name, and when another has the same name, its address from the
// city on, as far as it takes to tell them apart: the city, then the street,
// then the house ("Spar · Tbilisi, Merab Kostava Street"); with no address to
// tell by, its point.
function mpPlaceLabel(p, list) {
  const same = list.filter(o => o.id !== p.id && o.name.toLowerCase() === p.name.toLowerCase());
  if (!same.length) return p.name;
  const addr = (o, n) => [o.city, [o.street, n > 2 ? o.house : ''].filter(Boolean).join(' ')].slice(0, n > 1 ? 2 : 1).filter(Boolean).join(', ');
  for (const n of [1, 2, 3]) {
    const mine = addr(p, n);
    if (mine && same.every(o => addr(o, n) !== mine)) return `${p.name} · ${mine}`;
  }
  const full = addr(p, 3);
  return p.lat != null ? `${p.name} · ${full ? full + ', ' : ''}${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}` : `${p.name}${full ? ' · ' + full : ''}`;
}
// A write of the page's, tried again while the database is busy (28.11.2026): a capital refresh
// rewriting the expenses holds their rows about half a minute -- the write timed out (57014) or the
// gateway dropped it ("Failed to fetch", the place saved and the row's update lost); again every 3 s
// for up to 90 s, the Save button telling so. (The writes are updates and upserts: the same twice is
// the same.)
async function mpWriteRetry(run, btn) {
  const t0 = Date.now(), label = btn?.textContent;
  if (btn) btn.disabled = true;
  try {
    for (;;) {
      let res;
      try { res = await run(); } catch (err) { res = { error: { message: String(err?.message || err) } }; }
      const e = res?.error;
      const busy = e && (e.code === '57014' || e.code === '55P03' || /statement timeout|lock timeout|Failed to fetch|NetworkError|Load failed/i.test(e.message || ''));
      if (!busy || Date.now() - t0 > 90000) return res;
      if (btn) btn.textContent = 'Saving… the database is busy';
      await new Promise(r => setTimeout(r, 3000));
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}
// A short Google Maps link opened to the full one, by the resolve-map-link function
// (the browser can't follow goo.gl's redirect itself).
async function mpOpenShortMapLink(url) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new Error('sign in first');
  const res = await fetch(`${SUPABASE_URL}/functions/v1/resolve-map-link`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  const r = await res.json();
  if (!res.ok) throw new Error(r.error || res.statusText);
  return r;
}
// The city of a Nominatim address. London comes as its parts ("City of Westminster", "City of London",
// "Greater London", a borough): all are London (the user, 21.12.2026)
function mpCityName(a) {
  const city = a.city || a.town || a.village || '';
  return a.country_code === 'gb' && /^(City of Westminster|City of London|Greater London|(Royal |London )+Borough of .+)$/.test(city) ? 'London' : city;
}
// Nominatim sometimes never answers (21.12.2026: "Finding the address…" stayed on): 6 seconds, then once more
const mpNominatim = async url => {
  const get = () => fetch(url, { signal: AbortSignal.timeout(6000) });
  const res = await get().catch(() => null);
  return res?.ok ? res : get();
};
// A point's address, from OpenStreetMap (Nominatim): city, street, house.
// The nearest object can have no street (07.12.2026: SPAR at Nyugati tér, Budapest -- the point
// fell on a nameless square, so no street and no house). Then the place itself, by its name,
// within ~100 m of the point (Spar, Nyugati tér 1-2), gives the address.
async function mpAddressAt(lat, lng, name) {
  const pick = a => ({ city: mpCityName(a), street: a.road || a.pedestrian || a.square || '', house: a.house_number || '', country: (a.country_code || '').toUpperCase() });
  const res = await mpNominatim(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=en`);
  const near = res.ok ? pick((await res.json()).address || {}) : null;
  if (near?.street && near.house) return near;
  const word = (name || '').split(/\s+/)[0];
  if (!word) return near;
  const d = 0.001;
  const s = await mpNominatim(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&accept-language=en&bounded=1&q=${encodeURIComponent(word)}`
    + `&viewbox=${lng - d},${lat + d},${lng + d},${lat - d}`).catch(() => null);
  const hits = s?.ok ? await s.json() : [];
  const hit = hits.map(h => ({ h, dist: (h.lat - lat) ** 2 + (h.lon - lng) ** 2 })).sort((x, y) => x.dist - y.dist)[0]?.h;
  const own = hit && pick(hit.address || {});
  return own?.street ? { ...own, city: own.city || near?.city || '', country: own.country || near?.country || '' } : near;
}
// A row's place, its own column: the name, a click opens the map (when
// there's a link), under it what tells it from another of its name; a
// delivery's also where it was brought to, on a line of its own ("→ 🏠 ...").
// A row's place and where it went on to: a delivery's home, or a ride's last stop (by its name).
// ride: the row, when its legs are known (r.ride) -- they're shown in place of the two ends.
function mpPlaceHtml(place, to, ride) {
  if (ride?.ride) return mpRideHtml(ride.ride, ride.src, ride.xid);
  if (ride?.trains?.length) return ride.trains.map((leg, i) => {
    const text = mpEscapeHtml(`🚆 ${leg.number ? leg.number + ' ' : ''}${leg.from_place} → ${leg.to_place}`);
    const link = mpTripLegPoints(leg) ? `<a href="#" class="exp-train" data-src="${mpEscapeHtml(ride.src)}" data-xid="${mpEscapeHtml(ride.xid)}" data-index="${i}" title="Show on the map">${text}</a>` : text;
    return `<div>${link}<div class="muted">${mpEscapeHtml(leg.day)}</div></div>`;
  }).join('');
  const one = (p, icon, arrow) => {
    const [name, addr] = [p.name.split(' · ')[0], p.name.split(' · ').slice(1).join(' · ')];
    const text = `${icon} ${mpEscapeHtml(name)}${addr ? `<br><span style="font-size:0.85em;color:#8b949e">${mpEscapeHtml(addr)}</span>` : ''}`;
    // the arrow before "delivered to" is plain text, not part of the link
    return `<div>${arrow ? '→ ' : ''}${p.url
      ? `<a href="${mpEscapeHtml(p.url)}" target="_blank" rel="noopener" style="color:#58a6ff">${text}</a>`
      : `<span>${text}</span>`}</div>`;
  };
  return [place && one(place, '📍'), to && one(to, /airport|metro|station/i.test(to.name) ? '📍' : '🏠', true)].filter(Boolean).join('');
}
// A note's text with its links cut short: a Google Maps place shows as its
// name ("📍 Mugsy's Burger"), any other link as its site; a click opens it.
function mpNoteHtml(note) {
  if (!note) return '✎';
  return note.split(/(https?:\/\/[^\s)]+)/).map((part, i) => {
    if (i % 2 === 0) return mpEscapeHtml(part);
    let label;
    try {
      const u = new URL(part);
      const place = u.pathname.match(/\/maps\/place\/([^/]+)/);
      label = place ? '📍 ' + decodeURIComponent(place[1].replace(/\+/g, ' ')) : '🔗 ' + u.hostname.replace(/^www\./, '');
    } catch { label = '🔗 link'; }
    return `<a href="${mpEscapeHtml(part)}" target="_blank" rel="noopener" style="color:#58a6ff">${mpEscapeHtml(label)}</a>`;
  }).join('');
}
// A row's items (migration ...179, design: docs/items-design.md, not
// tracked in git): a receipt in force shows its line count, the "Other"
// gap flagged if there is one and any unresolved product dimmed; a row
// with none offers to add them by hand.
function mpItemsHtml(receipt) {
  if (!receipt) return '<span style="color:#6a7381">+ items</span>';
  // an Apple order: what it was, by name (its lines are no products)
  if (receipt.source === 'apple') {
    const names = receipt.lines.filter(l => !l.is_other).map(l => l.name_printed);
    return `<span title="${mpEscapeHtml(names.join('\n'))}">🍏 ${mpEscapeHtml(names.slice(0, 2).join(', '))}${names.length > 2 ? ` +${names.length - 2}` : ''}</span>`;
  }
  const n = receipt.lines.filter(l => !l.is_other).length;
  const other = receipt.lines.some(l => l.is_other);
  const unresolved = receipt.lines.some(l => !l.is_other && l.product_id == null);
  return `<span${unresolved ? ' style="color:#d29922" title="a line has no product yet"' : ''}>🧾 ${n} item${n === 1 ? '' : 's'}${other ? ' +' : ''}</span>`;
}
// A row's time next to its date: the statement's, or one set by hand
// (authorized_at, migration 166) -- "~" before a guess (...167). A row
// without a time of its own, or with one set by hand, can get one: a click.
function mpTimeHtml(r) {
  const canSet = r.src && r.src !== 'transit_card' && (!r.at || r.handTime || r.rideTime);
  const attrs = canSet ? ` class="exp-time" data-src="${mpEscapeHtml(r.src)}" data-xid="${mpEscapeHtml(r.xid || '')}" style="color:#6a7381;cursor:pointer"` : ' style="color:#6a7381"';
  if (!r.at) return canSet ? ` <span${attrs} title="Click to set the time">🕒</span>` : '';
  const title = r.rideTime && !r.handTime ? 'время поездки' : r.approx ? 'примерное время, проставлено вручную' : r.handTime ? 'время проставлено вручную' : '';
  return ` <span${attrs}${title ? ` title="${title}"` : ''}>${r.approx ? '~' : ''}${r.at}</span>`;
}
// The tab's rows of one bank row (a row out may be in more than one list).
function mpExpRowsOf(src, xid) {
  return [...(mpExpCache?.spent || []), ...(mpExpCache?.skipped || []), ...(mpExpCache?.incomeRows || [])].filter(r => r.src === src && r.xid === xid);
}
// A small form over the page: fields' HTML in, the form's element out to wire;
// closed by Cancel / Esc / a click outside.
function mpDialog(title, body) {
  let dlg = document.getElementById('mp_dialog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'mp_dialog';
    dlg.style.cssText = 'background:#161b22;color:#e6edf3;border:1px solid #30363d;border-radius:8px;padding:16px 18px;min-width:320px;max-width:min(92vw,460px)';
    document.body.appendChild(dlg);
    mpCloseOutside(dlg);
  }
  dlg.typedIn = false;
  dlg.style.maxWidth = 'min(92vw,460px)';   // a dialog that needs more (the receipt's items) widens itself
  dlg.innerHTML = `<form method="dialog" style="display:flex;flex-direction:column;gap:10px">
    <b>${mpEscapeHtml(title)}</b>${body}
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:4px">
      <button type="button" data-act="cancel">Cancel</button><button type="submit" data-act="save">Save</button></div></form>`;
  dlg.querySelector('[data-act=cancel]').onclick = () => dlg.close();
  dlg.showModal();
  return dlg.querySelector('form');
}
const MP_FIELD = 'background:#0d1117;color:#e6edf3;border:1px solid #30363d;border-radius:4px;padding:4px 6px;width:100%;box-sizing:border-box';
// The time of a row whose statement gives the day only: on that day (the
// date stays), "approximate" ticked unless it's known to the minute.
function mpEditTime(src, xid) {
  const rows = mpExpRowsOf(src, xid);
  const r = rows[0];
  if (!r) return;
  const form = mpDialog(`Time (local at payment) · ${r.day}`, `
    <input type="time" name="t" value="${r.at || ''}" style="${MP_FIELD}" required>
    <label><input type="checkbox" name="approx"${!r.handTime || r.approx ? ' checked' : ''}> примерное</label>
    ${r.handTime ? '<button type="button" data-act="clear">Remove the time</button>' : ''}`);
  const save = async (t, approx) => {
    const { error } = await mpWriteRetry(() => sb.from('bank_transactions').update({ authorized_at: t ? `${r.day}T${t}:00Z` : null, authorized_approx: !!t && approx })
      .eq('external_source', src).eq('external_id', xid), form.querySelector('[data-act=save]'));
    if (error) { alert(error.message); return; }
    mpExpEdited('timeOf', `${src}|${xid}`, t ? { authorized_at: `${r.day}T${t}:00Z`, authorized_approx: approx } : null);
    rows.forEach(x => { x.at = t || ''; x.handTime = !!t; x.approx = !!t && approx; x.ts = t ? `${x.day}T${t}:00Z` : x.day; });
    form.closest('dialog').close();
    // re-sorted by the new time; the open categories stay open (mpExpOpen)
    const y = window.scrollY;
    await mpRenderExpenses();
    window.scrollTo(0, y);
  };
  form.querySelector('[data-act=clear]')?.addEventListener('click', () => save(null, false));
  form.addEventListener('submit', e => { e.preventDefault(); save(form.t.value, form.approx.checked); });
}
// A row's place and, a delivery, where it was brought to: one of the places
// there are, or a new one -- a Google Maps link fills its fields (to check).
function mpEditPlace(src, xid) {
  const rows = mpExpRowsOf(src, xid);
  const r = rows[0];
  if (!r) return;
  const list = mpExpCache?.placeList || [];
  // where it was brought to: a delivery's only
  const delivery = r.cat === 'Food delivery' || r.deliveredToId != null;
  // a new place first, then none, then the places A-Z; the search box above filters them
  const opts = sel => `<option value="new">+ new place…</option><option value=""${sel == null ? ' selected' : ''}>—</option>${
    list.map(p => [p, mpPlaceLabel(p, list)]).sort((a, b) => a[1].localeCompare(b[1])).map(([p, label]) => `<option value="${p.id}"${p.id === sel ? ' selected' : ''}>${mpEscapeHtml(label)}</option>`).join('')}`;
  // under each list: the chosen place's own fields (address, map link) to fill in or fix --
  // a place a receipt made has its name only (15.11.2026)
  const picker = (name, label, sel) => `<label>${label}
    <input type="search" data-for="${name}" placeholder="search…" style="${MP_FIELD};margin:4px 0">
    <select name="${name}" size="7" style="${MP_FIELD}">${opts(sel)}</select></label>
    <a href="#" data-edit="${name}" style="font-size:12px;color:#8b949e;align-self:flex-start">✎ edit the chosen place</a>`;
  const form = mpDialog(`Place · ${r.day} · ${mpShortDesc(r.description)}`, `
    ${picker('from', '📍 Where', r.placeId)}
    ${delivery ? picker('to', '→ 🏠 Delivered to', r.deliveredToId) : ''}
    <fieldset name="nw" style="display:none;border:1px solid #30363d;border-radius:6px;padding:8px;gap:6px;flex-direction:column">
      <legend>New place</legend>
      <input name="link" placeholder="Google or Yandex Maps link -- fills the fields" style="${MP_FIELD}">
      <small data-st style="color:#8b949e;min-height:1em"></small>
      <div data-hits style="display:none;flex-direction:column;gap:2px;max-height:180px;overflow:auto"></div>
      <input name="pname" placeholder="name" style="${MP_FIELD}">
      <div style="display:flex;gap:6px"><input name="lat" placeholder="lat" style="${MP_FIELD}"><input name="lng" placeholder="lng" style="${MP_FIELD}"></div>
      <div style="display:flex;gap:6px"><input name="city" placeholder="city" style="${MP_FIELD}"><input name="country" placeholder="country (GE)" style="${MP_FIELD};width:30%"></div>
      <div style="display:flex;gap:6px"><input name="street" placeholder="street" style="${MP_FIELD}"><input name="house" placeholder="house" style="${MP_FIELD};width:30%"></div>
      <input name="url" placeholder="map link" style="${MP_FIELD}">
      <input name="gid" placeholder="Google id (0x…:0x…) or a Google Maps link" style="${MP_FIELD}">
    </fieldset>`);
  form.querySelectorAll('input[data-for]').forEach(box => box.addEventListener('input', () => {
    const q = box.value.trim().toLowerCase();
    for (const o of form[box.dataset.for].options) o.hidden = !!q && o.value !== 'new' && !o.text.toLowerCase().includes(q);
  }));
  let target = null;   // which select the new place is for
  let editing = null;  // the place whose fields are being fixed (its id), else a new one
  const nw = form.querySelector('fieldset');
  form.querySelectorAll('a[data-edit]').forEach(a => a.addEventListener('click', ev => {
    ev.preventDefault();
    const p = list.find(x => x.id === Number(form[a.dataset.edit].value));
    if (!p) { alert('Choose a place in the list first.'); return; }
    target = null;
    editing = p.id;
    nw.querySelector('legend').textContent = `Place · ${p.name}`;
    form.link.value = '';
    form.pname.value = p.name || ''; form.lat.value = p.lat ?? ''; form.lng.value = p.lng ?? '';
    form.city.value = p.city || ''; form.country.value = p.country || ''; form.street.value = p.street || ''; form.house.value = p.house || '';
    form.url.value = p.url || ''; form.gid.value = p.google_id || '';
    nw.style.display = 'flex';
    form.pname.required = true;
    form.link.focus();
  }));
  for (const name of delivery ? ['from', 'to'] : ['from']) {
    form[name].addEventListener('change', () => {
      if (form[name].value !== 'new') return;
      target = name;
      editing = null;
      nw.querySelector('legend').textContent = 'New place';
      for (const f of ['link', 'pname', 'lat', 'lng', 'city', 'country', 'street', 'house', 'url', 'gid']) form[f].value = '';
      nw.style.display = 'flex';
      form.pname.required = true;
      form.link.focus();
    });
  }
  // what the link's being turned into, under it (a short link takes the server a few seconds -- nothing
  // showed meanwhile, 28.11.2026)
  const st = form.querySelector('[data-st]');
  const hits = form.querySelector('[data-hits]');
  // the fields from a place: the name, point and link; the address at the point (to check), Yandex's
  // own over it when the link was Yandex's
  async function fill(p, ya) {
    st.textContent = 'Finding the address…';
    if (p.name) form.pname.value = p.name;
    form.lat.value = p.lat ?? ''; form.lng.value = p.lng ?? '';
    form.url.value = p.url; form.gid.value = p.google_id ?? ya?.google_id ?? '';
    if (p.lat == null) { st.textContent = ''; return; }
    const near = await mpAddressAt(p.lat, p.lng, p.name).catch(() => null);
    const a = ya?.street ? { country: near?.country || '', city: ya.city || near?.city || '', street: ya.street, house: ya.house || '' } : near;
    if (a) { form.city.value = a.city; form.street.value = a.street; form.house.value = a.house; form.country.value = a.country; }
    st.textContent = a ? '' : 'No address found -- fill it in';
  }
  // a Google search's link: the places the server found on its map -- one fills the form, more are
  // listed to pick from (08.12.2026: a link shared from the results, Superdry at Stansted)
  const fromHit = h => ({ name: h.name, lat: h.lat, lng: h.lng, url: `https://www.google.com/maps?ftid=${h.id}`, google_id: h.id });
  function offer(results) {
    hits.innerHTML = results.map((h, i) => `<a href="#" data-i="${i}" style="font-size:12px;color:#58a6ff">${mpEscapeHtml(h.name)}<span style="color:#8b949e"> · ${mpEscapeHtml(h.address)}</span></a>`).join('');
    hits.style.display = 'flex';
    hits.onclick = e => {
      const a = e.target.closest('[data-i]');
      if (!a) return;
      e.preventDefault();
      hits.style.display = 'none';
      fill(fromHit(results[Number(a.dataset.i)]));
    };
  }
  form.link.addEventListener('input', async () => {
    let link = form.link.value.trim();
    st.textContent = '';
    hits.style.display = 'none';
    // a short link (maps.app.goo.gl, yandex.ru/maps/-/...) has nothing in it: opened to the full one
    // first; a Yandex organisation's name, point and address come from its page, read by the server;
    // a Google search's link, the places on its map
    let ya = null, results = null;
    const yandex = /^https:\/\/(www\.)?yandex\.[a-z.]+\/maps\//.test(link);
    const search = /^https:\/\/(www\.)?google\.[a-z.]+\/maps\/search\//.test(link) && !/!3d-?[\d.]+!4d/.test(link);
    if (yandex || search || /^https:\/\/(maps\.app\.goo\.gl|goo\.gl)\//.test(link)) {
      st.textContent = 'Opening the link…';
      const r = await mpOpenShortMapLink(link).catch(err => { st.textContent = `The link did not open: ${err.message}`; return null; });
      if (form.link.value.trim() !== link) return;
      if (!r && !yandex) return;
      if (r) { link = r.url; ya = r.place; results = r.results; }
    }
    if (results) {
      if (results.length === 1) return fill(fromHit(results[0]));
      if (results.length) { st.textContent = `${results.length} places for this search -- pick one`; return offer(results); }
      st.textContent = 'A search link, nothing found on its map -- open the place itself and share its link';
      return;
    }
    // the organisation's own link (yandex.com/maps/org/<oid>/) has no point in it: Yandex's card has
    const p = mpPlaceFromLink(link) || (ya?.lat != null ? { name: '', lat: null, lng: null, url: link, google_id: null } : null);
    if (p && ya?.lat != null) Object.assign(p, { name: ya.name || p.name, lat: ya.lat, lng: ya.lng });
    if (!p) { if (link && !/did not open/.test(st.textContent)) st.textContent = /\/maps\/search\//.test(link) ? 'A search link -- open the place itself and share its link' : 'No place in this link'; return; }
    await fill(p, ya);
  });
  // a Google link in the Google id field: its id taken out, the rest of the place kept (08.12.2026:
  // a place from a Yandex link wanted Google's id too)
  form.gid.addEventListener('input', async () => {
    let v = form.gid.value.trim();
    if (!/^https?:\/\//.test(v)) return;
    if (/^https:\/\/(maps\.app\.goo\.gl|goo\.gl)\//.test(v)) {
      st.textContent = 'Opening the link…';
      const r = await mpOpenShortMapLink(v).catch(err => { st.textContent = `The link did not open: ${err.message}`; return null; });
      if (!r || form.gid.value.trim() !== v) return;
      v = r.url;
    }
    const id = mpPlaceFromLink(v)?.google_id;
    st.textContent = id ? '' : 'No Google id in this link';
    if (id) form.gid.value = id;
  });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = form.querySelector('[data-act=save]');
    let newId = null;
    const num = v => (v.trim() === '' ? null : Number(v));
    const txt = v => v.trim() || null;
    const fields = () => ({ name: form.pname.value.trim(), lat: num(form.lat.value), lng: num(form.lng.value), url: txt(form.url.value), google_id: txt(form.gid.value),
      city: txt(form.city.value), street: txt(form.street.value), house: txt(form.house.value), country: txt(form.country.value) });
    const cols = 'id, name, lat, lng, url, google_id, city, street, house, country';
    if (editing) {
      // the chosen place's own fields, fixed in place: every row with it shows them
      const { data, error } = await mpWriteRetry(() => sb.from('places').update(fields()).eq('id', editing).select(cols).single(), btn);
      if (error) { alert(error.message); return; }
      Object.assign(list.find(x => x.id === editing), data);
      for (const x of [...(mpExpCache?.spent || []), ...(mpExpCache?.skipped || []), ...(mpExpCache?.incomeRows || [])]) {
        if (x.placeId === editing) x.place = { name: mpPlaceLabel(data, list), url: data.url };
        if (x.deliveredToId === editing) x.deliveredTo = { name: mpPlaceLabel(data, list), url: data.url };
      }
    }
    if (target) {
      const place = fields();
      // (an insert tried again could make the place twice: only one with Google's id, an upsert, is)
      const { data, error } = place.google_id
        ? await mpWriteRetry(() => sb.from('places').upsert(place, { onConflict: 'user_id,google_id' }).select(cols).single(), btn)
        : await sb.from('places').insert(place).select(cols).single();
      if (error) { alert(error.message); return; }
      newId = data.id;
      if (!list.some(p => p.id === data.id)) list.push(data);
    }
    const pick = name => (form[name].value === 'new' ? newId : form[name].value ? Number(form[name].value) : null);
    const from = pick('from'), to = delivery ? pick('to') : null;
    const { error } = await mpWriteRetry(() => sb.from('bank_transactions').update({ place_id: from, delivery_place_id: to }).eq('external_source', src).eq('external_id', xid), btn);
    if (error) { alert(error.message); return; }
    // the row's receipt (migration ...179), if it has one: remember this
    // place for its store, so the next receipt from there picks it by
    // itself (receipt_resolve_place does the same on the database side)
    const receiptHere = mpExpCache?.receiptOf?.get(`${src}|${xid}`);
    if (from && receiptHere) {
      // (a Wolt order's store is Wolt: its place is the restaurant, remembered by
      // receipt_resolve_place under the restaurant's name -- none under Wolt's here)
      const key = /wolt/i.test(receiptHere.chain || '') ? null : mpStoreKey(receiptHere.chain, receiptHere.store);
      // best effort: the pick is saved either way; a failure here must not stop the dialog closing
      if (key) {
        try { await sb.from('store_places').upsert({ store_key: key, place_id: from }, { onConflict: 'user_id,store_key' }); } catch { /* the row's place is set already */ }
      }
    }
    const byId = id => { const p = list.find(x => x.id === id); return p ? { name: mpPlaceLabel(p, list), url: p.url } : null; };
    mpExpEdited('placeOf', `${src}|${xid}`, { place_id: from, delivery_place_id: to, from: byId(from), to: byId(to) });
    rows.forEach(x => { x.placeId = from; x.deliveredToId = to; x.place = byId(from); x.deliveredTo = byId(to); });
    form.closest('dialog').close();
    document.querySelectorAll('#expenses .exp-place').forEach(c => {
      if (c.dataset.src === src && c.dataset.xid === xid) c.innerHTML = mpPlaceHtml(r.place, r.deliveredTo, r);
    });
  });
}

