// A ride's legs (ride_legs, migration ...348): the Place column lists them -- "🚇 Rustaveli → Samgori",
// "🚌 337 → Tbilisi International Airport" -- and a click opens them on a map (Leaflet, fetched the first time).
const MP_RIDE_MODES = {
  metro: ['🚇', '#e5382c'], bus: ['🚌', '#2e9e6b'], tram: ['🚊', '#d08700'], train: ['🚆', '#7a5cd6'],
  ferry: ['⛴️', '#2f7fd1'], taxi: ['🚕', '#c79a00'], car: ['🚗', '#5b6675'], walk: ['🚶', '#5b6675'],
};
// a line in its own colour, as on London's tube map (Jubilee's silver darker: the map under it is grey too)
const MP_RIDE_LINES = {
  Bakerloo: '#b36305', Central: '#e32017', Circle: '#e0b400', District: '#00782a', 'Hammersmith & City': '#e58fa5', Jubilee: '#68737b',
  Metropolitan: '#9b0056', Northern: '#111111', Piccadilly: '#003688', Victoria: '#0098d4', 'Waterloo & City': '#5fb8a0',
  'Elizabeth line': '#6950a1', DLR: '#00a4a7', Thameslink: '#d6408a', 'Luton DART': '#e8731a',
};
const mpRideColour = l => MP_RIDE_LINES[l.line] || MP_RIDE_MODES[l.mode][1];
const MP_RIDE_LEAFLET = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet';
// rows of ride_legs -> Map 'source|external id' -> its legs in order
function mpRidesByRow(rows) {
  const out = new Map();
  for (const l of [...rows].sort((a, b) => a.seq - b.seq)) {
    const k = `${l.tx_source}|${l.tx_external_id}`;
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(l);
  }
  return out;
}
const mpRideClock = (at, approx) => (at ? `${approx ? '~' : ''}${at.slice(11, 16)}` : '');
// a leg that starts elsewhere than the one before ended (there and back in one payment): its start is named too
const mpRideNewStart = (legs, i) => !i || legs[i].stops[0].name !== legs[i - 1].stops.at(-1).name;
// the legs by journey: there, and back
function mpRideJourneys(legs) {
  const out = [];
  legs.forEach((l, i) => { if (mpRideNewStart(legs, i)) out.push([]); out.at(-1).push(l); });
  return out;
}
// each journey a block of its own, a click opens that one (data-journey)
function mpRideHtml(legs, src, xid) {
  const line = (l, i) => {
    const from = l.stops[0].name, to = l.stops.at(-1).name;
    return `<div>${MP_RIDE_MODES[l.mode][0]} ${l.line ? `${mpEscapeHtml(l.line)} ` : ''}${i ? '' : `${mpEscapeHtml(from)} `}→ ${mpEscapeHtml(to)}</div>`;
  };
  return `<a href="#" class="exp-ride" data-src="${mpEscapeHtml(src)}" data-xid="${mpEscapeHtml(xid)}" title="Show on the map" style="color:#58a6ff;text-decoration:none">${mpRideJourneys(legs).map((j, n) => `<div data-journey="${n}"${n ? ' style="margin-top:6px"' : ''}>${j.map(line).join('')}</div>`).join('')}</a>`;
}
// a leg's way: its path, else straight from stop to stop; its length in km
const mpRidePoints = l => (l.path ? mpTripUnpolyline(l.path) : l.stops.map(s => [s.lat, s.lng]));
function mpRideKm(pts) {
  const rad = Math.PI / 180;
  let km = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    km += 6371 * Math.hypot((b[0] - a[0]) * rad, (b[1] - a[1]) * rad * Math.cos((a[0] + b[0]) / 2 * rad));
  }
  return km;
}
async function mpRideLeaflet() {
  if (window.L?.map) return;
  await Promise.all([
    new Promise((ok, fail) => { const s = document.createElement('link'); s.rel = 'stylesheet'; s.href = `${MP_RIDE_LEAFLET}.css`; s.onload = ok; s.onerror = () => fail(new Error('the map did not load')); document.head.appendChild(s); }),
    new Promise((ok, fail) => { const s = document.createElement('script'); s.src = `${MP_RIDE_LEAFLET}.js`; s.onload = ok; s.onerror = () => fail(new Error('the map did not load')); document.head.appendChild(s); }),
  ]);
}
// all: every leg of the payment; one journey of them on the map, the others a click away in the list
async function mpOpenRide(all, day, journey = 0) {
  const journeys = mpRideJourneys(all), legs = journeys[journey] || journeys[0];
  let dlg = document.getElementById('mp_ride_dialog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'mp_ride_dialog';
    dlg.style.cssText = 'background:#161b22;color:#e6edf3;border:1px solid #30363d;border-radius:8px;padding:14px 16px;width:min(94vw,1000px);max-width:94vw';
    document.body.appendChild(dlg);
    dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
    dlg.addEventListener('close', () => { dlg.map?.remove(); dlg.map = null; mpTripsGlobeRun(false); });
  }
  const pts = legs.map(mpRidePoints);
  const first = legs[0].stops[0], last = legs.at(-1).stops.at(-1);
  const km = l => mpRideKm(mpRidePoints(l)).toFixed(1);
  const row = l => `<div><span style="display:inline-block;width:26px;height:5px;border-radius:3px;vertical-align:middle;background:${mpRideColour(l)};box-shadow:0 0 0 1px #ffffffb3"></span> ${MP_RIDE_MODES[l.mode][0]} ${mpEscapeHtml(l.line || '')}
    ${mpEscapeHtml(l.stops[0].name)} ${mpRideClock(l.departs_at, l.departs_approx)} → ${mpEscapeHtml(l.stops.at(-1).name)} ${mpRideClock(l.arrives_at, l.arrives_approx)}
    <span class="muted">· ${km(l)} km · ${l.stops.length - 1} stop${l.stops.length === 2 ? '' : 's'}</span></div>`;
  const rows = journeys.length === 1 ? legs.map(row).join('') : journeys.map(j => `<div data-journey style="cursor:pointer;margin-top:4px;padding:3px 8px;border-radius:6px;border:1px solid ${j === legs ? '#58a6ff' : '#30363d'};opacity:${j === legs ? 1 : 0.6}">${j.map(row).join('')}</div>`).join('');
  dlg.map?.remove();
  dlg.map = null;
  dlg.innerHTML = `<div style="display:flex;justify-content:space-between;gap:12px;align-items:start"><div style="font-size:14px;line-height:1.6"><b>${mpEscapeHtml(day)}</b>${rows}</div>
    <button type="button" data-close aria-label="Close">✕</button></div>
    <div data-map style="height:min(62vh,560px);margin:10px 0;border-radius:6px;background:#0d1117"></div>
    <a href="https://www.google.com/maps/dir/?api=1&origin=${first.lat},${first.lng}&destination=${last.lat},${last.lng}&travelmode=transit" target="_blank" rel="noopener" style="color:#58a6ff;font-size:13px">Open in Google Maps</a>`;
  dlg.querySelectorAll('[data-journey]').forEach((b, n) => { b.onclick = () => mpOpenRide(all, day, n); });
  if (!dlg.open) dlg.showModal();
  mpTripsGlobeRun(true);  // the trips' globe not drawn under the map
  const box = dlg.querySelector('[data-map]');
  try { await mpRideLeaflet(); } catch (e) { box.textContent = e.message; return; }
  if (!dlg.open || !box.isConnected) return;
  const map = dlg.map = L.map(box);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
  // every journey's view, not this one's: the map stays put when another is picked
  map.fitBounds(L.latLngBounds(all.flatMap(mpRidePoints)), { padding: [36, 36] });
  legs.forEach((l, i) => {
    const color = mpRideColour(l);
    L.polyline(pts[i], { color: '#ffffff', weight: 9, opacity: 0.9 }).addTo(map);
    L.polyline(pts[i], { color, weight: 5, dashArray: l.mode === 'walk' ? '2 8' : null }).addTo(map);
    for (const s of l.stops.slice(1, -1)) L.circleMarker([s.lat, s.lng], { radius: 3.5, color, weight: 2, fillColor: '#fff', fillOpacity: 1 })
      .bindTooltip(mpEscapeHtml(s.name || 'stop')).addTo(map);
  });
  // the ends and the changes: named on the map (a change once, at the leg's end)
  const ends = [[first, mpRideClock(legs[0].departs_at, legs[0].departs_approx)], ...legs.map(l => [l.stops.at(-1), mpRideClock(l.arrives_at, l.arrives_approx)])];
  // the two ends' names away from the way, not over it; a change's above
  const side = (s, i) => {
    if (i && i < ends.length - 1) return { direction: 'top', offset: [0, -8] };
    return s.lng < (i ? first : last).lng ? { direction: 'left', offset: [-8, 0] } : { direction: 'right', offset: [8, 0] };
  };
  ends.forEach(([s, at], i) => L.circleMarker([s.lat, s.lng], { radius: 7, color: '#111', weight: 3, fillColor: '#fff', fillOpacity: 1 })
    .bindTooltip(`<b>${mpEscapeHtml(s.name)}</b>${at ? ` ${at}` : ''}`, { permanent: true, ...side(s, i) }).addTo(map));
}
