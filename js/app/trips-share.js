// The globe shared by a link (share.html?t=<token>): the trips' globe for anyone, signed in or not --
// the cities, the routes, the countries lived in, no money. What it reads is all shared_globe(token)
// gives (supabase/migrations/...339_globe_share.sql); the drawing is the Trips tab's (trips.js).
const MP_FIELD = 'background:#0d1117;color:#e6edf3;border:1px solid #30363d;border-radius:4px;padding:4px 6px;width:100%;box-sizing:border-box';
function mpEscapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const sb = null;  // nothing written from here (the ways on the ground: as kept)
mpTripsPublic = true;

function mpShareDraw() {
  const { trips, cities } = mpTripsData;
  const shownTrips = trips.filter(t => !t.hidden);
  const citiesOf = new Map();
  for (const c of cities) { if (!citiesOf.has(c.trip_id)) citiesOf.set(c.trip_id, []); citiesOf.get(c.trip_id).push(c); }
  // each trip as its cities (as "By city" in the tab), none of the money
  const none = { usd: 0, days: 0 };
  const shown = shownTrips.flatMap(t => {
    const cs = citiesOf.get(t.id);
    if (!cs?.length) return [{ t, f: none, noData: true }];
    return cs.map(c => ({ t: { id: `c${c.id}`, parent: t.id, title: c.city, country: c.country || t.country, start_day: c.start_day, end_day: c.end_day,
      transport: c.transport ?? (cs.length === 1 ? t.transport : []), lat: c.lat, lng: c.lng }, f: none, noData: true }));
  });
  const years = [...new Set(shownTrips.flatMap(t => [t.start_day.slice(0, 4), t.end_day.slice(0, 4)]))].sort().reverse();
  const mode = mpTripsRoutesMode(), year = years.includes(mpTripsRoutesYear()) ? mpTripsRoutesYear() : years[0];
  const countries = new Set(shownTrips.flatMap(t => mpTripCountries(t)).filter(c => MP_TRIP_COUNTED.has(c)));
  const look = m => `<span><span style="display:inline-block;width:18px;border-top:3px ${m === 'train' ? 'solid' : m === 'ship' ? 'dotted' : 'dashed'} ${MP_TRIP_ROUTE_LOOK[m][0]};vertical-align:middle"></span> ${MP_TRIP_TRANSPORT.find(x => x[0] === m)[1]} ${MP_TRIP_TRANSPORT.find(x => x[0] === m)[2].toLowerCase()}</span>`;
  document.getElementById('mp_trips_list').innerHTML = `
    <div class="mp-trips-controls"><div style="display:flex;gap:28px;align-items:baseline;flex-wrap:wrap">
      <span><b style="font-size:1.4rem">${new Set(cities.map(c => `${c.country}|${c.city}`)).size}</b> cities</span>
      <span><b style="font-size:1.4rem">${countries.size}</b> countries</span></div>
    <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-top:8px">
      ${[['all', 'All'], ['year', 'A year']].map(([v, l]) => `<label style="cursor:pointer"><input type="radio" name="mp_trips_routes_mode" value="${v}"${mode === v ? ' checked' : ''}> ${l}</label>`).join('')}
      ${mode === 'year' ? `<select id="mp_trips_routes_year" style="${MP_FIELD};width:auto">${years.map(y => `<option${y === year ? ' selected' : ''}>${y}</option>`).join('')}</select>` : ''}
      <span style="margin-left:auto;display:flex;gap:12px;align-items:center;flex-wrap:wrap" class="muted">
        <span><span style="display:inline-block;width:18px;border-top:2px solid rgba(255,255,255,0.8);border-radius:6px 6px 0 0;height:6px;vertical-align:middle"></span> ✈️ plane</span>
        ${['train', 'bus', 'car', 'ship'].map(look).join('')}</span></div></div>`;
  document.querySelectorAll('[name="mp_trips_routes_mode"]').forEach(b => {
    b.onchange = () => { try { localStorage.setItem('mp_trips_routes_mode', b.value); } catch { /* private mode */ } mpShareDraw(); };
  });
  const ry = document.getElementById('mp_trips_routes_year');
  if (ry) ry.onchange = () => { try { localStorage.setItem('mp_trips_routes_year', ry.value); } catch { /* private mode */ } mpShareDraw(); };
  mpDrawTripsMap(shown, true);
}
// a page redrawn on a resize keeps the globe the page's size
window.mpDrawTrips = mpShareDraw;

(async () => {
  const el = document.getElementById('mp_trips_list');
  const token = new URLSearchParams(location.search).get('t');
  const client = window.supabase.createClient('https://xdltomehejjtgzdxbiyx.supabase.co', 'sb_publishable_C21SGa0MVRBIUg7RG0zpNA_bk0k_Khr');
  const { data, error } = token ? await client.rpc('shared_globe', { p_token: token }) : { data: null, error: null };
  if (error || !data) {
    el.innerHTML = '<div class="mp-trips-controls"><p>This link does not work: it was taken back, or it is not whole.</p></div>';
    return;
  }
  const { flights, tickets } = mpTripLegRoutes(data.legs, data.airports);
  mpTripsData = { trips: data.trips, cities: data.cities, periods: data.periods, flights, tickets,
    groundRoutes: { rows: new Map(data.routes.map(w => [w.key, w])), off: true } };
  mpShareDraw();
})();
