// The Trips tab: each trip -- where, when, what it cost in all and a day, by category
// (16.12.2026). The trips are kept in `trips` (migration ...323); the tab finds them
// from the spending itself (mpTripsFind) and adds the new ones each time it opens.

// What a trip costs: every counted expense of its days but home's -- what home costs whether
// one is away or not (rent, bills, subscriptions, taxes, the therapist online, money to people)
const MP_TRIP_HOME_CATS = ['Rent & housing', 'Nizhny flat bills', 'Bills & utilities', 'Phone & internet',
  'Subscriptions & services', 'AI subscriptions', 'Psychotherapy', 'Government & taxes', 'Education', 'Transfers to people'];
// ... and what is paid ahead -- tickets, hotels, visas: counted to the trip that starts
// within MP_TRIP_AHEAD_DAYS after (one bought on another trip stays that trip's)
const MP_TRIP_AHEAD_CATS = ['Flights', 'Hotels', 'Visas', 'Other travel', 'Travel public transport', 'Travel entertainment'];
const MP_TRIP_AHEAD_DAYS = 60;
// The currency paid in, when it tells the country. A card's own currency doesn't: dollars,
// euros, roubles, lira, dinars, lari, yuan were paid on trips anywhere.
const MP_TRIP_CCY_COUNTRY = { GBP: 'GB', AED: 'AE', HUF: 'HU', MKD: 'MK', ALL: 'AL', AMD: 'AM', INR: 'IN', THB: 'TH',
  VND: 'VN', KHR: 'KH', MYR: 'MY', SGD: 'SG', IDR: 'ID', HKD: 'HK', MOP: 'MO', JOD: 'JO', EGP: 'EG', KZT: 'KZ', KGS: 'KG',
  UZS: 'UZ', TJS: 'TJ', AZN: 'AZ', BAM: 'BA', CHF: 'CH', CZK: 'CZ', PLN: 'PL', JPY: 'JP', KRW: 'KR', ILS: 'IL', BGN: 'BG',
  RON: 'RO', SEK: 'SE', NOK: 'NO', DKK: 'DK', ISK: 'IS', CAD: 'CA', AUD: 'AU', MXN: 'MX', BRL: 'BR' };
const mpTripNum = d => Date.parse(d + 'T00:00:00Z') / 864e5;
const mpTripIso = n => new Date(n * 864e5).toISOString().slice(0, 10);

// The trips in the spending. signals: trip_signals' rows ({day, travel, currency, country}:
// a Travel * expense, or one with a place); periods: life_periods ({start_day, end_day, place}).
// A day is a trip's when it has a Travel * expense or a place abroad -- abroad: not the country
// of the places on the days with no Travel * within 90 days (home). Days up to 3 apart are one
// journey with at least 3 such expenses (a ticket bought ahead alone is none); it's cut into
// trips where the country changes: the places' country, else the currency's
// (MP_TRIP_CCY_COUNTRY), else a life period of up to 60 days around the day (the years before
// places: "Sarajevo, Belgrade"). A single expense elsewhere (an airport on the way) stays in the
// trip before it. [{start_day, end_day, country, place}], country or place null when not known.
function mpTripsFind(signals, periods) {
  const byDay = new Map();
  for (const s of signals) {
    if (!byDay.has(s.day)) byDay.set(s.day, []);
    byDay.get(s.day).push(s);
  }
  const travelDays = new Set(signals.filter(s => s.travel).map(s => s.day));
  const homeSeen = signals.filter(s => s.country && !travelDays.has(s.day)).map(s => [mpTripNum(s.day), s.country]);
  const homeOf = n => {
    const votes = {};
    let best = null;
    for (const [m, c] of homeSeen) {
      if (Math.abs(m - n) > 90) continue;
      votes[c] = (votes[c] || 0) + 1;
      if (!best || votes[c] > votes[best]) best = c;
    }
    return best;
  };
  const short = (periods || []).filter(p => p.end_day && mpTripNum(p.end_day) - mpTripNum(p.start_day) < 60);
  const len = p => mpTripNum(p.end_day) - mpTripNum(p.start_day);
  const periodOf = d => short.filter(p => p.start_day <= d && p.end_day >= d).sort((a, b) => len(a) - len(b))[0] || null;
  const days = [];
  for (const d of [...byDay.keys()].sort()) {
    const n = mpTripNum(d), home = homeOf(n);
    const away = byDay.get(d).filter(s => s.travel || (s.country && home && s.country !== home));
    if (!away.length) continue;
    const votes = {};
    for (const s of away) {
      const c = s.country || (s.travel ? MP_TRIP_CCY_COUNTRY[s.currency] : null);
      if (c && c !== home) votes[c] = (votes[c] || 0) + 1;
    }
    const country = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0] || null;
    const period = periodOf(d)?.place ?? null;
    days.push({ n, rows: away.length, period, key: country ? 'c:' + country : period ? 'p:' + period : null });
  }
  // a life period holds its days together across a longer gap (the older trips, fewer expenses a day)
  const runs = [];
  for (const x of days) {
    const run = runs.at(-1), prev = run?.at(-1);
    if (run && (x.n - prev.n <= 3 || (x.period && x.period === prev.period))) run.push(x); else runs.push([x]);
  }
  const rowsOf = seg => seg.days.reduce((s, x) => s + x.rows, 0);
  const trips = [];
  for (const run of runs) {
    if (run.reduce((s, x) => s + x.rows, 0) < 3) continue;
    // a day that tells nothing: the trip around it
    let last = run.find(x => x.key)?.key ?? null;
    for (const x of run) { if (x.key) last = x.key; else x.key = last; }
    let segs = [];
    for (const x of run) {
      const s = segs.at(-1);
      if (s && s.key === x.key) s.days.push(x); else segs.push({ key: x.key, days: [x] });
    }
    for (let i = 0; segs.length > 1 && i < segs.length; i++) {
      if (rowsOf(segs[i]) > 1) continue;
      (segs[i - 1] || segs[i + 1]).days.push(...segs[i].days);
      segs.splice(i, 1);
      i--;
    }
    // one trip where the names agree: the rupees' India and the life period's "India"
    const named = s => {
      const country = s.key?.startsWith('c:') ? s.key.slice(2) : null, place = s.key?.startsWith('p:') ? s.key.slice(2) : null;
      return { ...s, country: country || mpTripPlaceCountry(place), place, title: mpTripTitle({ country, place }) };
    };
    const joined = [];
    for (const s of segs.map(named)) {
      const p = joined.at(-1);
      if (p && p.title === s.title) { p.days.push(...s.days); p.country ||= s.country; } else joined.push(s);
    }
    for (const s of joined) {
      const ns = s.days.map(x => x.n);
      trips.push({ start_day: mpTripIso(Math.min(...ns)), end_day: mpTripIso(Math.max(...ns)), country: s.country, place: s.place });
    }
  }
  return trips;
}

// A life period's place that is one country: its code, for the flag and the count ("India",
// "Montenegro", "USA", "Batumi"); several places or a region: null
const MP_TRIP_PLACE_ALIASES = { USA: 'US', Emirates: 'AE', Dubai: 'AE', Bali: 'ID', Batumi: 'GE', Tbilisi: 'GE', Yerevan: 'AM',
  Baku: 'AZ', Istanbul: 'TR', Antalya: 'TR', Nis: 'RS', Belgrade: 'RS', Budva: 'ME', Bosnia: 'BA', Moscow: 'RU', 'Novi Sad': 'RS' };
let mpTripCountryByName = null;
function mpTripPlaceCountry(place) {
  if (!place) return null;
  if (MP_TRIP_PLACE_ALIASES[place]) return MP_TRIP_PLACE_ALIASES[place];
  if (!mpTripCountryByName) {
    mpTripCountryByName = new Map();
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const a of A) for (const b of A) {
      const name = mpTripCountryName(a + b);
      if (name && name !== a + b) mpTripCountryByName.set(name, a + b);
    }
  }
  return mpTripCountryByName.get(place) ?? null;
}
function mpTripCountryName(c) {
  try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) || c; } catch { return c; }
}
const mpTripTitle = t => t.place || (t.country ? mpTripCountryName(t.country) : 'Trip');
const mpTripFlag = c => (/^[A-Z]{2}$/.test(c || '') ? String.fromCodePoint(...[...c].map(ch => 0x1f1a5 + ch.charCodeAt(0))) : '🧳');

// The trips found set against the ones kept: {insert, update}. A trip found that touches no
// kept one (a day apart is touching) is new; one the tab put in, not edited nor hidden, takes
// the days found now when they reach further (a trip still going on when it was found).
function mpTripsMerge(found, kept) {
  const insert = [], update = [];
  for (const f of found) {
    const near = kept.filter(t => mpTripNum(t.start_day) <= mpTripNum(f.end_day) + 1 && mpTripNum(t.end_day) >= mpTripNum(f.start_day) - 1);
    const title = mpTripTitle(f);
    if (!near.length) { insert.push({ title, country: f.country, start_day: f.start_day, end_day: f.end_day, found: true }); continue; }
    const t = near.length === 1 ? near[0] : null;
    if (!t || !t.found || t.edited || t.hidden || t.title !== title || (t.country || null) !== f.country) continue;
    const start_day = f.start_day < t.start_day ? f.start_day : t.start_day;
    const end_day = f.end_day > t.end_day ? f.end_day : t.end_day;
    if (start_day !== t.start_day || end_day !== t.end_day) update.push({ id: t.id, start_day, end_day });
  }
  return { insert, update };
}

// Each shown trip's expenses: Map id -> rows. rows: expenses ({day, category, ...}). A day two
// trips share (the one left, the one arrived at) is the later trip's.
function mpTripsSpend(trips, rows) {
  const shown = trips.filter(t => !t.hidden);
  const out = new Map(shown.map(t => [t.id, []]));
  const byStart = [...shown].sort((a, b) => (a.start_day < b.start_day ? -1 : a.start_day > b.start_day ? 1 : 0));
  for (const r of rows) {
    if (MP_TRIP_HOME_CATS.includes(r.category)) continue;
    let t = byStart.filter(x => x.start_day <= r.day && x.end_day >= r.day).at(-1);
    if (!t && MP_TRIP_AHEAD_CATS.includes(r.category)) {
      t = byStart.find(x => x.start_day > r.day && mpTripNum(x.start_day) - mpTripNum(r.day) <= MP_TRIP_AHEAD_DAYS);
    }
    if (t) out.get(t.id).push(r);
  }
  return out;
}

// A trip's figures: dollars in all and a day, the days, by category; local: the currency most
// of its expenses were paid in, with their sum, when it's not dollars
function mpTripFigures(t, rows) {
  const days = mpTripNum(t.end_day) - mpTripNum(t.start_day) + 1;
  const usd = rows.reduce((s, r) => s + (Number(r.usd) || 0), 0);
  const cats = new Map();
  for (const r of rows) {
    const c = cats.get(r.category) || { category: r.category, usd: 0, n: 0 };
    c.usd += Number(r.usd) || 0;
    c.n++;
    cats.set(r.category, c);
  }
  const ccyCount = {};
  for (const r of rows) ccyCount[r.currency] = (ccyCount[r.currency] || 0) + 1;
  const ccy = Object.keys(ccyCount).sort((a, b) => ccyCount[b] - ccyCount[a])[0];
  const local = ccy && ccy !== 'USD' ? { ccy, amount: rows.filter(r => r.currency === ccy).reduce((s, r) => s + Number(r.amount), 0) } : null;
  return { days, usd, perDay: usd / days, byCat: [...cats.values()].sort((a, b) => b.usd - a.usd), local };
}

// "5 – 16 Oct", "28 Dec – 11 Jan"
function mpTripDates(t) {
  const f = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  if (t.start_day === t.end_day) return f(t.start_day);
  const [a, b] = [f(t.start_day), f(t.end_day)];
  return t.start_day.slice(0, 7) === t.end_day.slice(0, 7) ? `${a.split(' ')[0]} – ${b}` : `${a} – ${b}`;
}
const mpTripUsd = n => `$${Math.round(n).toLocaleString('en-US')}`;

let mpTripsOpen = null;     // the trip opened onto its expenses
let mpTripsLoading = null;  // the load running: a second call waits for it
let mpTripsData = null;     // {trips, spend}: what's drawn, for the dialogs

function mpRenderTrips() {
  if (!mpTripsLoading) mpTripsLoading = mpLoadTrips().finally(() => { mpTripsLoading = null; });
  return mpTripsLoading;
}
async function mpLoadTrips() {
  const el = document.getElementById('mp_trips_panel');
  if (!mpTripsData) el.innerHTML = '<p class="note">Loading trips…</p>';
  try {
    const keptQuery = () => sb.from('trips').select('id, title, country, start_day, end_day, note, found, edited, hidden').order('start_day').order('id');
    const [signals, periods, kept] = await Promise.all([
      mpFetchAll(() => sb.from('trip_signals').select('day, travel, currency, country').order('day')),
      mpFetchAll(() => sb.from('life_periods').select('start_day, end_day, place').order('start_day')),
      mpFetchAll(keptQuery),
    ]);
    const { insert, update } = mpTripsMerge(mpTripsFind(signals, periods), kept);
    if (insert.length) {
      const { error } = await sb.from('trips').insert(insert);
      if (error) throw new Error(error.message);
    }
    for (const u of update) {
      const { error } = await sb.from('trips').update({ start_day: u.start_day, end_day: u.end_day }).eq('id', u.id);
      if (error) throw new Error(error.message);
    }
    const trips = insert.length || update.length ? await mpFetchAll(keptQuery) : kept;
    const shown = trips.filter(t => !t.hidden);
    // the expenses of the trips' days and of the days tickets were bought ahead, 20 trips a query
    const ranges = shown.map(t => `and(day.gte.${mpTripIso(mpTripNum(t.start_day) - MP_TRIP_AHEAD_DAYS)},day.lte.${t.end_day})`);
    const byId = new Map();
    for (let i = 0; i < ranges.length; i += 20) {
      const part = await mpFetchAll(() => sb.from('expenses').select('id, day, description, category, amount, currency, usd, account')
        .eq('counted', true).eq('extrapolated', false).or(ranges.slice(i, i + 20).join(',')).order('day').order('id'));
      for (const r of part) byId.set(r.id, r);
    }
    mpTripsData = { trips, spend: mpTripsSpend(trips, [...byId.values()]) };
    mpDrawTrips();
  } catch (error) {
    el.innerHTML = `<p class="note">${mpEscapeHtml(error.message)}</p>`;
  }
}

function mpDrawTrips() {
  const el = document.getElementById('mp_trips_panel');
  const { trips, spend } = mpTripsData;
  const shown = trips.filter(t => !t.hidden).map(t => ({ t, rows: spend.get(t.id) || [] }))
    .map(x => ({ ...x, f: mpTripFigures(x.t, x.rows) }))
    .sort((a, b) => (a.t.start_day < b.t.start_day ? 1 : -1));
  const years = new Map();
  for (const x of shown) {
    const y = x.t.start_day.slice(0, 4);
    if (!years.has(y)) years.set(y, []);
    years.get(y).push(x);
  }
  const countries = new Set(shown.map(x => x.t.country).filter(Boolean));
  const thisYear = years.get(new Date().toISOString().slice(0, 4)) || [];
  const detail = x => {
    const total = x.f.usd || 1;
    const cats = x.f.byCat.map(c => {
      const m = mpExpMeta(c.category);
      const share = Math.round((c.usd / total) * 100);
      return `<tr><td>${m.icon} ${mpEscapeHtml(c.category)} <span style="color:#8b949e">· ${c.n}</span></td>
        <td style="width:40%"><div style="height:6px;border-radius:3px;background:${m.color};width:${Math.max(0, share)}%"></div></td>
        <td>${mpTripUsd(c.usd)}</td><td class="muted">${share}%</td></tr>`;
    }).join('');
    const rows = [...x.rows].sort((a, b) => (a.day < b.day ? -1 : 1)).map(r => `<tr><td>${r.day}</td>
      <td style="text-align:left">${mpEscapeHtml(mpShortDesc(r.description || ''))}</td><td style="text-align:left">${mpEscapeHtml(r.category || '')}</td>
      <td>${mpExpAmount(Number(r.amount), r.currency)}</td><td>${mpTripUsd(Number(r.usd) || 0)}</td></tr>`).join('');
    return `<tr class="trip-detail"><td colspan="6" style="text-align:left;background:#0d1117">
      <div style="display:flex;gap:24px;align-items:baseline;flex-wrap:wrap;margin:6px 0 10px">
        <span>Spent <b style="font-size:1.3rem">${mpTripUsd(x.f.usd)}</b></span>
        <span>A day <b style="font-size:1.3rem">${mpTripUsd(x.f.perDay)}</b></span>
        <span style="color:#8b949e">${x.f.days} day${x.f.days === 1 ? '' : 's'}${x.t.note ? ' · ' + mpEscapeHtml(x.t.note) : ''}</span>
        <span style="margin-left:auto"><button class="btn" data-trip-edit="${x.t.id}">Edit</button></span>
      </div>
      <table class="data-table">${cats || '<tr><td>No expenses on these days</td></tr>'}</table>
      ${rows ? `<details style="margin-top:8px"><summary>${x.rows.length} expense${x.rows.length === 1 ? '' : 's'}</summary>
        <table class="data-table"><thead><tr><th>Date</th><th style="text-align:left">Description</th><th style="text-align:left">Category</th><th>Amount</th><th>USD</th></tr></thead>
        <tbody>${rows}</tbody></table></details>` : ''}
    </td></tr>`;
  };
  const yearHtml = [...years].map(([y, xs]) => `
    <tr><th colspan="4" style="text-align:left;font-size:0.95rem">${y}</th><th colspan="2">${mpTripUsd(xs.reduce((s, x) => s + x.f.usd, 0))}</th></tr>
    ${xs.map(x => `<tr data-trip="${x.t.id}" style="cursor:pointer">
      <td>${mpTripFlag(x.t.country)} <b>${mpEscapeHtml(x.t.title)}</b></td>
      <td>${mpTripDates(x.t)}</td><td class="muted">${x.f.days} d</td>
      <td><b>${mpTripUsd(x.f.usd)}</b></td><td>${mpTripUsd(x.f.perDay)}/day</td>
      <td class="muted">${x.f.local ? mpExpAmount(x.f.local.amount, x.f.local.ccy) : ''}</td></tr>
      ${mpTripsOpen === x.t.id ? detail(x) : ''}`).join('')}`).join('');
  const hidden = trips.filter(t => t.hidden).length;
  el.innerHTML = `
    <div style="display:flex;gap:28px;align-items:baseline;flex-wrap:wrap">
      <span><b style="font-size:1.4rem">${shown.length}</b> trips</span>
      <span><b style="font-size:1.4rem">${countries.size}</b> countries</span>
      <span>this year <b style="font-size:1.4rem">${mpTripUsd(thisYear.reduce((s, x) => s + x.f.usd, 0))}</b></span>
      <span style="margin-left:auto"><button class="btn" id="mp_trip_add">+ Add trip</button></span>
    </div>
    <p class="note">Found by the spending: rent, bills and subscriptions aren't counted, tickets bought up to ${MP_TRIP_AHEAD_DAYS} days ahead are.${hidden ? ` ${hidden} hidden.` : ''}</p>
    <table class="data-table"><thead><tr><th>Trip</th><th>Dates</th><th>Days</th><th>Spent</th><th>A day</th><th>Local</th></tr></thead>
      <tbody>${yearHtml || '<tr><td colspan="6">No trips found yet</td></tr>'}</tbody></table>`;
  el.querySelectorAll('tr[data-trip]').forEach(tr => {
    tr.onclick = () => { const id = Number(tr.dataset.trip); mpTripsOpen = mpTripsOpen === id ? null : id; mpDrawTrips(); };
  });
  el.querySelectorAll('[data-trip-edit]').forEach(b => { b.onclick = () => mpEditTrip(trips.find(t => t.id === Number(b.dataset.tripEdit))); });
  document.getElementById('mp_trip_add').onclick = () => mpEditTrip(null);
}

// A trip's name, country, dates and note, or a new trip (t null); a kept trip can be hidden
function mpEditTrip(t) {
  const v = k => mpEscapeHtml(t?.[k] ?? '');
  const form = mpDialog(t ? `Trip · ${t.title}` : 'New trip', `
    <label>Name <input name="title" value="${v('title')}" style="${MP_FIELD}" required></label>
    <label>Country (2 letters, GB) <input name="country" value="${v('country')}" maxlength="2" style="${MP_FIELD}"></label>
    <div style="display:flex;gap:8px"><label style="flex:1">From <input type="date" name="from" value="${v('start_day')}" style="${MP_FIELD}" required></label>
      <label style="flex:1">To <input type="date" name="to" value="${v('end_day')}" style="${MP_FIELD}" required></label></div>
    <label>Note <input name="note" value="${v('note')}" style="${MP_FIELD}"></label>
    ${t ? '<button type="button" data-act="hide">Hide this trip</button>' : ''}`);
  const done = () => { form.closest('dialog').close(); mpRenderTrips(); };
  form.querySelector('[data-act=hide]')?.addEventListener('click', async () => {
    const { error } = await mpWriteRetry(() => sb.from('trips').update({ hidden: true }).eq('id', t.id), form.querySelector('[data-act=save]'));
    if (error) { alert(error.message); return; }
    done();
  });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    // form.elements: form.title is the form's own title attribute
    const f = form.elements;
    const row = { title: f.title.value.trim(), country: f.country.value.trim().toUpperCase() || null,
      start_day: f.from.value, end_day: f.to.value, note: f.note.value.trim() || null, edited: true };
    if (row.end_day < row.start_day) { alert('The trip ends before it starts'); return; }
    const btn = form.querySelector('[data-act=save]');
    const { error } = await mpWriteRetry(() => (t ? sb.from('trips').update(row).eq('id', t.id) : sb.from('trips').insert(row)), btn);
    if (error) { alert(error.message); return; }
    done();
  });
}
