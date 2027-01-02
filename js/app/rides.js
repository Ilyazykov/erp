// A ride's legs (ride_legs, migration ...348): the Place column lists them -- "🚇 Rustaveli → Samgori",
// "🚌 337 → Tbilisi International Airport" -- and a click opens them on a map (Leaflet, fetched the first time).
const MP_RIDE_MODES = {
  metro: ['🚇', '#e5382c'], bus: ['🚌', '#2e9e6b'], tram: ['🚊', '#d08700'], train: ['🚆', '#7a5cd6'],
  ferry: ['⛴️', '#2f7fd1'], taxi: ['🚕', '#ffd400'], car: ['🚗', '#5b6675'], walk: ['🚶', '#5b6675'],
};
// the edge round a way: a taxi's yellow is edged black, or it's lost among the map's yellow streets
const mpRideEdge = l => (l.mode === 'taxi' ? '#111111' : '#ffffff');
// from door to door, with no stops to count
const MP_RIDE_BY_ROAD = new Set(['taxi', 'car']);
// the lines' official colours: TfL's colour standard, Issue 11 (content.tfl.gov.uk, tfl-colour-standard.pdf);
// Thameslink's, the Paris RER's and metro's, Budapest's metro's and HÉV's, Dubai's as OpenStreetMap has them. A line not here: its mode's
const MP_RIDE_LINES = {
  'Солнцевская': '#ffcd1c', 'Филёвская': '#1ebcef', 'Арбатско-Покровская': '#0072ba',
  Bakerloo: '#b26300', Central: '#dc241f', Circle: '#ffc80a', District: '#007d32', 'Hammersmith & City': '#f589a6', Jubilee: '#838d93',
  Metropolitan: '#9b0058', Northern: '#000000', Piccadilly: '#0019a8', Victoria: '#039be5', 'Waterloo & City': '#76d0bd',
  'Elizabeth line': '#60399e', DLR: '#00afad', Liberty: '#5d6061', Lioness: '#faa61a', Mildmay: '#0077ad', Suffragette: '#5bbd72',
  Weaver: '#823a62', Windrush: '#ed1b00', Thameslink: '#ee4b95',
  'RER A': '#e3051c', 'RER B': '#5291ce', 'RER C': '#ffcd2c', 'RER D': '#00824e', 'RER E': '#c04191',
  'Métro 1': '#ffbe00', 'Métro 2': '#0055c8', 'Métro 3': '#6e6e00', 'Métro 3bis': '#82c8e6', 'Métro 4': '#a0006e',
  'Métro 5': '#ff7f32', 'Métro 6': '#82dc73', 'Métro 7': '#ff82b4', 'Métro 7bis': '#82dc73', 'Métro 8': '#d282be',
  'Métro 9': '#b6bd00', 'Métro 10': '#dc9600', 'Métro 11': '#6e491e', 'Métro 12': '#00643c', 'Métro 13': '#82c8e6',
  'Métro 14': '#640082',
  M1: '#ffd800', M2: '#e41f18', M3: '#005ca5', M4: '#4ca22f', H5: '#8a236c', H6: '#7b4400', H7: '#ee7101', H8: '#ed6e86', H9: '#ed6e86',
  'Red Line': '#cc0000', 'Green Line': '#00cc00',
};
// ticked off: one colour a mode (all the metro red, the buses green), kept between visits
const MP_RIDE_BY_MODE = 'mp_ride_colour_by_mode';
const mpRideByMode = () => { try { return localStorage.getItem(MP_RIDE_BY_MODE) === '1'; } catch { return false; } };
// ticked off: another journey picked puts the map back to the whole payment, even when that journey is in sight
const MP_RIDE_REFIT = 'mp_ride_refit';
const mpRideRefit = () => { try { return localStorage.getItem(MP_RIDE_REFIT) === '1'; } catch { return false; } };
const mpRideColour = (l, byMode) => (!byMode && MP_RIDE_LINES[l.line]) || MP_RIDE_MODES[l.mode][1];
// ticked on: the city's whole metro under the way, half see-through (data/metro/<city>.json, made by
// data/metro/build.py), kept between visits; for a ride by rail with a stop within MP_RIDE_METRO_KM of the city's middle
const MP_RIDE_WHOLE = 'mp_ride_whole_metro';
const mpRideWhole = () => { try { return localStorage.getItem(MP_RIDE_WHOLE) === '1'; } catch { return false; } };
const MP_RIDE_METROS = { paris: [48.857, 2.352], london: [51.507, -0.128], tbilisi: [41.715, 44.8], budapest: [47.498, 19.05],
  dubai: [25.2, 55.27], moscow: [55.75, 37.62] };
const MP_RIDE_METRO_KM = 35;
const mpRideMetro = legs => Object.keys(MP_RIDE_METROS).find(c => legs.some(l => (l.mode === 'metro' || l.mode === 'train')
  && l.stops.some(s => mpRideKm([MP_RIDE_METROS[c], [s.lat, s.lng]]) < MP_RIDE_METRO_KM))) || null;
const mpRideMetroFiles = new Map();  // a city: its file, asked once
function mpRideMetroFile(city) {
  if (!mpRideMetroFiles.has(city)) {
    mpRideMetroFiles.set(city, fetch(`data/metro/${city}.json`, { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw new Error(`the metro's map: HTTP ${r.status}`); return r.json(); })
      .catch(e => { mpRideMetroFiles.delete(city); throw e; }));
  }
  return mpRideMetroFiles.get(city);
}
// drawn in a pane of its own: under the way, the see-through set once for all (lines over one another don't add up)
async function mpRideDrawMetro(map, city, byMode) {
  const d = await mpRideMetroFile(city);
  if (!map.getPane('metro')) {
    const pane = map.createPane('metro');
    pane.style.zIndex = 390;
    pane.style.opacity = 0.5;
  }
  const renderer = L.svg({ pane: 'metro', padding: 1 }), layer = L.layerGroup(), o = { pane: 'metro', renderer };
  for (const x of d.lines) {
    const color = byMode ? MP_RIDE_MODES.metro[1] : MP_RIDE_LINES[x.line] || x.colour;
    for (const w of x.ways) L.polyline(mpTripUnpolyline(w), { ...o, color, weight: 4 }).bindTooltip(mpEscapeHtml(x.line), { sticky: true }).addTo(layer);
  }
  for (const [name, lat, lng] of d.stops) L.circleMarker([lat, lng], { ...o, radius: 2.5, color: '#111', weight: 1, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(mpEscapeHtml(name)).addTo(layer);
  return layer;
}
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
// a payment's time when its statement gives none: its first leg's start (TfL charges with no time)
const mpRideTime = legs => (legs?.[0]?.departs_at ? { at: legs[0].departs_at.slice(11, 16), ts: legs[0].departs_at, approx: !!legs[0].departs_approx } : null);
// a leg that starts elsewhere than the one before ended (there and back in one payment): its start is named too.
// The same line again from the same stop is the way back, not a change: nobody changes to the line they are on
const mpRideNewStart = (legs, i) => {
  if (!i) return true;
  const a = legs[i - 1], b = legs[i];
  return b.stops[0].name !== a.stops.at(-1).name || (!!b.line && b.line === a.line && b.mode === a.mode);
};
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
const mpRideView = map => map && { at: map.getCenter(), zoom: map.getZoom() };
// some of the journey's way is on the map as it stands
function mpRideInSight(map, legs) {
  const box = L.bounds([0, 0], map.getSize());
  return legs.some(l => mpRidePoints(l).map(p => map.latLngToContainerPoint(p)).some((p, i, a) => i && L.LineUtil.clipSegment(a[i - 1], p, box)));
}
// each name on the side of its dot where it hides the least: of the way, of the names already placed, of the dots
const MP_RIDE_SIDES = { right: [1, 0], left: [-1, 0], top: [0, -1], bottom: [0, 1] };
function mpRidePlaceNames(map, dots, tips, ways) {
  const at = dots.map(d => map.latLngToContainerPoint(d)), px = ways.map(w => w.map(p => map.latLngToContainerPoint(p)));
  const size = map.getSize(), placed = [];
  tips.forEach((tip, i) => {
    const el = tip.getElement(), w = el.offsetWidth, h = el.offsetHeight;
    const tried = Object.entries(MP_RIDE_SIDES).map(([direction, [dx, dy]]) => {
      const x = at[i].x + dx * (14 + w / 2), y = at[i].y + dy * (14 + h / 2);
      const box = L.bounds([x - w / 2, y - h / 2], [x + w / 2, y + h / 2]), wide = L.bounds(box.min.subtract([5, 5]), box.max.add([5, 5]));
      let cost = 0;
      for (const way of px) for (let k = 1; k < way.length; k++) {
        const cut = L.LineUtil.clipSegment(way[k - 1], way[k], wide);
        if (cut) cost += cut[0].distanceTo(cut[1]);
      }
      cost += 1000 * placed.filter(b => b.overlaps(box)).length + 200 * at.filter((p, n) => n !== i && wide.contains(p)).length;
      if (box.min.x < 0 || box.min.y < 0 || box.max.x > size.x || box.max.y > size.y) cost += 200;
      return { direction, offset: [dx * 8, dy * 8], box, cost };
    });
    const best = tried.reduce((a, b) => (b.cost < a.cost ? b : a));
    Object.assign(tip.options, { direction: best.direction, offset: best.offset });
    tip.update();
    placed.push(best.box);
  });
}
// which way it goes: arrows along the way every MP_RIDE_ARROW_GAP px of the screen, the first half a gap in
// (a short way: one in the middle). px: the way's points on the screen; [{x, y, deg}], deg 0 to the right
const MP_RIDE_ARROW_GAP = 110;
// seen: the arrows there only (a train's whole way close up is hundreds of screens)
function mpRideArrows(px, seen = () => true) {
  const upTo = [0];
  for (let i = 1; i < px.length; i++) upTo.push(upTo[i - 1] + Math.hypot(px[i].x - px[i - 1].x, px[i].y - px[i - 1].y));
  const all = upTo.at(-1);
  if (all < 40) return [];
  const n = Math.max(1, Math.round(all / MP_RIDE_ARROW_GAP)), out = [];
  const at = d => {
    let i = 1, j = px.length - 1;
    while (i < j) { const m = (i + j) >> 1; if (upTo[m] < d) i = m + 1; else j = m; }
    const len = upTo[i] - upTo[i - 1], f = len ? Math.min(1, (d - upTo[i - 1]) / len) : 0;
    return { x: px[i - 1].x + (px[i].x - px[i - 1].x) * f, y: px[i - 1].y + (px[i].y - px[i - 1].y) * f };
  };
  for (let k = 0; k < n; k++) {
    const d = all * (k + 0.5) / n, p = at(d);
    if (!seen(p)) continue;
    const a = at(Math.max(0, d - 7)), b = at(Math.min(all, d + 7));
    // turning right back there: no one direction
    if (Math.hypot(b.x - a.x, b.y - a.y) > 7) out.push({ ...p, deg: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI });
  }
  return out;
}
// the arrows of the ways on the map as it stands, into their layer, the old ones gone; under the places
function mpRideDrawArrows(map, layer, ways, size, seen) {
  layer.clearLayers();
  for (const way of ways) for (const a of mpRideArrows(way.map(p => map.latLngToLayerPoint(p)), seen)) {
    L.marker(map.layerPointToLatLng([a.x, a.y]), { interactive: false, keyboard: false, zIndexOffset: -10000, icon: L.divIcon({ className: '', iconSize: [size, size],
      html: `<svg width="${size}" height="${size}" viewBox="-9 -9 18 18" style="display:block;transform:rotate(${a.deg.toFixed(0)}deg)"><path d="M-5 -7 L7 0 L-5 7 L-2 0 Z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>` }) }).addTo(layer);
  }
}
// the map's window, one for the rides and the places
function mpRideDialog() {
  let dlg = document.getElementById('mp_ride_dialog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'mp_ride_dialog';
    dlg.style.cssText = 'background:#161b22;color:#e6edf3;border:1px solid #30363d;border-radius:8px;padding:14px 16px;width:min(94vw,1000px);max-width:94vw';
    document.body.appendChild(dlg);
    mpCloseOutside(dlg);
    dlg.addEventListener('click', e => { if (e.target.closest('[data-close]')) dlg.close(); });
    dlg.addEventListener('close', () => { dlg.map?.remove(); dlg.map = null; mpTripsGlobeRun(false); });
  }
  return dlg;
}
// the map itself pale, for the ways and the places to stand out
const mpRideTiles = map => {
  map.getPane('tilePane').style.filter = 'saturate(0.35) opacity(0.65)';
  map.getContainer().style.background = '#fff';
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
};
// a payment's place (places: name, lat, lng, url, street, house, city) on the same map, a dot
const mpPlaceName = p => p.name.split(' · ')[0];
async function mpOpenPlace(p, day) {
  const dlg = mpRideDialog(), name = mpEscapeHtml(mpPlaceName(p));
  const addr = [[p.house, p.street].filter(Boolean).join(' '), p.city].filter(Boolean).join(', ');
  const url = /^https:\/\//.test(p.url || '') ? p.url : `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
  dlg.map?.remove();
  dlg.map = null;
  dlg.innerHTML = `<div style="display:flex;justify-content:space-between;gap:12px;align-items:start"><div style="font-size:14px;line-height:1.6"><b>${mpEscapeHtml(day)}</b>
    <div>📍 ${name}${addr ? ` <span class="muted">· ${mpEscapeHtml(addr)}</span>` : ''}</div></div>
    <button type="button" data-close aria-label="Close">✕</button></div>
    <div data-map style="height:min(62vh,560px);margin:10px 0;border-radius:6px;background:#0d1117"></div>
    <a href="${mpEscapeHtml(url)}" target="_blank" rel="noopener" style="color:#58a6ff;font-size:13px">Open in Google Maps</a>`;
  if (!dlg.open) dlg.showModal();
  mpTripsGlobeRun(true);
  const box = dlg.querySelector('[data-map]');
  try { await mpRideLeaflet(); } catch (e) { box.textContent = e.message; return; }
  if (!dlg.open || !box.isConnected) return;
  const map = dlg.map = L.map(box);
  mpRideTiles(map);
  map.setView([p.lat, p.lng], 16, { animate: false });
  L.circleMarker([p.lat, p.lng], { radius: 8, color: '#111', weight: 3, fillColor: '#e5382c', fillOpacity: 1 })
    .bindTooltip(`<b>${name}</b>`, { permanent: true, direction: 'right', offset: [9, 0] }).addTo(map);
}
// a journey's stops to mark: where got in (start), where changed, where got out (end); [{s: stop, clock, kind}]
function mpRideEnds(legs) {
  const ends = [];
  legs.forEach((l, i) => {
    const s = l.stops[0], prev = legs[i - 1]?.stops.at(-1);
    // Same-name transfers can involve a walk between stations. Ignore small platform offsets.
    if (!prev || mpRideKm([[prev.lat, prev.lng], [s.lat, s.lng]]) > 0.05) {
      ends.push({ s, clock: mpRideClock(l.departs_at, l.departs_approx), kind: i ? 'change' : 'start' });
    }
    ends.push({ s: l.stops.at(-1), clock: mpRideClock(l.arrives_at, l.arrives_approx), kind: i === legs.length - 1 ? 'end' : 'change' });
  });
  return ends;
}
// A trip's map: every place paid at, every ride and train in its country at once
const MP_TRIP_ENDS_ZOOM = 11;  // the rides' ends shown from this near on: further off they'd lie in a heap
const MP_TRIP_MAP_KM = 100;  // a ride, a train's end this near one of the country's places is in the trip there
// spots: [{p: place, icon, row}], rides: [{legs, row}], ways: [{pts, colour, what, row}] (the trains, by their
// tickets). Those of the country only (the bus to Larnaca on the way to Budapest isn't Hungary's), a place's
// payments under one dot; fit: the points to show at first (not London's end of the Eurostar)
function mpTripMapData(country, spots, rides, ways) {
  const inIt = spots.filter(s => s.p.country === country), kept = inIt.length ? inIt : spots;
  const near = q => !inIt.length || inIt.some(s => mpRideKm([[s.p.lat, s.p.lng], q]) < MP_TRIP_MAP_KM);
  const places = new Map();
  for (const s of kept) {
    const k = `${mpPlaceName(s.p)}|${s.p.lat.toFixed(4)}|${s.p.lng.toFixed(4)}`;
    if (!places.has(k)) places.set(k, { p: s.p, icon: s.icon, rows: [] });
    places.get(k).rows.push(s.row);
  }
  // A ticket can be the only purchase in a city far from the trip's shops.
  const here = rides.flatMap(r => mpRideJourneys(r.legs).map(legs => ({ ...r, legs })))
    .filter(r => !r.legs.some(l => l.for_other_passenger))
    .filter(r => country && r.country ? r.country === country : r.legs.some(l => l.stops.some(s => near([s.lat, s.lng]))));
  const through = ways.filter(w => near(w.pts[0]) || near(w.pts.at(-1)));
  const ridePoints = here.flatMap(r => {
    const points = r.legs.flatMap(mpRidePoints);
    return country && r.country === country ? points : points.filter(near);
  });
  return { places: [...places.values()], rides: here, ways: through,
    fit: [...kept.map(s => [s.p.lat, s.p.lng]), ...ridePoints, ...through.flatMap(w => [w.pts[0], w.pts.at(-1)]).filter(near)] };
}
async function mpOpenTripMap(title, d) {
  const dlg = mpRideDialog(), e = v => mpEscapeHtml(String(v)), byMode = mpRideByMode();
  const count = (n, one) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : '');
  const cities = [...new Set(d.rides.map(r => mpRideMetro(r.legs)).filter(Boolean))];
  dlg.map?.remove();
  dlg.map = null;
  dlg.innerHTML = `<div style="display:flex;justify-content:space-between;gap:12px;align-items:start"><div style="font-size:14px;line-height:1.6"><b>${e(title)}</b>
    <div class="muted">${[count(d.places.length, 'place'), count(d.rides.length, 'ride'), count(d.ways.length, 'ticket')].filter(Boolean).join(' · ')}</div></div>
    <button type="button" data-close aria-label="Close">✕</button></div>
    <div data-map style="height:min(70vh,680px);margin:10px 0;border-radius:6px;background:#0d1117"></div>
    ${cities.length ? `<div style="text-align:right;font-size:13px"><label style="cursor:pointer"><input type="checkbox" data-ride-whole${mpRideWhole() ? ' checked' : ''}> whole metro</label></div>` : ''}`;
  if (!dlg.open) dlg.showModal();
  mpTripsGlobeRun(true);
  const box = dlg.querySelector('[data-map]');
  try { await mpRideLeaflet(); } catch (err) { box.textContent = err.message; return; }
  if (!dlg.open || !box.isConnected) return;
  const map = dlg.map = L.map(box, { renderer: L.svg({ padding: 1 }) });
  mpRideTiles(map);
  map.fitBounds(L.latLngBounds(d.fit), { padding: [36, 36], maxZoom: 16 });
  // what was paid: a line a payment
  const paid = r => `<div style="white-space:nowrap">${e(r.day)} · ${e(mpShortDesc(r.description || ''))} · ${e(mpExpAmount(Number(r.amount), r.currency))}</div>`;
  const info = html => [html, { maxWidth: 420, maxHeight: 260 }];
  const line = (pts, color, width, look, words, row, edge = '#ffffff') => {
    L.polyline(pts, { color: edge, weight: width + 3, opacity: 0.85, interactive: false }).addTo(map);
    L.polyline(pts, { color, weight: width, dashArray: look }).addTo(map);
    // (a wide unseen one over it: easy to hit)
    L.polyline(pts, { color, weight: 16, opacity: 0 }).bindTooltip(words, { sticky: true }).bindPopup(...info(`${words}${paid(row)}`)).addTo(map);
  };
  for (const w of d.ways) line(w.pts, w.colour, 4, '10 6', `<div><b>${e(w.what)}</b></div>`, w.row);
  const wordsOf = r => r.legs.map(l => `<div><b>${MP_RIDE_MODES[l.mode][0]} ${e(l.line || '')} ${e(l.stops[0].name)} → ${e(l.stops.at(-1).name)}</b></div>`).join('');
  for (const r of d.rides) {
    const words = wordsOf(r);
    for (const l of r.legs) line(mpRidePoints(l), mpRideColour(l, byMode), 4, l.mode === 'walk' ? '2 8' : null, words, r.row, mpRideEdge(l));
  }
  for (const x of d.places) {
    const name = `<b>${e(mpPlaceName(x.p))}</b>`;
    L.marker([x.p.lat, x.p.lng], { icon: L.divIcon({ className: '', iconSize: [28, 28],
      html: `<div style="width:24px;height:24px;border-radius:50%;background:#fff;border:2px solid #e5382c;display:flex;align-items:center;justify-content:center;font-size:14px;box-shadow:0 1px 3px #0008">${x.icon}</div>` }) })
      .bindTooltip(name, { direction: 'top', offset: [0, -12] }).bindPopup(...info(`${name}${x.rows.map(paid).join('')}`)).addTo(map);
  }
  // where each was got in (green) and out of (white), the changes smaller; over every line, to be hit
  const ends = L.layerGroup();
  const dot = (at, kind, name, clock, words, row) => L.circleMarker(at, { radius: kind === 'change' ? 4 : 6, color: '#111', weight: 2.5, fillColor: kind === 'start' ? '#2ea043' : '#fff', fillOpacity: 1 })
    .bindTooltip(`${kind === 'end' ? '🏁 ' : ''}<b>${e(name)}</b>${clock ? ` ${e(clock)}` : ''}`, { direction: 'top', offset: [0, -6] }).bindPopup(...info(`${words}${paid(row)}`)).addTo(ends);
  for (const w of d.ways) {
    dot(w.pts.at(-1), 'end', w.to, '', `<div><b>${e(w.what)}</b></div>`, w.row);
    dot(w.pts[0], 'start', w.from, '', `<div><b>${e(w.what)}</b></div>`, w.row);
  }
  for (const r of d.rides) for (const x of mpRideEnds(r.legs).reverse()) dot([x.s.lat, x.s.lng], x.kind, x.s.name || 'stop', x.clock, wordsOf(r), r.row);
  const near = () => { if (map.getZoom() >= MP_TRIP_ENDS_ZOOM) ends.addTo(map); else ends.remove(); };
  near();
  map.on('zoomend', near);
  // which way each goes: drawn again as the map moves, only where it is
  const ways = [...d.ways.map(w => w.pts), ...d.rides.flatMap(r => r.legs.map(mpRidePoints))], arrows = L.layerGroup().addTo(map);
  const point = () => {
    const box = L.bounds(map.containerPointToLayerPoint([-150, -150]), map.containerPointToLayerPoint(map.getSize().add([150, 150])));
    mpRideDrawArrows(map, arrows, ways, 14, p => box.contains([p.x, p.y]));
  };
  point();
  map.on('moveend', point);
  const whole = dlg.querySelector('[data-ride-whole]');
  let metros = null;
  const showMetro = async () => {
    try { metros ||= await Promise.all(cities.map(c => mpRideDrawMetro(map, c, byMode))); } catch (err) { console.warn(err); whole.checked = false; return; }
    if (dlg.map !== map) return;
    for (const m of metros) if (whole.checked) m.addTo(map); else m.remove();
  };
  if (whole) {
    whole.onchange = () => {
      try { localStorage.setItem(MP_RIDE_WHOLE, whole.checked ? '1' : '0'); } catch (err) { console.warn(err); }
      showMetro();
    };
    if (whole.checked) showMetro();
  }
}
// all: every leg of the payment; one journey of them on the map, the others a click away in the list
// view: the map as it was, when it is to stay there
async function mpOpenRide(all, day, journey = 0, view = null) {
  const byMode = mpRideByMode();
  const journeys = mpRideJourneys(all), legs = journeys[journey] || journeys[0];
  const dlg = mpRideDialog();
  const pts = legs.map(mpRidePoints), city = mpRideMetro(legs);
  const first = legs[0].stops[0], last = legs.at(-1).stops.at(-1);
  const km = l => mpRideKm(mpRidePoints(l)).toFixed(1);
  const row = l => `<div><span style="display:inline-block;width:26px;height:5px;border-radius:3px;vertical-align:middle;background:${mpRideColour(l, byMode)};box-shadow:0 0 0 1px #ffffffb3"></span> ${MP_RIDE_MODES[l.mode][0]} ${mpEscapeHtml(l.line || '')}
    ${mpEscapeHtml(l.stops[0].name)} ${mpRideClock(l.departs_at, l.departs_approx)} → ${mpEscapeHtml(l.stops.at(-1).name)} ${mpRideClock(l.arrives_at, l.arrives_approx)}
    <span class="muted">· ${km(l)} km${MP_RIDE_BY_ROAD.has(l.mode) || l.mode === 'walk' ? '' : ` · ${l.stops.length - 1} stop${l.stops.length === 2 ? '' : 's'}`}</span></div>`;
  const rows = journeys.length === 1 ? legs.map(row).join('') : journeys.map(j => `<div data-journey style="cursor:pointer;margin-top:4px;padding:3px 8px;border-radius:6px;border:1px solid ${j === legs ? '#58a6ff' : '#30363d'};opacity:${j === legs ? 1 : 0.6}">${j.map(row).join('')}</div>`).join('');
  dlg.map?.remove();
  dlg.map = null;
  dlg.innerHTML = `<div style="display:flex;justify-content:space-between;gap:12px;align-items:start"><div style="font-size:14px;line-height:1.6"><b>${mpEscapeHtml(day)}</b>${rows}</div>
    <button type="button" data-close aria-label="Close">✕</button></div>
    <div data-map style="height:min(62vh,560px);margin:10px 0;border-radius:6px;background:#0d1117"></div>
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:13px"><a href="https://www.google.com/maps/dir/?api=1&origin=${first.lat},${first.lng}&destination=${last.lat},${last.lng}&travelmode=${legs.every(l => MP_RIDE_BY_ROAD.has(l.mode)) ? 'driving' : 'transit'}" target="_blank" rel="noopener" style="color:#58a6ff">Open in Google Maps</a>
    <span style="display:flex;gap:14px">${journeys.length > 1 ? `<label style="cursor:pointer"><input type="checkbox" data-ride-keep${mpRideRefit() ? '' : ' checked'}> keep map position</label>` : ''}
    ${all.some(l => MP_RIDE_LINES[l.line]) ? `<label style="cursor:pointer"><input type="checkbox" data-ride-lines${byMode ? '' : ' checked'}> line colours</label>` : ''}
    ${city ? `<label style="cursor:pointer"><input type="checkbox" data-ride-whole${mpRideWhole() ? ' checked' : ''}> whole metro</label>` : ''}</span></div>`;
  const keep = dlg.querySelector('[data-ride-keep]');
  if (keep) keep.onchange = () => { try { localStorage.setItem(MP_RIDE_REFIT, keep.checked ? '0' : '1'); } catch (e) { console.warn(e); } };
  dlg.querySelectorAll('[data-journey]').forEach((b, n) => {
    b.onclick = () => mpOpenRide(all, day, n, keep.checked && dlg.map && mpRideInSight(dlg.map, journeys[n]) ? mpRideView(dlg.map) : null);
  });
  const lines = dlg.querySelector('[data-ride-lines]');
  if (lines) {
    lines.onchange = () => {
      try { localStorage.setItem(MP_RIDE_BY_MODE, lines.checked ? '0' : '1'); } catch (e) { console.warn(e); }
      mpOpenRide(all, day, journey, mpRideView(dlg.map));
    };
  }
  if (!dlg.open) dlg.showModal();
  mpTripsGlobeRun(true);  // the trips' globe not drawn under the map
  const box = dlg.querySelector('[data-map]');
  try { await mpRideLeaflet(); } catch (e) { box.textContent = e.message; return; }
  if (!dlg.open || !box.isConnected) return;
  // the way drawn a screen further each side: there while the map is dragged, not only once it's let go
  const map = dlg.map = L.map(box, { renderer: L.svg({ padding: 1 }) });
  mpRideTiles(map);
  // every journey's view, not this one's: the map stays put when another is picked
  if (view) map.setView(view.at, view.zoom, { animate: false });
  else map.fitBounds(L.latLngBounds(all.flatMap(mpRidePoints)), { padding: [36, 36] });
  const whole = dlg.querySelector('[data-ride-whole]');
  let metro = null;
  const showMetro = async () => {
    try { metro ||= await mpRideDrawMetro(map, city, byMode); } catch (e) { console.warn(e); whole.checked = false; return; }
    if (dlg.map !== map) return;
    if (whole.checked) metro.addTo(map); else metro.remove();
  };
  if (whole) {
    whole.onchange = () => {
      try { localStorage.setItem(MP_RIDE_WHOLE, whole.checked ? '1' : '0'); } catch (e) { console.warn(e); }
      showMetro();
    };
    if (whole.checked) showMetro();
  }
  legs.forEach((l, i) => {
    const color = mpRideColour(l, byMode);
    L.polyline(pts[i], { color: '#1f2937', weight: 11, opacity: 0.55 }).addTo(map);
    L.polyline(pts[i], { color: mpRideEdge(l), weight: 9, opacity: 0.9 }).addTo(map);
    L.polyline(pts[i], { color, weight: 5, dashArray: l.mode === 'walk' ? '2 8' : null }).addTo(map);
    for (const s of l.stops.slice(1, -1)) L.circleMarker([s.lat, s.lng], { radius: 3.5, color, weight: 2, fillColor: '#fff', fillOpacity: 1 })
      .bindTooltip(mpEscapeHtml(s.name || 'stop')).addTo(map);
  });
  const ends = mpRideEnds(legs).map(({ s, clock }) => [s, clock]);
  const tips = ends.map(([s, at], i) => L.circleMarker([s.lat, s.lng], { radius: 7, color: '#111', weight: 3, fillColor: i ? '#fff' : '#2ea043', fillOpacity: 1 })
    .bindTooltip(`${i === ends.length - 1 ? '🏁 ' : ''}<b>${mpEscapeHtml(s.name)}</b>${at ? ` ${at}` : ''}`, { permanent: true, direction: 'right', offset: [8, 0] }).addTo(map).getTooltip());
  const place = () => mpRidePlaceNames(map, ends.map(([s]) => [s.lat, s.lng]), tips, pts);
  const arrows = L.layerGroup().addTo(map);
  const point = () => mpRideDrawArrows(map, arrows, pts, 18);
  const redraw = () => { place(); point(); };
  redraw();
  map.on('zoomend', redraw);
}

// Group only explicitly linked payments present in this view. Keep the
// fare's position in the sorted list and each bank row's own time and amount.
function mpRidePaymentRows(rows, chains, rideOf, render) {
  const groups = new Map();
  for (const r of rows) {
    const key = (r.external_source ?? r.src) + '|' + (r.external_id ?? r.xid);
    const name = chains?.get(key);
    if (!name?.startsWith('ride-tip:')) continue;
    if (!groups.has(name)) groups.set(name, { fares: [], tips: [] });
    const g = groups.get(name);
    const legs = rideOf?.get(key) || r.ride;
    (legs?.[0]?.mode === 'taxi' ? g.fares : g.tips).push(r);
  }
  const pairs = new Map(), nested = new Set();
  const currency = r => r.currency ?? r.ccy;
  const amount = r => Number(r.amount ?? r.amt);
  for (const { fares, tips } of groups.values()) {
    if (fares.length !== 1 || tips.length !== 1) continue;
    const [fare] = fares, [tip] = tips;
    if (currency(fare) !== currency(tip) || !(amount(fare) > 0 && amount(tip) > 0)) continue;
    pairs.set(fare, tip);
    nested.add(tip);
  }
  return rows.map(r => {
    if (nested.has(r)) return '';
    const tip = pairs.get(r);
    if (!tip) return render(r);
    const total = mpExpAmount(amount(r) + amount(tip), currency(r));
    return render(r, 'ride-fare', total) + render(tip, 'ride-tip');
  }).join('');
}

function mpRideTotal(total) {
  return total ? `<div class="ride-total">${mpEscapeHtml(total)} incl. tip</div>` : '';
}
