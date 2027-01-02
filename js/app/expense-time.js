// Accounting days and matching keys stay on the statement clock. Only the
// displayed date/time and the ordering within a ledger use the instant.
const mpExpenseZones = {
  AE:'Asia/Dubai', AL:'Europe/Tirane', AM:'Asia/Yerevan', AT:'Europe/Vienna', AZ:'Asia/Baku',
  BA:'Europe/Sarajevo', BE:'Europe/Brussels', BY:'Europe/Minsk', CH:'Europe/Zurich', CN:'Asia/Shanghai',
  CY:'Asia/Nicosia', CZ:'Europe/Prague', DE:'Europe/Berlin', EE:'Europe/Tallinn', EG:'Africa/Cairo',
  FI:'Europe/Helsinki', FR:'Europe/Paris', GB:'Europe/London', GE:'Asia/Tbilisi', GR:'Europe/Athens',
  HK:'Asia/Hong_Kong', HU:'Europe/Budapest', IL:'Asia/Jerusalem', IN:'Asia/Kolkata', IT:'Europe/Rome',
  JO:'Asia/Amman', KG:'Asia/Bishkek', KH:'Asia/Phnom_Penh', KR:'Asia/Seoul', LT:'Europe/Vilnius',
  LU:'Europe/Luxembourg', LV:'Europe/Riga', ME:'Europe/Podgorica', MK:'Europe/Skopje', MO:'Asia/Macau',
  MY:'Asia/Kuala_Lumpur', NL:'Europe/Amsterdam', PH:'Asia/Manila', PL:'Europe/Warsaw', RS:'Europe/Belgrade',
  SE:'Europe/Stockholm', SG:'Asia/Singapore', SK:'Europe/Bratislava', TH:'Asia/Bangkok', TJ:'Asia/Dushanbe',
  TR:'Europe/Istanbul', UA:'Europe/Kiev', UZ:'Asia/Tashkent', VA:'Europe/Rome', VN:'Asia/Ho_Chi_Minh',
};
// The trip's city takes precedence over a country with several time zones.
const mpExpenseCityZones = Object.fromEntries(Object.entries({
  'Asia/Hebron': 'Bethlehem', 'Asia/Dubai': 'Dubai',
  'Europe/Moscow': 'Moscow|Balakhna|Saint Petersburg|St Petersburg|Nizhny Novgorod|Kazan|Yoshkar-Ola|Sochi|Vladimir|Yaroslavl|Ivanovo|Saransk|Grozny|Makhachkala|Volgograd',
  'Europe/Samara': 'Samara', 'Europe/Saratov': 'Saratov', 'Europe/Kaliningrad': 'Kaliningrad|Zelenogradsk',
  'Asia/Yekaterinburg': 'Yekaterinburg|Perm', 'Asia/Omsk': 'Omsk', 'Asia/Novosibirsk': 'Novosibirsk|Akademgorodok',
  'Asia/Krasnoyarsk': 'Krasnoyarsk', 'Asia/Irkutsk': 'Irkutsk|Listvyanka', 'Asia/Vladivostok': 'Vladivostok|Khabarovsk',
  'Asia/Almaty': 'Almaty|Astana', 'Asia/Makassar': 'Bali',
  'America/New_York': 'New York|Philadelphia|Washington|Boston|Miami|Miami Beach', 'America/Chicago': 'Chicago',
  'America/Los_Angeles': 'Los Angeles|Las Vegas|Sunnyvale|Bixby Bridge|Santa Cruz|Carmel|Googleplex|Apple Park|Stanford|San Jose|San Francisco',
  'America/Phoenix': 'Grand Canyon', 'Europe/Madrid': 'Barcelona|Madrid', 'Europe/London': 'London', 'Europe/Paris': 'Paris',
}).flatMap(([zone, names]) => names.split('|').map(name => [name, zone])));
const mpExpenseFormats = new Map();
function mpExpenseWall(ms, zone) {
  if (!mpExpenseFormats.has(zone)) mpExpenseFormats.set(zone, new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23',
  }));
  const p = Object.fromEntries(mpExpenseFormats.get(zone).formatToParts(ms).map(x => [x.type, x.value]));
  return { day: p.year + '-' + p.month + '-' + p.day, at: p.hour + ':' + p.minute };
}

function mpExpenseLocation(ms, refs) {
  const day = new Date(ms).toISOString().slice(0, 10);
  const flights = refs.timedFlights || [];
  const next = flights.find(f => f.out > ms);
  const last = flights.findLast(f => f.out <= ms);
  // A ticket paid for in advance says nothing about the buyer's location.
  // At a connection use the actual arrival and departure, even across midnight.
  if (last && ms < last.end) return null;
  if (last?.to && ms - last.end < 86400000) return last.to;
  if (next?.from && next.out - ms < 86400000) return next.from;
  const trips = (refs.tripInputs?.trips || []).filter(t => !t.hidden && t.start_day <= day && day <= t.end_day)
    .sort((a,b) => b.start_day.localeCompare(a.start_day));
  const t = trips[0];
  const city = refs.tripInputs?.cities?.filter(c => c.trip_id === t?.id && c.start_day <= day && day <= c.end_day)
    .sort((a,b) => b.start_day.localeCompare(a.start_day))[0]?.city;
  const period = refs.periods?.filter(p => p.start_day <= day && (!p.end_day || day <= p.end_day))
    .sort((a,b) => b.start_day.localeCompare(a.start_day))[0];
  const place = city || (!t && period?.place);
  if (Object.hasOwn(mpExpenseCityZones, place)) return mpExpenseCityZones[place];
  const country = t?.country || (place && mpTripPlaceCountry(place));
  // Trips records both homes before the first life period in Moscow time.
  if (!t && !period && refs.periods?.length && day < refs.periods[0].start_day) return 'Europe/Moscow';
  if (country === 'RU' && (city || last?.country !== 'RU' || ms - last.end > 31 * 86400000)) return 'Europe/Moscow';
  if (mpExpenseZones[country]) return mpExpenseZones[country];
  // A composite itinerary can overlap the home period before departure.
  if (!t && !country && next?.from && period?.place?.includes(',')) {
    const first = period.place.split(',')[0].trim();
    if (mpExpenseZones[mpTripPlaceCountry(first)] === next.from) return next.from;
  }
  if (last?.to && (last.country === country || !country) && ms - last.end < 31 * 86400000) return last.to;
  return null;
}

// Hand-entered times and ride legs are local wall times stored with a Z.
// Check the inverse, including ambiguous and skipped hours at DST changes.
function mpExpenseLocalInstant(stamp, refs, fixedZone) {
  if (!Number.isFinite(stamp)) return;
  const zoneAt = ms => fixedZone || mpExpenseLocation(ms, refs);
  const minute = Math.floor(stamp / 60000) * 60000;
  const offsets = new Set();
  for (const probe of [minute, minute - 43200000, minute + 43200000]) {
    const zone = zoneAt(probe);
    if (!zone) continue;
    const w = mpExpenseWall(probe, zone);
    offsets.add(Date.parse(w.day + 'T' + w.at + ':00Z') - probe);
  }
  const valid = [...offsets].filter(offset => {
    const zone = zoneAt(minute - offset);
    if (!zone) return false;
    const w = mpExpenseWall(minute - offset, zone);
    return Date.parse(w.day + 'T' + w.at + ':00Z') === minute;
  });
  if (valid.length === 1) return stamp - valid[0];
}

// These rows have a synthetic sequence within the day, not a purchase time.
function mpExpenseDateOnly(r) {
  return /^(estimate_fee|estimate_broker|estimate_transfer|cash_csv:extrapolated)(:|$)/.test(r.src)
    && !r.handTime && !r.rideTime;
}

// A ride's pickup city is stronger evidence than a nearby flight, especially
// on itineraries with a missing leg.
function mpExpenseRideZone(r) {
  if (!/^wheely_csv(:|$)/.test(r.src)) return;
  const city = r.description?.match(/\(([^()]+)\)$/)?.[1];
  if (Object.hasOwn(mpExpenseCityZones, city)) return mpExpenseCityZones[city];
}

function mpExpenseReceiptTime(r, refs) {
  if (r.at || r.handTime || r.rideTime) return;
  const receipt = refs?.receiptOf?.get(r.src + '|' + r.xid);
  if (!receipt?.purchasedAt || receipt.source !== 'receipt_csv') return;
  const zone = Object.hasOwn(mpExpenseCityZones, receipt.city)
    ? mpExpenseCityZones[receipt.city] : mpExpenseZones[receipt.country];
  return mpExpenseLocalInstant(Date.parse(receipt.purchasedAt), refs, zone);
}

function mpExpenseInstant(r, refs = mpExpCache?.refs) {
  const key = r.src + '|' + r.xid;
  const manual = refs?.timeOf?.get(key);
  const exact = r.src === 'revolut_csv' ? refs?.revolutTime?.get(r.xid) : undefined;
  if (manual || r.handTime || r.rideTime) {
    const local = mpExpenseLocalInstant(Date.parse(manual?.authorized_at || r.ts), refs, mpExpenseRideZone(r));
    // Older manual entries sometimes use the receipt's zone. Keep the
    // bank's seconds when the minute agrees across whole-hour offsets.
    if (Number.isFinite(exact) && (manual?.authorized_approx || Math.floor(local / 60000) % 60 === Math.floor(exact / 60000) % 60)) return exact;
    return local ?? exact;
  }
  if (Number.isFinite(exact)) return exact;
  if (!r.at) return mpExpenseReceiptTime(r, refs);
  if (mpExpenseDateOnly(r)) return;
  const wall = Date.parse((r.paid_day || r.day) + 'T' + r.at.slice(0,5) + ':00Z');
  // Income and transfer rows can have just a date and HH:MM, without a zone.
  const stamp = /(?:Z|[+-]\d\d:?\d\d)$/.test(r.ts) ? Date.parse(r.ts) : wall;
  const source = (r.src || '').split(':')[0];
  // The T-Bank API importer already converts to MSK. The Wise exports in
  // this account are UTC+3 (paired top-ups agree in summer and winter).
  if (/^(t_bank_csv|tbank_api|tbank_broker_xlsx|sber_csv|ozon_bank_csv|yandex_bank_csv|atomyze_xlsx|finuslugi_csv|qiwi_csv|yoomoney_csv|yoomoney_email|wise_csv)$/.test(source)) return stamp - 3 * 3600000;
  if (source === 'credo_bank_csv') return stamp - 4 * 3600000;
  // IBKR reports Eastern Time, including changes between EST and EDT.
  if (source === 'ibkr_csv') return mpExpenseLocalInstant(stamp, refs, 'America/New_York');
  if (/^(cash_csv|receipt_csv|wheely_csv)$/.test(source)) return mpExpenseLocalInstant(stamp, refs, mpExpenseRideZone(r));
  if (source === 'mobile_balance' || /^openbanking_/.test(source) || /^(revolut_invest_csv|freedom24_xlsx|remotepass_csv)$/.test(source)) return stamp;
  // Unknown wall clocks must not be labelled UTC.
}
function mpExpenseOrder(r) {
  const ms = mpExpenseInstant(r);
  if (Number.isFinite(ms)) return ms;
  if (r.ts?.length > 16 && Number.isFinite(Date.parse(r.ts))) return Date.parse(r.ts);
  return Date.parse(r.day + 'T' + (r.at || '00:00').slice(0,5) + ':00Z');
}
function mpExpenseNewest(a, b) { return mpExpenseOrder(b) - mpExpenseOrder(a)
  || (a.src === 'transit_card' && b.src === a.src ? b.id - a.id : 0); }

function mpExpenseWhen(r) {
  const ms = mpExpenseInstant(r);
  if (!Number.isFinite(ms)) {
    if (mpExpenseDateOnly(r)) return r.day;
    return r.day + mpTimeHtml(r) + (r.at ? ' <small title="Time zone unknown">source</small>' : '');
  }
  const local = document.getElementById('exp_clock').value === 'local';
  const rideZone = local && mpExpenseRideZone(r);
  const flight = local && !rideZone && mpExpCache.refs.timedFlights?.find(f => f.out <= ms && ms < f.end);
  if (flight?.from && flight.to) {
    const airportTime = (zone, code) => {
      const w = mpExpenseWall(ms, zone);
      const label = /^[A-Z]{3}$/.test(code) ? code : zone;
      return w.day + ' ' + mpTimeHtml({ ...r, at: w.at }) + ' <small>' + label + '</small>';
    };
    return airportTime(flight.from, flight.origin) + '<br>→ ' + airportTime(flight.to, flight.destination);
  }
  const zone = rideZone || local && (mpExpenseLocation(ms, mpExpCache.refs) || mpExpenseMerchantZone(r)) || 'UTC';
  const wall = mpExpenseWall(ms, zone);
  const receipt = !r.at && !mpExpCache.refs.timeOf?.has(r.src + '|' + r.xid)
    && !(r.src === 'revolut_csv' && mpExpCache.refs.revolutTime?.has(r.xid));
  const label = (zone === 'UTC' && local ? 'UTC · location unknown' : zone) + (receipt ? ' · время из чека' : '');
  const clock = mpTimeHtml({ ...r, at: wall.at, approx: r.approx && ms !== mpExpCache.refs.revolutTime?.get(r.xid) });
  return wall.day + ' <span title="' + label + '">' + clock + (local && zone === 'UTC' ? ' UTC' : '') + '</span>';
}

// Only physical purchases with a clear location can disambiguate a travel
// day without flight times. Online payments may be made from anywhere.
function mpExpenseMerchantZone(r) {
  if (/LENTOASEMA.*VANTAA FIN/i.test(r.description)) return 'Europe/Helsinki';
  if (/YANDEX\.(TAXI|EDA).*(MOSCOW|MOSKVA) RUS/i.test(r.description)) return 'Europe/Moscow';
}
