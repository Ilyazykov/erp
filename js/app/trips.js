// The Trips tab: each trip -- where, when, what it cost in all and a day, by category
// (16.12.2026). The trips are kept in `trips` (migration ...323); the tab finds them
// from the spending itself (mpTripsFind) and adds the new ones each time it opens.

// What a trip costs: every counted expense of its days but home's -- what home costs whether
// one is away or not (rent, bills, subscriptions, taxes, the therapist online, money to people)
const MP_TRIP_HOME_CATS = ['Rent & housing', 'Nizhny flat bills', 'Bills & utilities', 'Phone & internet',
  'Subscriptions & services', 'AI subscriptions', 'Psychotherapy', 'Government & taxes', 'Education', 'Transfers to people'];
// ... and what is paid ahead -- tickets, hotels, visas: counted to the trip that starts
// within MP_TRIP_AHEAD_DAYS after (one bought on another trip stays that trip's)
const MP_TRIP_AHEAD_CATS = ['Flights', 'Intercity trains', 'Hotels', 'Visas', 'Other travel', 'Travel public transport', 'Travel entertainment'];
const MP_TRIP_AHEAD_DAYS = 60;
// A TfL fare can be collected again after departure and renamed on settlement.
const MP_TRIP_TFL = /\btransport for london\b|\btfl[\s*-]+(?:travel|unpaid[\s*-]+fares?)\b/i;
const MP_TRIP_TFL_DAYS = 7;
// ... and a bank's or a broker's own fee (a deal's commission, an account's upkeep, a transfer's): not the trip's,
// whatever its day (the user, 28.12.2026). Of Fees only what was lost on an exchange is -- but a broker's exchange.
const mpTripBankFee = r => r.category === 'Fees' && !/^Lost on the exchange: (?!Сделка)/.test(r.description || '');
// A trip is marked as not all recorded (the user, 18.12.2026) when cash taken out before it went
// somewhere unknown -- cash in (an ATM, a transfer collected) within MP_TRIP_CASH_BEFORE days before
// it or on it, then "Unidentified cash spending" in that currency from its start to a week after (the
// unidentified spending is put in weekly) -- or when a card with no statements was paid with on its
// days (UniCredit, January - April 2024: its payments extrapolated, "no statements").
const MP_TRIP_CASH_BEFORE = 14;
function mpTripUnrecorded(t, { cashIn = [], unidentified = [], noStatements = [] }) {
  const n = mpTripNum, start = n(t.start_day), end = n(t.end_day);
  const card = noStatements.find(r => n(r.day) >= start && n(r.day) <= end);
  if (card) return `paid with ${card.account}, a card with no statements then`;
  const lost = unidentified.find(u => n(u.day) >= start && n(u.day) <= end + 7
    && cashIn.some(c => c.currency === u.currency && n(c.day) >= start - MP_TRIP_CASH_BEFORE && n(c.day) <= Math.min(end, n(u.day))));
  if (lost) return `cash taken out before it (${lost.currency}) went unrecorded`;
  return '';
}
// The currency paid in, when it tells the country. A card's own currency doesn't: dollars,
// euros, roubles, lira, dinars, lari, yuan were paid on trips anywhere.
const MP_TRIP_CCY_COUNTRY = { GBP: 'GB', AED: 'AE', HUF: 'HU', MKD: 'MK', ALL: 'AL', AMD: 'AM', INR: 'IN', THB: 'TH',
  VND: 'VN', KHR: 'KH', MYR: 'MY', SGD: 'SG', IDR: 'ID', HKD: 'HK', MOP: 'MO', JOD: 'JO', EGP: 'EG', KZT: 'KZ', KGS: 'KG',
  UZS: 'UZ', TJS: 'TJ', AZN: 'AZ', BAM: 'BA', CHF: 'CH', CZK: 'CZ', PLN: 'PL', JPY: 'JP', KRW: 'KR', ILS: 'IL', BGN: 'BG',
  RON: 'RO', SEK: 'SE', NOK: 'NO', DKK: 'DK', ISK: 'IS', CAD: 'CA', AUD: 'AU', MXN: 'MX', BRL: 'BR' };
// The country codes a card statement writes (ISO 3166 alpha-3) and their two-letter ones: 'MNEME' is MNE, ME
const MP_TRIP_ISO3 = new Map(`ABWAW AFGAF AGOAO AIAAI ALBAL ANDAD AREAE ARGAR ARMAM ASMAS ATAAQ ATFTF ATGAG AUSAU AUTAT AZEAZ BDIBI BELBE
BENBJ BESBQ BFABF BGDBD BGRBG BHRBH BHSBS BIHBA BLMBL BLRBY BLZBZ BMUBM BOLBO BRABR BRBBB BRNBN BTNBT BVTBV
BWABW CAFCF CANCA CCKCC CHECH CHLCL CHNCN CIVCI CMRCM CODCD COGCG COKCK COLCO COMKM CPVCV CRICR CUBCU CUWCW
CXRCX CYMKY CYPCY CZECZ DEUDE DJIDJ DMADM DNKDK DOMDO DZADZ ECUEC EGYEG ERIER ESHEH ESPES ESTEE ETHET FINFI
FJIFJ FLKFK FRAFR FROFO GABGA GBRGB GEOGE GGYGG GHAGH GIBGI GINGN GLPGP GMBGM GNBGW GNQGQ GRCGR GRDGD GRLGL
GTMGT GUFGF GUMGU GUYGY HKGHK HMDHM HNDHN HRVHR HTIHT HUNHU IDNID IMNIM INDIN IOTIO IRLIE IRNIR IRQIQ ISLIS
ISRIL ITAIT JAMJM JEYJE JORJO JPNJP KAZKZ KENKE KGZKG KHMKH KIRKI KNAKN KORKR KWTKW LAOLA LBNLB LBRLR LBYLY
LCALC LIELI LKALK LSOLS LTULT LUXLU LVALV MACMO MARMA MCOMC MDAMD MDGMG MDVMV MEXMX MHLMH MKDMK MLIML MLTMT
MMRMM MNEME MNGMN MNPMP MOZMZ MRTMR MSRMS MTQMQ MUSMU MWIMW MYSMY MYTYT NAMNA NCLNC NERNE NFKNF NGANG NICNI
NIUNU NLDNL NORNO NPLNP NRUNR NZLNZ OMNOM PAKPK PANPA PCNPN PERPE PHLPH PLWPW PNGPG POLPL PRIPR PRKKP PRTPT
PRYPY PSEPS PYFPF QATQA REURE ROURO RUSRU RWARW SAUSA SDNSD SENSN SGPSG SGSGS SHNSH SJMSJ SLBSB SLESL SLVSV
SMRSM SOMSO SPMPM SRBRS SSDSS STPST SURSR SVKSK SVNSI SWESE SWZSZ SXMSX SYCSC SYRSY TCATC TCDTD TGOTG THATH
TJKTJ TKLTK TKMTM TLSTL TONTO TTOTT TUNTN TURTR TUVTV TWNTW TZATZ UGAUG UKRUA URYUY USAUS UZBUZ VATVA VCTVC
VENVE VGBVG VIRVI VNMVN VUTVU WLFWF WSMWS YEMYE ZAFZA ZMBZM ZWEZW`.split(/\s+/).map(w => [w.slice(0, 3), w.slice(3)]));
// A row's country by its description's code: the last one that is a country's (POS, OOO, DOO aren't)
const mpTripCode = s => (s.codes || []).map(c => MP_TRIP_ISO3.get(c)).filter(Boolean).at(-1) ?? null;
// the country of an expense by the code in its description ("... NEW YORK USA"), as trip_signals
// reads it (migration ...324); none for an online shop's
// (a TBC cash machine, "ATM TBC-162 (VERA 2)", stands in Georgia: cash taken out there before the flight)
const mpTripDescCountry = d => (/\bATM TBC-\d/.test(d || '') ? 'GE' : /internet|www\.|\.com/i.test(d || '') ? null
  : [...(d || '').matchAll(/(?:^|[ (])(?<!VIET )([A-Z]{3})(?=[- ]+[A-Z]|$)/g)].map(m => MP_TRIP_ISO3.get(m[1])).filter(Boolean).at(-1) ?? null);
const mpTripNum = d => Date.parse(d + 'T00:00:00Z') / 864e5;
const mpTripIso = n => new Date(n * 864e5).toISOString().slice(0, 10);

// The trips in the spending. signals: trip_signals' rows ({day, travel, currency, country, codes}:
// a Travel * expense, one with a place, one with a country code in its description); periods:
// life_periods ({start_day, end_day, place}). Home: the country most places and codes are of
// within 90 days, the days with a Travel * expense or in a life period of up to 60 days left out.
// A code seen at home in 5 months or more is an online shop's (Airalo SGP) and tells nothing.
// A day is a trip's when it has a Travel * expense or a place abroad, or -- next to such a day in
// one life period -- a code abroad (a code alone makes none: the museum in Mostar after the bus
// tickets out of Budva does). Days up to 3 apart, or in one life period, are one journey with at
// least 3 such expenses (a ticket bought ahead alone is none); it's cut into trips where the
// country changes: the one most of the day's expenses are of -- by place, code, else the currency
// (MP_TRIP_CCY_COUNTRY) --, home not counted, a tie the new one. A journey with countries: a day
// with none is its life period's country ("Russia") or the trip around it ("Budva, Mostar,
// Sarajevo" is Montenegro and Bosnia); one with none at all is named by its life period ("Central
// Asia"). A single expense elsewhere (an airport on the way) stays in the trip before it.
// [{start_day, end_day, country, place}], country or place null when not known.
function mpTripsFind(signals, periods) {
  const byDay = new Map();
  for (const s of signals) {
    if (!byDay.has(s.day)) byDay.set(s.day, []);
    byDay.get(s.day).push(s);
  }
  const travelDays = new Set(signals.filter(s => s.travel).map(s => s.day));
  const short = (periods || []).filter(p => p.end_day && mpTripNum(p.end_day) - mpTripNum(p.start_day) < 60);
  const len = p => mpTripNum(p.end_day) - mpTripNum(p.start_day);
  const periodOf = d => short.filter(p => p.start_day <= d && p.end_day >= d).sort((a, b) => len(a) - len(b))[0] || null;
  const homeSeen = signals.filter(s => !travelDays.has(s.day) && !periodOf(s.day)).map(s => [mpTripNum(s.day), s.country || mpTripCode(s)]).filter(([, c]) => c);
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
  // a code seen at home in 5 months or more is an online shop's (Airalo SGP, Uber USA): it tells
  // nothing. Montenegro next door is seen often, but not as often.
  const abroadMonths = {};
  for (const s of signals) {
    const c = mpTripCode(s);
    if (!c || travelDays.has(s.day) || periodOf(s.day) || c === homeOf(mpTripNum(s.day))) continue;
    (abroadMonths[c] ||= new Set()).add(s.day.slice(0, 7));
  }
  const online = new Set(Object.keys(abroadMonths).filter(c => abroadMonths[c].size >= 5));
  const codeOf = s => { const c = mpTripCode(s); return c && !online.has(c) ? c : null; };
  const days = [];
  let prevCountry = null;
  for (const d of [...byDay.keys()].sort()) {
    const n = mpTripNum(d), home = homeOf(n), rows = byDay.get(d);
    // strong: a place's or a Travel * expense's; a code alone on, say, a bus ticket bought online is weak
    const votes = {}, strong = {};
    for (const s of rows) {
      const c = s.country || codeOf(s) || (s.travel ? MP_TRIP_CCY_COUNTRY[s.currency] : null);
      if (!c || c === home) continue;
      votes[c] = (votes[c] || 0) + 1;
      if (s.country || s.travel) strong[c] = (strong[c] || 0) + 1;
    }
    // a tie is a day of moving on: the new country (a bus out of Budva, a museum in Mostar)
    const country = Object.keys(votes).sort((a, b) => votes[b] - votes[a] || (a === prevCountry) - (b === prevCountry))[0] || null;
    const away = rows.filter(s => s.travel || (s.country && home && s.country !== home));
    const period = periodOf(d)?.place ?? null;
    // a day with only codes abroad is a trip's in the trip's life period (Mostar after the Budva tickets)
    const near = !away.length && country && period && days.at(-1)?.period === period;
    if (!away.length && !near) continue;
    if (country) prevCountry = country;
    // paid at home that day, nowhere abroad, and only a ticket or two of a trip's: bought from home, or
    // the money back for one (the Moscow train's tickets and refund, 13 and 15 Dec 2026, in Tbilisi)
    const atHome = rows.some(s => s.country && s.country === home) && !rows.some(s => s.country && s.country !== home) && away.length <= 2;
    days.push({ n, atHome, rows: away.length || rows.filter(s => codeOf(s)).length, votes: country ? votes[country] : 0,
      weak: country && !strong[country] && votes[country] <= 2, period,
      key: country ? 'c:' + country : period ? 'p:' + period : null });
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
    // a journey neither begins nor ends on such a day at home
    while (run[0]?.atHome) run.shift();
    while (run.at(-1)?.atHome) run.pop();
    if (run.reduce((s, x) => s + x.rows, 0) < 3) continue;
    // a journey with countries: a day that tells none is its life period's country, else the trip's around it
    if (run.some(x => x.key?.startsWith('c:'))) for (const x of run) {
      if (!x.key?.startsWith('p:')) continue;
      const c = mpTripPlaceCountry(x.key.slice(2));
      x.key = c ? 'c:' + c : null;
    }
    let last = run.find(x => x.key)?.key ?? null;
    for (const x of run) { if (x.key) last = x.key; else x.key = last; }
    let segs = [];
    for (const x of run) {
      const s = segs.at(-1);
      if (s && s.key === x.key) s.days.push(x); else segs.push({ key: x.key, days: [x] });
    }
    const votesOf = seg => seg.days.reduce((s, x) => s + x.votes, 0);
    for (let i = 0; segs.length > 1 && i < segs.length; i++) {
      // one expense, or one day of a code or two alone (12GO CYP, Bolt EST), or of one expense and
      // its fee between days of one country (the Indian visa paid in Georgia): the trip around it
      const one = segs[i].days.length === 1 && segs[i].days[0], around = segs[i - 1] && segs[i - 1].key === segs[i + 1]?.key;
      if (rowsOf(segs[i]) > 1 && !(one && (one.weak || (around && votesOf(segs[i]) <= 2)))) continue;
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
  Baku: 'AZ', Istanbul: 'TR', Antalya: 'TR', Turkey: 'TR', Nis: 'RS', Belgrade: 'RS', Budva: 'ME', Becici: 'ME', Bosnia: 'BA',
  Sarajevo: 'BA', Mostar: 'BA', Moscow: 'RU', 'Novi Sad': 'RS', 'Hong Kong': 'HK', Macau: 'MO' };
let mpTripCountryByName = null;
// Codes no longer in use that Intl still names as today's countries (SU "Russia", VD "Vietnam", DD "Germany")
const MP_TRIP_OLD_CODES = new Set(['AN', 'BU', 'CS', 'DD', 'DY', 'FX', 'HV', 'NH', 'RH', 'SU', 'TP', 'UK', 'VD', 'YD', 'YU', 'ZR']);
function mpTripPlaceCountry(place) {
  if (!place) return null;
  if (MP_TRIP_PLACE_ALIASES[place]) return MP_TRIP_PLACE_ALIASES[place];
  if (!mpTripCountryByName) {
    mpTripCountryByName = new Map();
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const a of A) for (const b of A) {
      const name = mpTripCountryName(a + b);
      if (name && name !== a + b && !MP_TRIP_OLD_CODES.has(a + b)) mpTripCountryByName.set(name, a + b);
    }
  }
  return mpTripCountryByName.get(place) ?? null;
}
function mpTripCountryName(c) {
  try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) || c; } catch { return c; }
}
const mpTripTitle = t => t.place || (t.country ? mpTripCountryName(t.country) : 'Trip');
const mpTripFlag = c => (/^[A-Z]{2}$/.test(c || '') ? String.fromCodePoint(...[...c].map(ch => 0x1f1a5 + ch.charCodeAt(0))) : '🧳');
// A trip's countries: its own, else those of its name's places ("Vietnam, Cambodia": VN, KH)
function mpTripCountries(t) {
  if (t.country) return [t.country];
  return [...new Set((t.title || '').split(/,\s*/).map(mpTripPlaceCountry).filter(Boolean))];
}
const mpTripFlags = t => { const cs = mpTripCountries(t); return cs.length ? cs.map(mpTripFlag).join('') : mpTripFlag(null); };

// The trips found set against the ones kept: {insert, remove (ids)}. The tab's own trips (found,
// not edited nor hidden) are what it finds now: one found again stays, the rest go and the new
// ones come (a trip still going on grows, a better rule cuts it anew). A trip edited, hidden or
// put in by hand stays as it is, and nothing found on its days comes in -- nor before the last
// one put in by hand: the list of trips up to it is the user's own (16.12.2026, the years to Oct 2026).
function mpTripsMerge(found, kept) {
  const own = kept.filter(t => t.found && !t.edited && !t.hidden);
  const fixed = kept.filter(t => !own.includes(t));
  const listed = fixed.filter(t => !t.found).reduce((m, t) => (t.end_day > m ? t.end_day : m), '');
  const stays = new Set(), insert = [], update = [];
  for (const f of found) {
    if (f.start_day <= listed || fixed.some(t => t.start_day <= f.end_day && t.end_day >= f.start_day)) continue;
    const title = mpTripTitle(f);
    const same = own.find(t => t.start_day === f.start_day && t.end_day === f.end_day && t.title === title && (t.country || null) === f.country);
    // the same country's trip on overlapping days, only its days moved (a return ticket bought):
    // it keeps its id, and with it its cities and the expenses put in it by hand
    const moved = !same && own.find(t => !stays.has(t.id) && f.country && t.country === f.country
      && t.start_day <= f.end_day && t.end_day >= f.start_day);
    if (same) stays.add(same.id);
    else if (moved) { stays.add(moved.id); update.push({ id: moved.id, title, start_day: f.start_day, end_day: f.end_day }); }
    else insert.push({ title, country: f.country, start_day: f.start_day, end_day: f.end_day, found: true });
  }
  return { insert, update, remove: own.filter(t => !stays.has(t.id)).map(t => t.id) };
}

// Visas: one paid for a country (the UK) or for Schengen is shared by all the trips there from its
// payment to the next visa there (Germany, France, Luxembourg in Dec 2017 share one). Its photos,
// insurance and centre fees paid within MP_TRIP_VISA_NEAR days go with it; a visa centre's fee alone
// (VF Services) is for the zone of the trip it's paid ahead of. Other visas (on arrival) are the
// trip's they're paid on or ahead of, as tickets are.
const MP_TRIP_SCHENGEN = ['AT', 'BE', 'BG', 'CH', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IS', 'IT',
  'LI', 'LT', 'LU', 'LV', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'];
const MP_TRIP_VISA_ZONES = [[/UK Visas|Великобритан/i, 'GB'], [/US VISA|США/i, 'US'],
  [/France|Франци|Hungar|Венгри|German|Германи|Schengen|Шенген/i, 'Schengen']];
const MP_TRIP_VISA_CENTRES = /VF SERVI[CS]ES|VFS Global|TLS ?[CK]ONTA[CK]T/i;
const MP_TRIP_VISA_NEAR = 14;
const MP_TRIP_THERE_AND_BACK = 'the way there and back';
// The ride from home to the airport and back is the whole journey's (the user, 28.12.2026): shared equally by all its
// trips, one right after another (Greece, France, Luxembourg, the UK). Known by the flight: paid by Revolut (its times
// are in UTC, as the flights') in home's money within these hours before a flight out of home or after one back;
// an airport shuttle, bought ahead, within a day before it
const MP_TRIP_HOME_WAY = 'the way between home and the airport';
const MP_TRIP_HOME_WAY_CATS = ['Taxi', 'Travel taxi', 'Public transport', 'Travel public transport'];
const MP_TRIP_TO_AIRPORT_H = 5, MP_TRIP_FROM_AIRPORT_H = 7;
const MP_TRIP_SHUTTLE = /airport shuttle|bumblebee transfers/i;
// the flights as mpTripsSpend takes them
function mpTripFlightTimes(legs, countryOf, airports = []) {
  const points = new Map(airports.map(a => [a.iata, { lat: a.lat, lng: a.lon }]));
  return legs.filter(l => l.mode === 'plane' && l.departs_at && l.arrives_at)
  .map(l => ({ day: l.day, from: countryOf.get(l.from_iata) || null, to: countryOf.get(l.to_iata) || null, out: Date.parse(l.departs_at), in: Date.parse(l.arrives_at),
    origin: l.from_iata, destination: l.to_iata, landing: points.get(l.to_iata) }));
}
const MP_TRIP_DAY_OUT_CATS = ['Travel public transport', 'Intercity trains', 'Flights'];
// a visa paid for a trip that didn't happen, by its expense note: in no trip
const MP_TRIP_VISA_UNUSED = /поездки не было|no trip/i;
const mpTripZone = c => (MP_TRIP_SCHENGEN.includes(c) ? 'Schengen' : c || null);

// A country's money, for telling the trip of a day between two (mpTripsSpend); null: not known
const MP_TRIP_EURO = ['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK',
  'ME', 'XK', 'VA', 'SM', 'MC', 'AD'];
const MP_TRIP_CURRENCY = { GB: 'GBP', US: 'USD', CH: 'CHF', TR: 'TRY', GE: 'GEL', RS: 'RSD', RU: 'RUB', AE: 'AED', HU: 'HUF', CZ: 'CZK',
  PL: 'PLN', SE: 'SEK', NO: 'NOK', DK: 'DKK', IL: 'ILS', AM: 'AMD', AZ: 'AZN', BA: 'BAM', AL: 'ALL', MK: 'MKD', BY: 'BYN', UA: 'UAH',
  KZ: 'KZT', UZ: 'UZS', KG: 'KGS', TJ: 'TJS', JO: 'JOD', EG: 'EGP', IN: 'INR', TH: 'THB', VN: 'VND', KH: 'KHR', MY: 'MYR', SG: 'SGD',
  ID: 'IDR', PH: 'PHP', HK: 'HKD', MO: 'MOP', CN: 'CNY', KR: 'KRW', JP: 'JPY' };
const mpTripCurrency = c => (MP_TRIP_EURO.includes(c) ? 'EUR' : MP_TRIP_CURRENCY[c] || null);
// a trip's: the north of Cyprus pays in lira, though its trips are CY (by the title, as on the globe)
// a ride's last stop is an airport, by the place's name
const mpTripIsAirport = name => /airport|аэропорт/i.test(name || '');
const mpTripMoney = t => (/northern cyprus/i.test(t.title || '') ? 'TRY' : mpTripCurrency(t.country));

// A hotel's stay (hotel_stays) as mpTripsSpend takes it, with the tickets' legs
function mpTripStayLeg(h) {
  return { stay: true, day: h.check_in, out: h.check_out, trip_id: h.trip_id || null, country: h.country || null, city: h.city || null };
}
// Each shown trip's expenses: Map id -> rows. rows: expenses ({day, category, note, ...}). A day two
// trips share (the one left, the one arrived at) is the later trip's. A visa shared by n trips is
// in each as a row with 1/n of the sum (share: n); out.visasLeft: the visas no trip went on.
// moves: Map 'external_source|external_id' -> trip id or null, the expenses put in a trip by hand
// (trip_expense_moves): they go there whatever the rules say
// legs: Map 'external_source|external_id' -> the travel legs that payment bought ({day, trip_id,
// from, to}: from/to the airports' countries), from travel_leg_payments (migration ...332): a ticket is
// the trip its leg goes to, else the one it leaves (the flight home from London), not the next trip
// after the day it was bought. A hotel's stays (mpTripStayLeg, migration ...349) are among them
function mpTripsSpend(trips, rows, periods = [], moves = new Map(), legs = new Map(), flights = []) {
  const shown = trips.filter(t => !t.hidden);
  const moved = r => moves.has(`${r.external_source}|${r.external_id}`);
  // Metered mobile services belong to the day they were used on the trip.
  const homeExpense = r => r.external_source !== 'mobile_balance' && MP_TRIP_HOME_CATS.includes(r.category);
  const homePaid = new Set(rows.filter(homeExpense).map(r => `${r.external_source}|${r.external_id}`));
  // home on a day: the country of a life period of MP_TRIP_LIVED_DAYS or more then
  const homes = periods.filter(p => mpTripNum(p.end_day || '9999-12-31') - mpTripNum(p.start_day) + 1 >= MP_TRIP_LIVED_DAYS)
    .map(p => ({ from: p.start_day, to: p.end_day || '9999-12-31', c: mpTripPlaceCountry(p.place) })).filter(p => p.c);
  const homeOn = day => homes.find(p => p.from <= day && p.to >= day)?.c || null;
  const out = new Map(shown.map(t => [t.id, []]));
  // a trip into the country lived in (the north of Cyprus, walked to from Nicosia): only what was paid
  // on its days in its money (the Turkish card's lira) is its; the rest -- the shops of Nicosia, the
  // tickets bought for the next trip -- is home's as on any day, so the rules below don't see it
  const homeTrips = shown.filter(t => t.country && t.country === homeOn(t.start_day) && mpTripMoney(t) !== mpTripCurrency(t.country));
  const homeTripOf = r => homeTrips.find(t => t.start_day <= r.day && t.end_day >= r.day && r.currency === mpTripMoney(t));
  const byStart = shown.filter(t => !homeTrips.includes(t)).sort((a, b) => (a.start_day < b.start_day ? -1 : a.start_day > b.start_day ? 1 : 0));
  // the journey trip x is in: the trips out of home's country (home), each beginning by the day after another's end
  const journey = (x, home) => {
    const away = byStart.filter(o => o === x || o.country !== home), all = new Set([x]);
    for (const a of all) {
      for (const b of away) if (mpTripNum(b.start_day) <= mpTripNum(a.end_day) + 1 && mpTripNum(b.end_day) >= mpTripNum(a.start_day) - 1) all.add(b);
    }
    return Object.assign(away.filter(o => all.has(o)), { way: MP_TRIP_HOME_WAY });
  };
  // A purchase at a connecting airport belongs to both ends of the journey.
  // Use verified UTC purchase times only. paid_at may contain a local clock.
  const ordered = flights.filter(f => f.destination && f.origin).sort((a, b) => a.out - b.out);
  const connections = [];
  for (let i = 1; i < ordered.length; i++) {
    const a = ordered[i - 1], b = ordered[i];
    if (a.destination !== b.origin || !a.to || a.to !== b.from || a.to === a.from || a.to === b.to
        || b.out <= a.in || b.out - a.in > 24 * 36e5 || a.landing?.lat == null || a.landing.lng == null) continue;
    if (shown.some(t => t.country === a.to && t.start_day <= b.day && t.end_day >= a.day)) continue;
    const left = byStart.find(t => t.country === a.from && t.start_day <= a.day && Math.abs(mpTripNum(t.end_day) - mpTripNum(a.day)) <= 1);
    const next = byStart.find(t => t.country === b.to && t.end_day >= b.day && Math.abs(mpTripNum(t.start_day) - mpTripNum(b.day)) <= 1);
    if (left && next && left !== next) connections.push({ a, b, trips: Object.assign([left, next], { way: 'the layover at ' + a.destination }) });
  }
  const layoverOf = r => {
    if (!Number.isFinite(r.purchaseUtc) || r.spot?.lat == null || r.spot.lng == null) return null;
    return connections.find(({ a, b }) => r.purchaseUtc >= a.in && r.purchaseUtc < b.out
      && r.placeCountry === a.to && mpTripKm(r.spot, a.landing) <= 5)?.trips;
  };
  const homeWayOf = r => {
    if (!MP_TRIP_HOME_WAY_CATS.includes(r.category) || r.account !== 'Revolut' || !r.paid_at || MP_TRIP_TFL.test(r.description || '')) return null;
    const at = Date.parse(r.paid_at), H = 36e5, n = mpTripNum;
    for (const f of flights) {
      const home = homeOn(f.day);
      if (!home || f.from === f.to || r.currency !== mpTripCurrency(home)) continue;
      const before = (f.out - at) / H, after = (at - f.in) / H;
      const x = f.from === home && before >= 0 && before <= (MP_TRIP_SHUTTLE.test(r.description || '') ? 24 : MP_TRIP_TO_AIRPORT_H)
        ? byStart.find(o => o.country !== home && n(o.start_day) - n(f.day) >= 0 && n(o.start_day) - n(f.day) <= 1)
        : f.to === home && after >= 0 && after <= MP_TRIP_FROM_AIRPORT_H
          ? byStart.filter(o => o.country !== home && Math.abs(n(o.end_day) - n(f.day)) <= 1).at(-1) : null;
      if (x) return journey(x, home);
    }
    return null;
  };
  // paid at home once landed there (Berezka in Nicosia, the evening back from London, 14.4.2026): the last flight
  // out of or into home's country before it was the one in, on that day or the day before. In no trip, though the
  // day is the trip's last; the way from the airport is still the trip's (homeWayOf), and so is what is bought ahead
  const backHome = r => {
    const home = homeOn(r.day);
    if (!home || r.account !== 'Revolut' || !r.paid_at || r.currency !== mpTripCurrency(home) || MP_TRIP_AHEAD_CATS.includes(r.category)) return false;
    const at = Date.parse(r.paid_at);
    const last = flights.filter(f => (f.from === home) !== (f.to === home) && (f.to === home ? f.in : f.out) <= at)
      .sort((a, b) => a.out - b.out).at(-1);
    return !!last && last.to === home && mpTripNum(r.day) - mpTripNum(last.day) <= 1;
  };
  const tripOf = r => {
    // The operator identifies London even when the card was charged in EUR.
    // Outside the window leave the trip unset instead of assigning a foreign trip.
    if (MP_TRIP_TFL.test(r.description || '')) {
      return byStart.findLast(x => x.country === 'GB' && x.start_day <= r.day
        && mpTripNum(r.day) - mpTripNum(x.end_day) <= MP_TRIP_TFL_DAYS) || null;
    }
    // paid in a country (its place's, else the code in its description): that country's trip of
    // the day's, of the next day's, or -- tickets, hotels -- of the ones up to MP_TRIP_AHEAD_DAYS on
    // (the New York hotel paid on the day in London)
    const c = r.placeCountry || mpTripDescCountry(r.description);
    // paid at home (Yandex.Eda in Moscow the evening back from London): no trip's
    if (c && c === homeOn(r.day) && !byStart.some(x => x.country === c && x.start_day <= r.day && x.end_day >= r.day)) {
      // ... but the way to the airport (the ride's last stop) on the day a trip begins, or the evening before a
      // flight landing there the next day, is that trip's (Rustaveli - Tbilisi's airport, 17.12.2026)
      if (!r.toAirport) return null;
      const first = byStart.find(x => x.start_day >= r.day && mpTripNum(x.start_day) - mpTripNum(r.day) <= 1);
      return first ? journey(first, c) : null;
    }
    if (c) {
      const ahead = MP_TRIP_AHEAD_CATS.includes(r.category) ? MP_TRIP_AHEAD_DAYS : 1;
      const there = byStart.filter(x => x.country === c && x.end_day >= r.day && mpTripNum(x.start_day) - mpTripNum(r.day) <= ahead);
      if (there.length) return there.filter(x => x.start_day <= r.day).at(-1) || there[0];
    }
    if (backHome(r)) return null;
    const on = byStart.filter(x => x.start_day <= r.day && x.end_day >= r.day);
    let t = on.at(-1);
    // a day out of a longer trip (Luxembourg from Paris): what wasn't paid there is the longer one's
    const from = t && t.start_day === t.end_day && on.find(o => o.start_day < t.start_day && o.end_day > t.end_day);
    // ... but its tickets, the way there and back (the train Paris - Luxembourg), are both's, by half
    if (from && MP_TRIP_DAY_OUT_CATS.includes(r.category)) return [t, from];
    if (from) t = from;
    if (!t && MP_TRIP_AHEAD_CATS.includes(r.category)) {
      t = byStart.find(x => x.start_day > r.day && mpTripNum(x.start_day) - mpTripNum(r.day) <= MP_TRIP_AHEAD_DAYS);
    }
    return t;
  };
  // a leg's trip: set by hand on the leg, else the trip there that it lands in (on its day or the next:
  // a night flight), else the trip it takes off from; a leg with no country (a train) or out of
  // both: the trip that starts on its day or the next, else the one ended on it or the day before
  // (the way home through Yerevan), else the one it's in
  const legTrip = l => {
    // a hotel's stay: the trip in its country over its nights, else no trip's (Belgrade, living in Novi Sad)
    if (l.stay) {
      return byStart.find(x => x.id === l.trip_id)
        || byStart.filter(x => l.country && x.country === l.country && x.start_day < l.out && x.end_day >= l.day)[0] || null;
    }
    if (l.trip_id) return byStart.find(x => x.id === l.trip_id) || null;
    const next = mpTripIso(mpTripNum(l.day) + 1), prev = mpTripIso(mpTripNum(l.day) - 1);
    // a train's, a bus's (no countries): the trip it rides in, not the one starting the day after
    // (Turku - Helsinki on 6 Aug is Finland's, not the next day's Tallinn's)
    const within = byStart.filter(x => x.start_day <= l.day && x.end_day >= l.day).at(-1);
    if (!l.from && !l.to && within) return within;
    return byStart.filter(x => l.to && x.country === l.to && x.start_day <= next && x.end_day >= l.day).at(-1)
      || byStart.filter(x => l.from && x.country === l.from && x.start_day <= l.day && x.end_day >= l.day).at(-1)
      || byStart.find(x => x.start_day >= l.day && x.start_day <= next)
      || byStart.filter(x => x.end_day >= prev && x.end_day <= l.day).at(-1)
      || byStart.filter(x => x.start_day <= l.day && x.end_day >= l.day).at(-1) || null;
  };
  // the trip a flight leaves: the one in its country that day or ended the day before (London on the
  // 26th, the UK 18-25 Oct) -- none from the country lived in then, nor for a leg put in a trip by hand
  const homeAt = day => homes.find(h => h.from <= day && h.to >= day)?.c;
  const leftTrip = l => {
    if (l.stay || l.trip_id || !l.from || l.from === homeAt(l.day)) return null;
    const prev = mpTripIso(mpTripNum(l.day) - 1);
    return byStart.filter(x => x.country === l.from && x.start_day <= l.day && x.end_day >= prev).at(-1) || null;
  };
  // the trips of a payment's legs; null: not a ticket's. [] -- tickets for no trip (Nizhny - Moscow
  // when living there): no trip's, not the next one's by the tickets-ahead rule
  const ticketTrips = r => {
    const ls = legs.get(`${r.external_source}|${r.external_id}`);
    // two countries been to, the tickets between them are both's by half: the one it goes to and the one
    // it leaves (London - Istanbul - Skopje: the UK's and North Macedonia's), or the one put by hand
    // (shared_trip_id: the Eurostar out of France into the UK)
    // A change of planes with no trip there isn't a country been to: a leg landing where another of
    // the payment takes off that day or the next (London - Istanbul - Skopje) goes to no trip by the
    // later rules, nor the next leaves one. With a trip there it is (Manila between Bali and Macau,
    // out into the city): that trip's share too
    if (!ls) return null;
    const near = (a, b) => mpTripNum(b.day) - mpTripNum(a.day) >= 0 && mpTripNum(b.day) - mpTripNum(a.day) <= 1;
    const tripIn = (c, day) => byStart.some(x => x.country === c && x.start_day <= day && x.end_day >= day);
    const changeIn = l => !l.trip_id && l.to && !tripIn(l.to, l.day) && ls.some(o => o !== l && o.from === l.to && near(l, o));
    const changeOut = l => l.from && !tripIn(l.from, l.day) && ls.some(o => o !== l && o.to === l.from && near(o, l));
    return [...new Set(ls.flatMap(l => [changeIn(l) ? null : legTrip(l), changeOut(l) ? null : leftTrip(l),
      l.shared_trip_id && byStart.find(x => x.id === l.shared_trip_id)]).filter(Boolean))];
  };
  // the visas' zones: by the words, then by a worded visa near it, then a centre's by its trip
  const visas = rows.filter(r => r.category === 'Visas' && !moved(r)).sort((a, b) => (a.day < b.day ? -1 : 1));
  const zone = new Map();
  for (const r of visas) {
    const z = MP_TRIP_VISA_ZONES.find(([re]) => re.test(`${r.description || ''} ${r.note || ''}`));
    if (z) zone.set(r, z[1]);
  }
  for (const r of visas) {
    if (zone.has(r)) continue;
    const near = visas.filter(v => zone.has(v) && Math.abs(mpTripNum(v.day) - mpTripNum(r.day)) <= MP_TRIP_VISA_NEAR)
      .sort((a, b) => Math.abs(mpTripNum(a.day) - mpTripNum(r.day)) - Math.abs(mpTripNum(b.day) - mpTripNum(r.day)))[0];
    const z = near ? zone.get(near) : MP_TRIP_VISA_CENTRES.test(r.description || '') ? mpTripZone(tripOf(r)?.country) : null;
    if (z) zone.set(r, z);
  }
  // a zone's visas in applications (a gap over MP_TRIP_AHEAD_DAYS starts the next), each for the
  // trips there from it to the next, by their days there; a day of a trip inside another one
  // (Luxembourg in France) is the inner one's, not the outer's too
  const apps = [];
  for (const r of visas.filter(v => zone.has(v))) {
    const last = apps.filter(a => a.zone === zone.get(r)).at(-1);
    if (last && mpTripNum(r.day) - mpTripNum(last.rows.at(-1).day) <= MP_TRIP_AHEAD_DAYS) last.rows.push(r);
    else apps.push({ zone: zone.get(r), rows: [r] });
  }
  out.visasLeft = visas.filter(r => MP_TRIP_VISA_UNUSED.test(r.note || ''));
  const thereOf = a => {
    const from = a.rows[0].day;
    const next = apps.find(b => b.zone === a.zone && b.rows[0].day > from);
    return byStart.filter(t => mpTripZone(t.country) === a.zone && t.start_day >= from && (!next || t.start_day < next.rows[0].day));
  };
  // a US visa lets one into the UK on the way: a UK trip with no UK visa of its own, ending the day a
  // trip to the US begins or the day before (London 24-25 Dec 2018, then New York), shares it
  const ukHeld = new Set(apps.filter(a => a.zone === 'GB').flatMap(thereOf));
  for (const a of apps) {
    let there = thereOf(a);
    if (a.zone === 'US') {
      const onTheWay = byStart.filter(t => t.country === 'GB' && !ukHeld.has(t)
        && there.some(u => mpTripNum(u.start_day) - mpTripNum(t.end_day) >= 0 && mpTripNum(u.start_day) - mpTripNum(t.end_day) <= 1));
      there = [...there, ...onTheWay];
    }
    const days = new Map();
    const len = t => mpTripNum(t.end_day) - mpTripNum(t.start_day);
    for (const t of there) {
      for (let d = mpTripNum(t.start_day); d <= mpTripNum(t.end_day); d++) {
        const day = mpTripIso(d);
        const inner = there.filter(o => o.start_day <= day && o.end_day >= day).sort((x, y) => len(x) - len(y) || (x.start_day > y.start_day ? -1 : 1))[0];
        if (inner === t) days.set(t.id, (days.get(t.id) || 0) + 1);
      }
    }
    const all = [...days.values()].reduce((n, d) => n + d, 0);
    if (!all) { out.visasLeft.push(...a.rows); continue; }
    for (const [id, n] of days) for (const r of a.rows) {
      out.get(id).push({ ...r, amount: Number(r.amount) * n / all, usd: (Number(r.usd) || 0) * n / all, part: n === all ? null : `${n} of ${all} days` });
    }
  }
  for (const r of rows) {
    if (moved(r)) {
      const id = moves.get(`${r.external_source}|${r.external_id}`);
      if (out.has(id)) out.get(id).push({ ...r, moved: true });
      continue;
    }
    if (homeExpense(r) || mpTripBankFee(r) || zone.has(r) || out.visasLeft.includes(r)) continue;
    // what a home expense lost on its exchange (a row of Fees, the payment's own id) is home's too
    if (/^Lost on the exchange/.test(r.description || '') && homePaid.has(`${r.external_source}|${r.external_id}`)) continue;
    const tt = ticketTrips(r);
    if (tt) {
      // a hotel's: its city's in the split by cities, whatever the day it was paid
      const ls = legs.get(`${r.external_source}|${r.external_id}`), stay = ls.length === 1 && ls[0].stay ? { stayCity: ls[0].city, stayDay: ls[0].day } : {};
      for (const x of tt) {
        out.get(x.id).push(tt.length > 1 ? { ...r, amount: Number(r.amount) / tt.length, usd: (Number(r.usd) || 0) / tt.length, share: tt.length,
          shareOf: `the booking with ${tt.filter(o => o !== x).map(o => o.title || o.country).join(', ')}` } : { ...r, ...stay, ticket: true });
      }
      continue;
    }
    const t = MP_TRIP_TFL.test(r.description || '') ? tripOf(r) : layoverOf(r) || homeTripOf(r) || homeWayOf(r) || tripOf(r);
    // lari exchanged at TBC, living in Georgia, into money that isn't the trip's (dollars taken out in cash
    // before the flight to London): home's; into the trip's own, for a payment there, the trip's
    const into = r.account === 'TBC Bank' && homeOn(r.day) === 'GE' && (r.description || '').match(/^Lost on the exchange.* -> [\d.]+ ([A-Z]{3})$/)?.[1];
    if (into && t && !Array.isArray(t) && into !== mpTripMoney(t)) continue;
    if (Array.isArray(t)) {
      const k = t.length;
      for (const x of t) out.get(x.id).push(k === 1 ? r : { ...r, amount: Number(r.amount) / k, usd: (Number(r.usd) || 0) / k, share: k, shareOf: t.way || MP_TRIP_THERE_AND_BACK });
    } else if (t) out.get(t.id).push(r);
  }
  // a day between two trips (left Paris, came to London): an expense paid in the next door trip's
  // currency, not this one's, is that trip's (the Bolt in euros on the day of the train to London) --
  // when its account paid in this trip's currency on it (a card charging in its own currency doesn't tell)
  const local = new Map(shown.map(t => [t.id, mpTripMoney(t)]));
  for (const t of shown) {
    const rs = out.get(t.id), ccy = local.get(t.id);
    if (!ccy) continue;
    const near = shown.filter(o => o !== t && local.get(o.id) && local.get(o.id) !== ccy
      && mpTripNum(o.start_day) <= mpTripNum(t.end_day) + 1 && mpTripNum(o.end_day) >= mpTripNum(t.start_day) - 1);
    if (!near.length) continue;
    const ownCcy = new Set(rs.filter(r => r.currency === ccy).map(r => r.account));
    out.set(t.id, rs.filter(r => {
      if (r.share || r.moved || r.ticket || MP_TRIP_TFL.test(r.description || '') || r.currency === ccy || !ownCcy.has(r.account) || (r.day !== t.start_day && r.day !== t.end_day)) return true;
      const o = near.find(x => local.get(x.id) === r.currency && mpTripNum(x.start_day) <= mpTripNum(r.day) + 1 && mpTripNum(x.end_day) >= mpTripNum(r.day) - 1);
      if (!o) return true;
      out.get(o.id).push(r);
      return false;
    }));
  }
  return out;
}

// A trip's figures: dollars in all and a day, the days, by category; local: the currency most
// of its expenses were paid in, with their sum, when it's not dollars
// within: the trips made out of this one (Belarus for 3 days in the middle of Russia): their days,
// and so their expenses (mpTripsSpend), aren't this one's
// (Travel: the flights as the trip's list names them, MP_TRIP_WAY; Phone & internet: the eSIM for the trip)
const MP_TRIP_WHOLE_CATS = ['Visas', 'Flights', 'Travel', 'Hotels', 'Phone & internet'];
function mpTripFigures(t, rows, within = [], today = mpTripToday()) {
  const off = new Set();
  // a trip still going: its days so far (its end is the ticket home, days ahead)
  // (one not begun yet: all its days, as one over)
  const last = mpTripNum(today) < mpTripNum(t.start_day) ? mpTripNum(t.end_day) : Math.min(mpTripNum(t.end_day), mpTripNum(today));
  for (const w of within) for (let n = mpTripNum(w.start_day); n <= Math.min(mpTripNum(w.end_day), last); n++) off.add(n);
  const days = mpTripMonthOnly(t) ? null : Math.max(1, last - mpTripNum(t.start_day) + 1 - off.size);
  // ... and all its days, to show beside them ("2 of 14 d")
  let offAll = 0;
  for (const w of within) offAll += Math.max(0, Math.min(mpTripNum(w.end_day), mpTripNum(t.end_day)) - Math.max(mpTripNum(w.start_day), mpTripNum(t.start_day)) + 1);
  const of = days && mpTripNum(t.end_day) > last ? Math.max(1, mpTripNum(t.end_day) - mpTripNum(t.start_day) + 1 - offAll) : null;
  const usd = rows.reduce((s, r) => s + (Number(r.usd) || 0), 0);
  const cats = new Map();
  for (const r of rows) {
    const c = cats.get(r.category) || { category: r.category, usd: 0, n: 0 };
    c.usd += Number(r.usd) || 0;
    c.n++;
    cats.set(r.category, c);
  }
  // the whole sum in the country's money (else the one paid most in), at the rate it was paid in
  // there; none with nothing paid in it
  const ccyCount = {};
  for (const r of rows) ccyCount[r.currency] = (ccyCount[r.currency] || 0) + 1;
  const ccy = (t.country && mpTripMoney(t)) || Object.keys(ccyCount).sort((a, b) => ccyCount[b] - ccyCount[a])[0];
  const paid = rows.filter(r => r.currency === ccy && Number(r.usd) > 0);
  const paidUsd = paid.reduce((s, r) => s + Number(r.usd), 0);
  const local = ccy === 'USD' ? { ccy, amount: usd }
    : paidUsd ? { ccy, amount: usd * paid.reduce((s, r) => s + Number(r.amount), 0) / paidUsd } : null;
  // a trip still going: what's bought for all of it (paid ahead, the visa, the flights, the hotel)
  // is spread over all its days, the rest over its days so far
  const whole = r => r.day < t.start_day || (r.external_source !== 'mobile_balance' && MP_TRIP_WHOLE_CATS.includes(r.category));
  const wholeUsd = rows.filter(whole).reduce((s, r) => s + (Number(r.usd) || 0), 0);
  const perDay = !days ? null : of ? wholeUsd / of + (usd - wholeUsd) / days : usd / days;
  // each category's a day by the same rule: they add up to the trip's
  if (days) {
    for (const c of cats.values()) c.perDay = 0;
    for (const r of rows) cats.get(r.category).perDay += (Number(r.usd) || 0) / (of && whole(r) ? of : days);
  }
  // ... and what's spent so far: of those, the part of the days gone by (2 of 14 days of the visa)
  let soFar = null;
  if (of) {
    const part = new Map();
    for (const r of rows) {
      const c = part.get(r.category) || { category: r.category, usd: 0, n: 0, perDay: cats.get(r.category).perDay };
      c.usd += (Number(r.usd) || 0) * (whole(r) ? days / of : 1);
      c.n++;
      part.set(r.category, c);
    }
    const byCat = [...part.values()].sort((a, b) => b.usd - a.usd);
    soFar = { usd: byCat.reduce((n, c) => n + c.usd, 0), byCat };
  }
  return { days, of, soFar, usd, perDay, byCat: [...cats.values()].sort((a, b) => b.usd - a.usd), local };
}

// A trip known only by its months (the years before the statements): note MP_TRIP_MONTH_ONLY,
// from the 1st of the first month to the last of the last
const MP_TRIP_MONTH_ONLY = 'Month only';
const mpTripMonthOnly = t => t.note === MP_TRIP_MONTH_ONLY;
// ... and one whose days are a guess (a childhood trip, the year not known): its note begins so, its
// dates shown with a "≈"
const MP_TRIP_DATES_GUESSED = 'Dates approximate';
const mpTripDatesGuessed = t => (t.note || '').startsWith(MP_TRIP_DATES_GUESSED);

// The shown trips made out of t: begun later, ended no later (Belarus in the middle of Russia); a
// day out of it (Luxembourg from Paris) isn't one: that day is still t's
const mpTripsWithin = (t, trips) => mpTripMonthOnly(t) ? [] : trips.filter(w => w !== t && !w.hidden && !mpTripMonthOnly(w)
  && w.start_day > t.start_day && w.end_day <= t.end_day && !(w.start_day === w.end_day && w.end_day < t.end_day));

// "5 – 16 Oct", "28 Dec – 11 Jan"; a trip known by its months: "Aug", "Sep – Oct"
function mpTripDates(t) {
  if (mpTripDatesGuessed(t)) return `≈ ${mpTripDatesExact({ ...t, note: null })}`;
  return mpTripDatesExact(t);
}
function mpTripDatesExact(t) {
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = d => MON[+d.slice(5, 7) - 1];
  if (mpTripMonthOnly(t)) {
    return t.start_day.slice(0, 7) === t.end_day.slice(0, 7) ? m(t.start_day) : `${m(t.start_day)} – ${m(t.end_day)}`;
  }
  const f = d => `${+d.slice(8)} ${m(d)}`;
  if (t.start_day === t.end_day) return f(t.start_day);
  const [a, b] = [f(t.start_day), f(t.end_day)];
  return t.start_day.slice(0, 7) === t.end_day.slice(0, 7) ? `${a.split(' ')[0]} – ${b}` : `${a} – ${b}`;
}
const mpTripUsd = n => `$${Math.round(n).toLocaleString('en-US')}`;

// How one got there and about (from the travel app): trips.transport (migration ...325)
const MP_TRIP_TRANSPORT = [['plane', '✈️', 'Plane'], ['train', '🚆', 'Train'], ['bus', '🚌', 'Bus'], ['ship', '⛴️', 'Ferry'], ['boat', '⛵', 'Boat'], ['walk', '🚶', 'On foot'], ['car', '🚗', 'Car']];
const mpTripTransport = t => MP_TRIP_TRANSPORT.filter(([k]) => (t.transport || []).includes(k))
  .map(([, icon, name]) => `<span title="${name}">${icon}</span>`).join('');
// The ways to a trip found from the spending (it has none of its own: trips.transport is put in
// with the trips by hand): the planes landing in or leaving its country from the day before it
// to the day after, or the legs put in that trip.
function mpTripFoundWays(t, legs, countryOf) {
  const from = mpTripIso(mpTripNum(t.start_day) - 1), to = mpTripIso(mpTripNum(t.end_day) + 1);
  const ways = new Set();
  for (const l of legs) {
    if (l.trip_id === t.id) ways.add(l.mode);
    else if (l.mode === 'plane' && l.day >= from && l.day <= to && t.country
      && (countryOf.get(l.to_iata) === t.country || countryOf.get(l.from_iata) === t.country)) ways.add('plane');
  }
  return MP_TRIP_TRANSPORT.map(([k]) => k).filter(k => ways.has(k));
}
// A found trip's days by its tickets (the user, 18.12.2026): a plane landing in its country the day it
// begins or the two before begins it; the first plane leaving that country on its last day or within
// MP_TRIP_AHEAD_DAYS after ends it -- the spending found so far ends on the day it's looked at.
const mpTripToday = () => mpTripIso(Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5));
function mpTripsByTickets(found, legs, countryOf, periods = []) {
  const planes = legs.filter(l => l.mode === 'plane').map(l => ({ day: l.day, from: countryOf.get(l.from_iata), to: countryOf.get(l.to_iata) }));
  const byTickets = found.map((f, i) => {
    if (!f.country) return f;
    const n = mpTripNum, next = found[i + 1];
    const inn = planes.filter(p => p.to === f.country && p.from !== f.country && n(p.day) >= n(f.start_day) - 2 && n(p.day) <= n(f.start_day)).at(0);
    const out = planes.find(p => p.from === f.country && p.to !== f.country && n(p.day) >= n(f.end_day) && n(p.day) <= n(f.end_day) + MP_TRIP_AHEAD_DAYS
      && (!next || p.day <= next.start_day));
    return { ...f, start_day: inn ? inn.day : f.start_day, end_day: out ? out.day : f.end_day };
  });
  // ... and a trip by a ticket alone, nothing paid there yet (Moscow from 31 Dec 2026, by the flight
  // London - Istanbul - Moscow): a plane landing in a country not lived in then, not a change of
  // planes (another flight out of there that day or the next), in no trip found there: a trip from
  // that day to the flight out of it, else that day alone -- the spending there extends it later
  const homes = (periods || []).filter(p => mpTripNum(p.end_day || '9999-12-31') - mpTripNum(p.start_day) + 1 >= MP_TRIP_LIVED_DAYS)
    .map(p => ({ from: p.start_day, to: p.end_day || '9999-12-31', c: mpTripPlaceCountry(p.place) })).filter(p => p.c);
  const homeOn = day => homes.find(h => h.from <= day && h.to >= day)?.c || null;
  for (const p of planes) {
    const c = p.to, n = mpTripNum;
    if (!c || c === p.from || c === homeOn(p.day)) continue;
    if (planes.some(q => q !== p && q.from === c && n(q.day) - n(p.day) >= 0 && n(q.day) - n(p.day) <= 1)) continue;
    if (byTickets.some(f => f.country === c && n(f.start_day) <= n(p.day) + 1 && n(f.end_day) >= n(p.day))) continue;
    const out = planes.find(q => q.from === c && q.to !== c && q.day > p.day);
    byTickets.push({ country: c, start_day: p.day, end_day: out && n(out.day) - n(p.day) <= MP_TRIP_AHEAD_DAYS ? out.day : p.day });
  }
  return byTickets.sort((a, b) => (a.start_day < b.start_day ? -1 : a.start_day > b.start_day ? 1 : 0));
}
const MP_TRIP_SIGNALS_BEFORE = 180;
// Fully repaid stops still belong on the itinerary. Partial repayments
// already have a personal expense at the same place.
function mpTripRepaidVisits(rows, receipts, placed) {
  const categories = new Map(placed.map(p => [`${p.external_source}|${p.external_id}`, p.expense_category]));
  const visits = [];
  for (const r of rows) {
    const key = `${r.external_source}|${r.external_id}`, receipt = receipts.get(key);
    if (!categories.has(key) || receipt?.billTotal == null || !receipt.lines.length
        || !receipt.lines.every(l => l.my_qty != null && Number(l.my_qty) === 0 && Number(l.line_total) === 0)) continue;
    visits.push({ ...r, amount: 0, usd: 0, category: categories.get(key) || 'Other', repaid: true });
  }
  return visits;
}

const MP_TRIP_EXPENSE_COLS = 'id, day, paid_at, description, category, amount, currency, usd, account, note, external_source, external_id';
let mpTripsOpen = null;     // the trip opened onto its expenses
let mpTripsOpenYear = null; // ... under which year, for one over New Year (null: the last; opened from the globe)
const mpTripsOpenTickets = new Set();  // the bookings opened onto their hotels ('source|id' of the payment)
// a trip opened shows its expenses as a pie: a slice picked shows its expenses; none, all of them
// -- or none, the list hidden (kept between visits)
// on a trip a travel category is the home one (all of it is travel there): one, without "Travel"
const MP_TRIP_AS_HOME = { 'Travel restaurants': 'Restaurants & cafés', 'Travel groceries': 'Groceries', 'Travel food delivery': 'Food delivery',
  'Travel taxi': 'Taxi', 'Travel public transport': 'Public transport', 'Travel entertainment': 'Entertainment' };
// ... and one with no home pair named without it (Travel souvenirs: Souvenirs; Other travel: Other)
// the tickets into a country and out: the flights and every ticket put to a leg (the Eurostar, a bus)
// (not "Tickets": a theatre's are tickets too -- the user, 21.12.2026)
const MP_TRIP_WAY = 'Travel';
// ... whether an expense of trip t is such: also with no leg put in -- the way there and back of a day out
// (the train Paris - Luxembourg, in both trips), and a coach or a ferry on the day the trip begins or
// ends (Skopje - Tirana, Macau - Hong Kong); the rides within the country stay Public transport
const MP_TRIP_COACH = /flixbus|avtobuska stanica|\b(bus|ferry) .+ -> /i;
// (what wasn't given back for a ticket handed back, Mistakes: no ticket)
const mpTripIsWay = (r, t, hasTicket) => r.category !== 'Mistakes' && (r.category === 'Flights' || r.category === 'Intercity trains' || !!hasTicket || r.shareOf === MP_TRIP_THERE_AND_BACK
  || (r.category === 'Travel public transport' && MP_TRIP_COACH.test(r.description || '') && (r.day === t.start_day || r.day === t.end_day)));
// the pie's colours are the Expenses chart's (the user, 21.12.2026): a hotel is the trip's housing, the
// souvenirs its shopping; the tickets and the visas stay Travel's purple. The icons are the category's own
const MP_TRIP_COLOR_OF = { [MP_TRIP_WAY]: 'Flights', Hotels: 'Rent & housing', 'Travel souvenirs': 'Gifts' };
const mpTripHomeCat = c => MP_TRIP_COLOR_OF[c] || MP_TRIP_AS_HOME[c] || c;
// not one's own money: listed in its trip, dimmed, in none of its sums
const MP_TRIP_EMPLOYER = 'Paid by employer';
const mpTripMeta = c => ({ icon: c === MP_TRIP_WAY ? '✈️' : c === MP_TRIP_EMPLOYER ? '💼' : mpExpMeta(c).icon, color: mpExpMeta(mpTripHomeCat(c)).color });
// ... and in the Expenses chart's order, not by size: housing, food, transport, travel, fun, ... (one the page
// doesn't know: before the transfers to people, the cash and the unsorted)
const mpTripCatsInOrder = cats => {
  const at = c => MP_EXP_CATS.findIndex(x => x[0] === c);
  const rank = c => { const i = at(mpTripHomeCat(c)); return i >= 0 ? i : at('Transfers to people') - 0.5; };
  return [...cats].sort((a, b) => rank(a.category) - rank(b.category) || b.usd - a.usd);
};
// "by group", as in Expenses: the pie's categories (in its order) summed into the Expenses groups --
// a hotel the trip's housing, by its colour; one of no group stays itself
const mpTripsGrouped = () => { try { return localStorage.getItem('mp_trips_grouped') === '1'; } catch { return false; } };
const mpTripGroupOf = c => MP_EXP_GROUPS[mpTripHomeCat(c)] ?? c;
const mpTripCatsGrouped = cats => {
  const by = new Map();
  for (const c of cats) {
    const category = mpTripGroupOf(c.category), g = by.get(category) || { category, usd: 0, n: 0 };
    by.set(category, { category, usd: g.usd + c.usd, n: g.n + c.n, ...(c.perDay == null ? {} : { perDay: (g.perDay || 0) + c.perDay }) });
  }
  return [...by.values()];
};
const mpTripCatName = c => (/^Travel /.test(c) ? c.slice(7, 8).toUpperCase() + c.slice(8) : c === 'Other travel' ? 'Other' : c);
const mpTripsInLocal = () => { try { return localStorage.getItem('mp_trips_in_local') === '1'; } catch { return false; } };
// the trips shown without their visas (ticked in each): Set of ids
// what can be left out of a trip's sums, ticked in it: its visas, its electronics (a laptop bought in
// the US): [category, the ids' key, the tick's words]
const MP_TRIP_LEAVE_OUT = [['Visas', 'mp_trips_no_visas_ids', 'Without visas'], ['Electronics', 'mp_trips_no_electronics_ids', 'Without electronics']];
// the trips still going shown as spent so far (ticked in each): Set of ids
const MP_TRIP_SO_FAR_KEY = 'mp_trips_so_far_ids';
// ... and those with what the employer paid counted in (ticked in each): Set of ids
const MP_TRIP_EMPLOYER_KEY = 'mp_trips_with_employer_ids';
const mpTripsLeftOut = key => { try { return new Set(JSON.parse(localStorage.getItem(key) || '[]')); } catch { return new Set(); } };
let mpTripsPieCat = null;  // the slice picked: a category's name
const mpTripsListHidden = () => { try { return localStorage.getItem('mp_trips_list_hidden') === '1'; } catch { return false; } };
let mpTripsLoading = null;  // the load running: a second call waits for it
let mpTripsData = null;     // {trips, spend, firstDay, hasTransport, periods}: what's drawn, for the dialogs

// Most date spans fit one page. For long ranges keep up to three pages in
// flight, appending in (day, id) order even if responses arrive out of order.
async function mpTripExpensePages(build, signal) {
  const rows = [];
  const size = 1000;
  for (;;) {
    const pages = await Promise.all(Array.from({ length: rows.length ? 3 : 1 }, (_, i) => {
      signal.throwIfAborted();
      const start = rows.length + i * size;
      return build().range(start, start + size - 1).abortSignal(signal);
    }));
    for (const { data, error } of pages) {
      if (error) throw new Error(error.message);
      rows.push(...data);
      if (data.length < size) return rows;
    }
  }
}

function mpTripExtras(rows) {
  return {
    visas: rows.filter(r => r.category === 'Visas' && r.counted && r.extrapolated === false),
    employer: rows.filter(r => r.category === MP_TRIP_EMPLOYER),
    guessed: rows.filter(r => r.category === 'Hotels' && r.counted && r.extrapolated),
    forOthers: rows.filter(r => r.category === 'Bought for others' && r.counted === false),
    unidentifiedRows: rows.filter(r => r.description?.startsWith('Unidentified cash spending')),
    noStatementRows: rows.filter(r => /no statements/i.test(r.description)),
  };
}

let mpTripController;
function mpCancelTripLoad() {
  mpTripController?.abort();
  mpTripsLoading = null;
  mpTripsData = null;
  document.getElementById('mp_trips_panel').replaceChildren();
}

function mpRenderTrips() {
  if (mpTripsLoading) return mpTripsLoading;
  const el = document.getElementById('mp_trips_panel');
  if (!mpTripsData) el.innerHTML = '<p class="note" role="status">Loading saved trips…</p>';
  else el.querySelector('[data-trip-error]')?.remove();
  const controller = mpTripController = new AbortController();
  const { signal } = controller;
  const timeout = setTimeout(() => controller.abort(new Error('Trips took too long to load.')), 35000);
  // A client waiting for an auth lock may not even have reached fetch yet.
  const interrupted = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  mpTripsLoading = Promise.race([mpLoadTrips(el, signal), interrupted]).catch(error => {
    if (controller !== mpTripController || !mpTripsLoading) return;
    controller.abort();
    const message = el.querySelector('[role=status]') || document.createElement('p');
    if (!message.parentNode) el.prepend(message);
    message.setAttribute('data-trip-error', '');
    message.className = 'note';
    message.setAttribute('role', 'status');
    message.textContent = (error.message || 'Could not load trips.') + ' ';
    const retry = document.createElement('button');
    retry.textContent = 'Retry';
    retry.onclick = () => { message.remove(); mpRenderTrips(); };
    message.append(retry);
  }).finally(() => {
    clearTimeout(timeout);
    if (controller === mpTripController) mpTripsLoading = null;
  });
  return mpTripsLoading;
}
async function mpLoadTrips(el, signal) {
  const all = build => mpFetchAll(() => {
    signal.throwIfAborted();
    return build().abortSignal(signal);
  });
  const status = text => {
    const node = el.querySelector('[role=status]');
    if (!mpTripsData && node && !signal.aborted) node.textContent = text;
  };
  // with the transport and spend_partial columns (migrations ...325, ...328); without the newest
  // while they're not in
  const extras = [['transport', 'spend_partial'], ['transport'], []];
  let has = 0;
  const cols = () => ['id, title, country, start_day, end_day, note, found, edited, hidden', ...extras[has]].join(', ');
  const keptQuery = () => sb.from('trips').select(cols()).order('start_day').order('id');
  const keptAll = () => all(keptQuery).catch(e => {
    if (signal.aborted || has === extras.length - 1) throw e;
    has++;
    return keptAll();
  });
  const saved = keptAll().then(kept => {
    if (signal.aborted) return kept;
    const visible = kept.filter(t => !t.hidden).reverse();
    if (!mpTripsData && visible.length) {
      el.innerHTML = `<p class="note" role="status">Loading expenses and routes…</p>
        <table class="data-table"><thead><tr><th>Saved trips (${visible.length})</th><th>Dates</th></tr></thead>
        <tbody>${visible.map(t => `<tr><td>${mpTripFlags(t)} ${mpEscapeHtml(t.title || '')}</td>
          <td>${mpEscapeHtml(mpTripDates(t))} · ${mpEscapeHtml(t.start_day.slice(0, 4))}</td></tr>`).join('')}</tbody></table>`;
    }
    return kept;
  });
  const fromCols = c => sb.from('expenses').select(c).eq('counted', true).eq('extrapolated', false);
  const activity = saved.then(kept => {
    // the spending is searched for trips only after the last one put in by hand (mpTripsMerge): its
    // signals from MP_TRIP_SIGNALS_BEFORE days before that, for the home around then
    const listed = kept.filter(t => !t.found).reduce((m, t) => (t.end_day > m ? t.end_day : m), '');
    const since = q => (listed ? q.gte('day', mpTripIso(mpTripNum(listed) - MP_TRIP_SIGNALS_BEFORE)) : q);
    // with the codes column (migration ...324); without it while that's not in
    return all(() => since(sb.from('trip_signals').select('day, travel, currency, country, codes')).order('day'))
      .catch(e => { if (signal.aborted) throw e; return all(() => since(sb.from('trip_signals').select('day, travel, currency, country')).order('day')); });
  });
  // One pass over the expenses view for exceptions outside the trip date ranges.
  const extraFilter = [
    'and(counted.eq.true,extrapolated.eq.false,category.eq.Visas)',
    'and(counted.eq.true,extrapolated.eq.true,category.eq.Hotels)',
    'category.eq."' + MP_TRIP_EMPLOYER + '"', 'and(category.eq."Bought for others",counted.eq.false)',
    'description.like."Unidentified cash spending*"', 'description.ilike."*no statements*"',
  ].join(',');
  const [periods, kept, first, placed, extra, movesRows, legPays, airports, cities, refunds, receipts, stayPays, rideLegs, paymentTimes, signals, legs, cashInRows, groundRows, manualTimes, rideChains] = await Promise.all([
    all(() => sb.from('life_periods').select('start_day, end_day, place').order('start_day')),
    saved,
    // the first expense in the base: a trip before it has no expenses to count
    sb.from('expenses').select('day').eq('counted', true).order('day').limit(1).abortSignal(signal),
    // the expenses' places: on the map from the list; one paid in Luxembourg on a day out of France is Luxembourg's
    all(() => sb.from('bank_transactions').select('external_source, external_id, expense_category, place:places!place_id(name, lat, lng, url, city, street, house, country), to:places!delivery_place_id(name)')
      .not('place_id', 'is', null).order('id')).catch(() => []),
    all(() => sb.from('expenses').select(MP_TRIP_EXPENSE_COLS + ', counted, extrapolated').or(extraFilter).order('day').order('id')),
    // the expenses put in a trip by hand (migration ...327); none while that's not in
    all(() => sb.from('trip_expense_moves').select('external_source, external_id, trip_id').order('created_at')).catch(() => []),
    // the tickets' legs (migration ...332) and the airports' countries; none while that's not in
    // (shared_trip_id: migration ...334; without it while that's not in)
    // the whole leg: a ticket opens onto it
    all(() => sb.from('travel_leg_payments').select('tx_source, tx_external_id, kind, leg:travel_legs(*)')
      .eq('kind', 'payment').order('id'))
      .catch(() => []),
    all(() => sb.from('airports').select('iata, city, country, lat, lon').order('iata')),
    // a trip's cities (migration ...335); none while that's not in
    all(() => sb.from('trip_cities').select('*').order('start_day').order('id')).catch(() => []),
    all(() => sb.from('bank_transactions').select('external_source, external_id, refund_of').not('refund_of', 'is', null).order('id')).catch(() => []),
    all(() => sb.from('receipts_active').select('id, tx_source, tx_external_id, source, chain, store_printed, currency, note, receipt_key, purchased_on, purchased_at, city, bill_total, country')
      .not('tx_external_id', 'is', null).order('id')).catch(() => []),
    // the hotels' stays (migration ...349); none while that's not in
    all(() => sb.from('hotel_stay_payments').select('tx_source, tx_external_id, kind, stay:hotel_stays(*)').eq('kind', 'payment').order('id')).catch(() => []),
    // the metro and bus rides (migration ...348), as in Expenses' Place column
    all(() => sb.from('ride_legs').select('tx_source, tx_external_id, seq, mode, line, stops, path, departs_at, departs_approx, arrives_at, arrives_approx').order('id')).catch(() => []),
    all(() => sb.from('revolut_payment_times').select('external_id,started_utc').order('external_id')).catch(() => []),
    activity,
    // A failed ticket lookup must not drive automatic changes to saved trips.
    all(() => sb.from('travel_legs').select('id, day, mode, from_iata, to_iata, from_place, to_place, trip_id, passenger, departs_at, arrives_at').is('refunded_at', null).order('day').order('id')),
    all(() => sb.from('bank_transactions').select('tx_date, currency').eq('account', 'cash').gt('amount', 0).order('tx_date').order('id')).catch(() => []),
    all(() => sb.from('ground_routes').select('key, path, km, source')).catch(() => null),
    all(() => sb.from('bank_transactions').select('external_source,external_id,authorized_at,authorized_approx')
      .not('authorized_at', 'is', null).order('id')).catch(() => []),
    all(() => sb.from('expense_chains').select('external_source,external_id,chain').like('chain', 'ride-tip:%')
      .order('external_source').order('external_id')).catch(() => []),
  ]);
  signal.throwIfAborted();
  if (first.error) throw new Error(first.error.message);
  const { visas, employer, guessed, forOthers, unidentifiedRows, noStatementRows } = mpTripExtras(extra);
  status('Matching trips and tickets…');
  const countryOf = new Map(airports.map(a => [a.iata, a.country]));
  const { insert, update, remove } = mpTripsMerge(mpTripsByTickets(mpTripsFind(signals, periods), legs, countryOf, periods), kept);
  for (const { id, ...days } of update) {
    const { error } = await sb.from('trips').update(days).eq('id', id).abortSignal(signal);
    if (error) throw new Error(error.message);
  }
  if (remove.length) {
    const { error } = await sb.from('trips').delete().in('id', remove).abortSignal(signal);
    if (error) throw new Error(error.message);
  }
  if (insert.length) {
    const { error } = await sb.from('trips').insert(insert).abortSignal(signal);
    if (error) throw new Error(error.message);
  }
  const trips = insert.length || update.length || remove.length ? await keptAll() : kept;
  signal.throwIfAborted();
  status('Loading trip expenses…');
  const shown = trips.filter(t => !t.hidden);
  // the expenses of the trips' days and of the days tickets were bought ahead: the spans joined
  // where they overlap, 20 spans a query, the queries at once
  const spans = [];
  for (const t of [...shown].sort((a, b) => (a.start_day < b.start_day ? -1 : 1))) {
    const from = mpTripIso(mpTripNum(t.start_day) - MP_TRIP_AHEAD_DAYS), last = spans.at(-1);
    // Include delayed fares even when there is no subsequent trip.
    const to = mpTripIso(mpTripNum(t.end_day) + (t.country === 'GB' ? MP_TRIP_TFL_DAYS : 1));
    if (last && from <= last.to) { if (to > last.to) last.to = to; } else spans.push({ from, to });
  }
  const ranges = spans.map(x => `and(day.gte.${x.from},day.lte.${x.to})`);
  const parts = await Promise.all(Array.from({ length: Math.ceil(ranges.length / 20) }, (_, i) =>
    mpTripExpensePages(() => fromCols(MP_TRIP_EXPENSE_COLS).or(ranges.slice(i * 20, i * 20 + 20).join(',')).order('day').order('id'), signal)));
  const byId = new Map();
  for (const r of [...parts.flat(), ...visas, ...mpTripBooked(guessed, stayPays)]) byId.set(r.id, r);
  const placeOf = new Map(placed.filter(b => b.place?.country).map(b => [`${b.external_source}|${b.external_id}`, b.place.country]));
  // an expense put by hand in a trip far from its day: fetched on its own
  const have = new Set([...byId.values()].map(r => `${r.external_source}|${r.external_id}`));
  // ... and a ticket bought more than MP_TRIP_AHEAD_DAYS before its trip
  const away = [...movesRows, ...stayPays.filter(p => p.stay).map(p => ({ external_source: p.tx_source, external_id: p.tx_external_id })), ...legPays.filter(p => p.leg && (p.leg.trip_id || p.leg.from_iata)).map(p => ({ external_source: p.tx_source, external_id: p.tx_external_id }))]
    .filter(m => !have.has(`${m.external_source}|${m.external_id}`)).map(m => m.external_id);
  for (let i = 0; i < away.length; i += 50) {
    for (const r of await all(() => fromCols(MP_TRIP_EXPENSE_COLS).in('external_id', away.slice(i, i + 50)).order('id'))) byId.set(r.id, r);
  }
  const byKey = new Set([...byId.values(), ...forOthers].map(r => `${r.external_source}|${r.external_id}`));
  const legsOf = new Map(), ticketsOf = new Map();
  const cityOf = new Map(airports.map(a => [a.iata, a.city]));
  for (const p of legPays.filter(p => p.leg)) {
    const k = `${p.tx_source}|${p.tx_external_id}`;
    if (!legsOf.has(k)) legsOf.set(k, []);
    legsOf.get(k).push({ day: p.leg.day, trip_id: p.leg.trip_id, shared_trip_id: p.leg.shared_trip_id || null, from: countryOf.get(p.leg.from_iata) || null, to: countryOf.get(p.leg.to_iata) || null });
    if (!ticketsOf.has(k)) ticketsOf.set(k, []);
    ticketsOf.get(k).push({ ...p.leg, from_city: cityOf.get(p.leg.from_iata) || null, to_city: cityOf.get(p.leg.to_iata) || null });
  }
  for (const ls of ticketsOf.values()) ls.sort((a, b) => ((a.departs_at || a.day) < (b.departs_at || b.day) ? -1 : 1));
  const staysOf = new Map();
  for (const p of stayPays.filter(p => p.stay)) {
    const k = `${p.tx_source}|${p.tx_external_id}`;
    for (const [m, v] of [[legsOf, mpTripStayLeg(p.stay)], [staysOf, p.stay]]) m.set(k, [...(m.get(k) || []), v]);
  }
  // the money back for a ticket: the ticket's too (the Moscow - Nizhny train's, 15.12.2026)
  for (const b of refunds) {
    const ls = ticketsOf.get(b.refund_of);
    if (ls) ticketsOf.set(`${b.external_source}|${b.external_id}`, ls);
  }
  // the receipts of the trips' expenses, their lines with them: a row opens onto its receipt
  status('Loading receipt details…');
  const receiptOf = new Map(receipts.filter(r => byKey.has(`${r.tx_source}|${r.tx_external_id}`)).map(r => [`${r.tx_source}|${r.tx_external_id}`,
    { id: r.id, source: r.source, chain: r.chain, store: r.store_printed, currency: r.currency, country: r.country, note: r.note, key: r.receipt_key, day: r.purchased_on, purchasedAt: r.purchased_at, city: r.city, billTotal: r.bill_total ?? null, lines: [] }]));
  const receiptById = new Map([...receiptOf.values()].map(r => [r.id, r])), receiptIds = [...receiptById.keys()];
  await Promise.all(Array.from({ length: Math.ceil(receiptIds.length / 100) }, (_, i) =>
    all(() => sb.from('receipt_lines').select(MP_RECEIPT_LINE_COLS).in('receipt_id', receiptIds.slice(i * 100, i * 100 + 100)).order('receipt_id').order('line_no'))
      .then(ls => { for (const l of ls) receiptById.get(l.receipt_id).lines.push(l); }).catch(() => {})));
  signal.throwIfAborted();
  const visits = mpTripRepaidVisits(forOthers, receiptOf, placed);
  const spotOf = new Map(placed.filter(b => b.place?.lat != null && b.place.lng != null).map(b => [`${b.external_source}|${b.external_id}`, b.place]));
  const toAirport = new Set(placed.filter(p => mpTripIsAirport(p.to?.name)).map(p => `${p.external_source}|${p.external_id}`));
  const revTime = new Map(paymentTimes.map(p => [p.external_id, Date.parse(p.started_utc)]));
  for (const r of [...byId.values(), ...employer, ...visits]) {
    r.spot = spotOf.get(`${r.external_source}|${r.external_id}`);
    if (r.account === 'Revolut') r.purchaseUtc = revTime.get(r.external_id);
    r.placeCountry = placeOf.get(`${r.external_source}|${r.external_id}`) || null;
    r.toAirport = toAirport.has(`${r.external_source}|${r.external_id}`);
  }
  const { flights, tickets } = mpTripLegRoutes(legs, airports);
  // what wasn't recorded (mpTripUnrecorded): the cash taken out, the cash gone unidentified, the
  // payments of a card with no statements
  const unrec = { cashIn: cashInRows.map(r => ({ day: String(r.tx_date).slice(0, 10), currency: r.currency })), unidentified: unidentifiedRows, noStatements: noStatementRows };
  for (const t of trips) t.unrecorded = mpTripUnrecorded(t, unrec);
  // a trip found from the spending has no ways of its own: the flights there and back show them
  for (const t of trips) if (t.found && !(t.transport || []).length) t.transport = mpTripFoundWays(t, legs, countryOf);
  // a trip with no cities put in: its cities by its tickets
  const withCities = new Set(cities.map(c => c.trip_id));
  for (const t of trips) if (!withCities.has(t.id) && !t.hidden) cities.push(...mpTripTicketCities(t, flights, tickets));
  const groundRoutes = { rows: new Map((groundRows || []).map(w => [w.key, w])), off: !groundRows };
  const moves = new Map(movesRows.map(m => [`${m.external_source}|${m.external_id}`, m.trip_id]));
  const flightTimes = mpTripFlightTimes(legs, countryOf, airports);
  const spendOf = rows => mpTripsSpend(trips, rows, periods, moves, legsOf, flightTimes);
  const timedFlights = flightTimes.map(f => ({ out: f.out, end: f.in, country: f.to,
    from: MP_AIRPORT_TZ[f.origin], to: MP_AIRPORT_TZ[f.destination] })).sort((a,b) => a.out - b.out);
  const timeRefs = { periods, tripInputs: { trips, cities }, timedFlights, receiptOf, revolutTime: revTime,
    timeOf: new Map(manualTimes.map(t => [t.external_source + '|' + t.external_id, t])) };
  const chainOf = new Map(rideChains.map(c => [c.external_source + '|' + c.external_id, c.chain]));
  mpTripsData = { trips, chainOf, timeRefs, spend: spendOf([...byId.values()]), employer: spendOf(employer), visits: spendOf(visits), firstDay: first.data?.[0]?.day || '', ticketsOf, staysOf, spotOf, receiptOf, rideOf: mpRidesByRow(rideLegs), cities,
    hasTransport: extras[has].includes('transport'), hasPartial: extras[has].includes('spend_partial'), periods, flights, tickets, groundRoutes };
  mpDrawTrips();
}

// A ticket's leg as its ticket shows it. The times are kept in UTC: shown in the place's own time
// (a Russian Railways ticket's in Moscow's; Paris, London, Helsinki by their names), else not shown
const MP_TRIP_PLACE_TZ = [[/Париж|Paris|Рошель|Rochelle/i, 'Europe/Paris'], [/Лондон|London/i, 'Europe/London'],
  [/Хельсинки|Helsinki|Турку|Turku/i, 'Europe/Helsinki'], [/^Стокгольм/, 'Europe/Stockholm'], [/^Таллин/, 'Europe/Tallinn'], [/^Берлин/, 'Europe/Berlin'], [/Иваново|^Москва|^Нижний Новгород|^Йошкар-Ола/i, 'Europe/Moscow'], [/^Минск/, 'Europe/Minsk'],
  [/^Барселона|^Мадрид/, 'Europe/Madrid'], [/^Прага/, 'Europe/Prague'], [/^Варшава|^Гданьск/, 'Europe/Warsaw'], [/^Львов|^Киев/, 'Europe/Kiev'], [/^Рига/, 'Europe/Riga'],
  [/^Вильнюс/, 'Europe/Vilnius'], [/^Калининград/, 'Europe/Kaliningrad'], [/^Тбилиси|^Батуми|^Кутаиси/, 'Asia/Tbilisi'], [/^Ереван/, 'Asia/Yerevan'], [/^Сараево/, 'Europe/Sarajevo'], [/^Белград/, 'Europe/Belgrade']];
// ...an airport's by its code; one not here -- its time not shown
const MP_AIRPORT_TZ = Object.fromEntries(Object.entries({
  'Europe/Moscow': 'AER DME GOJ GRV KRR LED MCX ROV SVO VKO', 'Europe/Saratov': 'GSV', 'Europe/Kaliningrad': 'KGD', 'Asia/Yekaterinburg': 'SVX', 'Asia/Vladivostok': 'VVO',
  'America/New_York': 'FLL JFK MIA', 'America/Chicago': 'IAH ORD', 'America/Los_Angeles': 'LAS LAX SFO',
  'Europe/Istanbul': 'ADB ASR AYT ESB IST NAV SAW', 'Europe/London': 'EDI LGW LHR LTN STN', 'Asia/Kolkata': 'AGR BOM CCU DEL JAI', 'Asia/Tbilisi': 'BUS KUT TBS',
  'Asia/Almaty': 'ALA CIT NQZ', 'Europe/Belgrade': 'BEG INI', 'Europe/Zurich': 'GVA ZRH', 'Asia/Shanghai': 'PEK PVG', 'Europe/Berlin': 'MUC TXL', 'Asia/Amman': 'AMM AQJ',
  'Asia/Seoul': 'GMP ICN', 'Asia/Bangkok': 'DMK HKT', 'Asia/Tashkent': 'SKD TAS', 'Europe/Prague': 'PRG', 'Asia/Nicosia': 'LCA', 'Europe/Athens': 'ATH', 'Asia/Hong_Kong': 'HKG',
  'Europe/Budapest': 'BUD', 'Asia/Makassar': 'DPS', 'Asia/Jerusalem': 'TLV', 'Europe/Minsk': 'MSQ', 'Europe/Rome': 'FCO', 'Asia/Yerevan': 'EVN', 'Asia/Bishkek': 'BSZ',
  'Asia/Phnom_Penh': 'SAI', 'Europe/Tirane': 'TIA', 'Europe/Sarajevo': 'SJJ', 'Europe/Podgorica': 'TGD', 'Europe/Skopje': 'SKP', 'Asia/Macau': 'MFM', 'Asia/Kuala_Lumpur': 'KUL',
  'Asia/Manila': 'MNL', 'Asia/Dubai': 'AUH', 'Asia/Baku': 'GYD', 'Europe/Stockholm': 'ARN', 'Asia/Singapore': 'SIN', 'Europe/Bratislava': 'BTS', 'Asia/Ho_Chi_Minh': 'SGN',
  'Asia/Dushanbe': 'DYU', 'Africa/Cairo': 'CAI', 'Europe/Madrid': 'BCN', 'Europe/Helsinki': 'HEL', 'Europe/Paris': 'ORY',
}).flatMap(([tz, codes]) => codes.split(' ').map(c => [c, tz])));
function mpTripLegTz(l, place, iata) {
  if (iata) return MP_AIRPORT_TZ[iata] || null;
  const z = MP_TRIP_PLACE_TZ.find(([re]) => re.test(place || ''));
  return z ? z[1] : /^rzd/.test(l.source || '') ? 'Europe/Moscow' : null;
}
function mpTripLegTime(ts, tz) {
  if (!ts || !tz) return '';
  const d = new Date(ts);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return { day: `${p.day}.${p.month}`, time: `${p.hour}:${p.minute}` };
}
// A payment's tickets listed as its rides are: a leg a line, a click shows it on the globe (again: gone);
// when, the car and the seat faint after it, the rest (the ticket's number, its price, its note) on hover
function mpTripTicketsHtml(legs) {
  const e = v => mpEscapeHtml(String(v));
  const date = d => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  const end = (iata, city, place) => e(iata ? `${city ? `${city} ` : ''}${iata}` : place || '?');
  return legs.map(l => {
    const key = mpTripLegKey(l), on = mpTripsFocusLeg?.key === key;
    mpTripsLegs.set(key, l);
    const dep = mpTripLegTime(l.departs_at, mpTripLegTz(l, l.from_place, l.from_iata)), arr = mpTripLegTime(l.arrives_at, mpTripLegTz(l, l.to_place, l.to_iata));
    const line = [l.airline, l.number, l.train_name ? `«${l.train_name}»` : ''].filter(Boolean).join(' ');
    const what = `${MP_TRIP_RIDE_ICON[l.mode] || ''} ${line ? `${e(line)} ` : ''}${end(l.from_iata, l.from_city, l.from_place)} → ${end(l.to_iata, l.to_city, l.to_place)}`;
    const about = [
      `${dep ? dep.day : date(l.day).slice(0, 5)}${dep ? ` ${dep.time}` : ''}${arr ? ` - ${dep && arr.day !== dep.day ? `${arr.day} ` : ''}${arr.time}` : ''}`,
      l.car ? `car ${e(l.car)}` : '', l.seat ? `seat ${e([l.seat, l.berth].filter(Boolean).join(' '))}` : '',
    ].filter(Boolean).join(' · ');
    const more = [l.class || l.car_class || l.car_type, l.aircraft, l.ticket_number && `ticket ${l.ticket_number}`,
      l.price != null && `${Number(l.price)} ${l.currency || ''}`.trim(), l.booked_at && `bought ${date(l.booked_at)}`, l.note].filter(Boolean).join(' · ');
    const back = l.refunded_at ? ` <span style="color:#d29922">refunded${l.refund_amount != null ? ` ${mpExpAmount(Number(l.refund_amount), l.currency)}` : ''}</span>` : '';
    return `<div>${mpTripLegPoints(l) ? `<a href="#" data-leg="${e(key)}" title="On the globe" style="color:${on ? '#f2cc60' : '#58a6ff'};text-decoration:none">${what}</a>` : what}
      <span class="muted" title="${e(more)}">· ${about}</span>${back}</div>`;
  }).join('');
}

// The extrapolated payments left out of the trips but for these: a hotel with a booking (hotel_stays)
// was stayed at and its price is known, only the card's statement isn't there (Agra, 17.02.2024)
function mpTripBooked(rows, stayPays) {
  const booked = new Set(stayPays.filter(p => p.stay && !p.stay.cancelled_at).map(p => `${p.tx_source}|${p.tx_external_id}`));
  return rows.filter(r => booked.has(`${r.external_source}|${r.external_id}`));
}

// A hotel's nights beside its name, "03.08 - 04.08": two bookings of one hotel, a night each, are
// told apart (CheapSleep, Helsinki, Aug 2015); one not stayed at has none
function mpTripStayDates(stays) {
  const day = d => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
  return (stays || []).filter(h => !h.cancelled_at && h.check_in && h.check_out).map(h => `${day(h.check_in)} - ${day(h.check_out)}`).join(', ');
}

// A payment's hotels as a table: a stay a row
function mpTripStayAddress(h) {
  return h.address ? `<div class="muted">${mpEscapeHtml(h.address)}</div>` : '';
}

function mpTripStaysHtml(stays) {
  const e = v => mpEscapeHtml(String(v));
  const day = d => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  const td = v => `<td style="text-align:left">${v}</td>`;
  return `<table class="data-table" style="margin:4px 0 8px;background:#161b22"><thead><tr>${['Hotel', 'City', 'Check-in', 'Check-out', 'Nights', 'Price']
    .map(k => `<th style="text-align:left">${k}</th>`).join('')}</tr></thead><tbody>${stays.map(h => `<tr>${td(`🏨 ${e(h.name)}${h.cancelled_at ? ' <span style="color:#d29922">not stayed at</span>' : ''}${mpTripStayAddress(h)}`)}${td(e(h.city || ''))}
      ${td(day(h.check_in))}${td(day(h.check_out))}${td(mpTripNum(h.check_out) - mpTripNum(h.check_in))}${td(h.price != null ? mpExpAmount(Number(h.price), h.currency) : '')}</tr>`).join('')}</tbody></table>
    ${stays.filter(h => h.note).map(h => `<div class="muted" style="margin:-4px 0 8px">${e(h.note)}</div>`).join('')}`;
}

// A leg clicked in its ticket: on the globe, its way with its plane, train, bus or ferry on it, the camera over it (again: gone)
const mpTripsLegs = new Map();  // the legs listed: key -> leg
let mpTripsFocusLeg = null;     // the leg shown: {key, focus, mode, days, from, to}
const mpTripLegKey = l => String(l.id ?? `${l.day}|${l.from_iata || l.from_place}|${l.to_iata || l.to_place}`);
function mpTripLegPoints(l) {
  if (l.mode === 'plane') {
    const f = (mpTripsData?.flights || []).find(x => x.day === l.day && x.from.code === l.from_iata && x.to.code === l.to_iata);
    return f ? { from: f.from, to: f.to } : null;
  }
  const a = mpTripStation(l.from_place), b = mpTripStation(l.to_place);
  return a && b ? { from: a, to: b } : null;
}
function mpTripsShowLeg(key) {
  const l = mpTripsLegs.get(key), g = mpTripsGlobe?.g;
  const pts = l && mpTripLegPoints(l);
  mpTripsFocusLeg = !pts || mpTripsFocusLeg?.key === key ? null : { key, focus: true, mode: l.mode, days: [l.day], ...pts };
  mpDrawTrips();
  if (!g || !mpTripsFocusLeg) return;
  const { from, to } = mpTripsFocusLeg;
  const lng = Math.abs(from.lng - to.lng) > 180 ? ((from.lng + to.lng) / 2 + 360) % 360 - 180 : (from.lng + to.lng) / 2;
  // after the redraw's own camera (the trip opened), over the leg: higher the longer it is
  setTimeout(() => {
    if (mpTripsGlobe?.g !== g) return;
    g.pointOfView({ lat: (from.lat + to.lat) / 2, lng, altitude: Math.min(2.5, Math.max(0.3, mpTripKm(from, to) / 3500)) }, 900);
    setTimeout(() => { if (mpTripsGlobe?.g === g) g.polygonAltitude(mpTripsGlobe.alt); }, 950);
    mpTripsGlobe.div.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, 50);
}

// ... and on its way by land, the train (bus, ferry, car) riding along it, over and over: a sign
// over the globe, put each frame where the way's point is on the screen; gone behind the globe
// ... drawn as on a map: a railway black with white dashes along it, a road grey with a white line
// down its middle, a ferry's way a blue dashed line over the sea
const MP_TRIP_FOCUS_LOOK = {
  train: { way: ['#111111', 3.2, 1, 0], marks: ['#ffffff', 1.6, 4, 4] },
  bus: { way: ['#6e6e6e', 3.6, 1, 0], marks: ['#ffffff', 0.7, 2, 3] },
  car: { way: ['#6e6e6e', 3.6, 1, 0], marks: ['#ffffff', 0.7, 2, 3] },
  ship: { way: ['#5aa9ff', 2.4, 8, 6] },
  boat: { way: ['#5aa9ff', 2.4, 8, 6] },
};
MP_TRIP_FOCUS_LOOK.ferry = MP_TRIP_FOCUS_LOOK.ship;  // (a ticket's mode, the trips' is ship)
const MP_TRIP_RIDE_ICON = { plane: '✈️', train: '🚆', bus: '🚌', ferry: '⛴️', ship: '⛴️', boat: '⛵', car: '🚗' };
const MP_TRIP_RIDE_MS = 7000;
const MP_TRIP_ARC_SCALE = 0.35;  // the arcs' height (arcAltitudeAutoScale): the plane flies along it
// a flight's arc as globe.gl draws it: a cubic Bezier from the one airport to the other, its middle
// points a quarter and three quarters along the great circle, 1.5 times the arc's height up (half
// the distance in radians times MP_TRIP_ARC_SCALE). t 0..1 -> {lat, lng, alt}
function mpTripArcPoint(from, to, t) {
  const r = Math.PI / 180;
  const vec = (lat, lng, alt = 0) => [Math.cos(lat * r) * Math.cos(lng * r), Math.cos(lat * r) * Math.sin(lng * r), Math.sin(lat * r)].map(v => v * (1 + alt));
  const a = vec(from.lat, from.lng), b = vec(to.lat, to.lng);
  const ang = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  const slerp = u => (ang ? a.map((v, i) => (v * Math.sin((1 - u) * ang) + b[i] * Math.sin(u * ang)) / Math.sin(ang)) : a);
  const up = (ang / 2) * MP_TRIP_ARC_SCALE * 1.5;
  const c1 = slerp(0.25).map(v => v * (1 + up)), c2 = slerp(0.75).map(v => v * (1 + up)), k = 1 - t;
  const p = a.map((_, i) => k ** 3 * a[i] + 3 * k * k * t * c1[i] + 3 * k * t * t * c2[i] + t ** 3 * b[i]);
  const len = Math.hypot(...p);
  return { lat: Math.asin(p[2] / len) / r, lng: Math.atan2(p[1], p[0]) / r, alt: len - 1 };
}
// the vehicle a 3D model in the globe's scene (three.js, the version globe.gl is built with): a train
// of a red engine and two silver carriages, a plane, a bus, a car, a ferry -- made of boxes and
// cylinders, its length along z, its roof up y; failing three.js, the emoji over the globe
const MP_TRIP_THREE_JS = 'https://cdn.jsdelivr.net/npm/three@0.185.0/build/three.module.js';
let mpTripsThree = null;
const mpTripsThreeLoad = () => (mpTripsThree ||= import(MP_TRIP_THREE_JS).catch(e => { mpTripsThree = null; throw e; }));
// {parts: [Group], len: a part's length, gap: from one part's middle to the next's}: a train's engine
// and carriages each a part of its own, to follow the rails round a bend; the rest one part
function mpTripModel(T, mode) {
  let group = new T.Group();
  const parts = [group];
  // lit from within a little: seen whatever side of the globe the sun is on
  const mat = c => new T.MeshPhongMaterial({ color: c, shininess: 60, emissive: c, emissiveIntensity: 0.35 });
  const box = (w, h, l, c, x = 0, y = 0, z = 0) => {
    const m = new T.Mesh(new T.BoxGeometry(w, h, l), mat(c));
    m.position.set(x, y + h / 2, z);
    group.add(m);
    return m;
  };
  const cyl = (r1, r2, l, c, x = 0, y = 0, z = 0) => {
    const m = new T.Mesh(new T.CylinderGeometry(r1, r2, l, 16), mat(c));
    m.rotation.x = Math.PI / 2;  // along z
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };
  if (mode === 'train') {
    // a train as long and narrow as one: the red engine in front (+z), its windscreen dark, a yellow
    // front; four carriages behind, grey-blue roofs (seen from above on a white country and a dark
    // one), a red band and a row of lit windows down their sides
    box(0.6, 0.6, 2.6, 0xd32f2f);
    box(0.5, 0.22, 0.05, 0x101820, 0, 0.32, 1.31);
    box(0.62, 0.16, 0.04, 0xffc107, 0, 0.06, 1.32);
    for (let i = 0; i < 4; i++) {
      parts.push(group = new T.Group());
      box(0.6, 0.6, 2.6, 0x78909c);
      box(0.62, 0.14, 2.3, 0xfff3c4, 0, 0.32);
      box(0.62, 0.07, 2.6, 0xd32f2f, 0, 0.14);
    }
    return { parts, len: 2.6, gap: 2.75 };
  } else if (mode === 'plane') {
    cyl(0.22, 0.22, 2.6, 0xf2f4f7, 0, 0.25, 0);
    cyl(0, 0.22, 0.5, 0xf2f4f7, 0, 0.25, 1.55).rotation.x = Math.PI / 2;
    cyl(0.22, 0.06, 0.6, 0xf2f4f7, 0, 0.25, -1.6);
    box(3.0, 0.05, 0.6, 0xc9ced6, 0, 0.18, 0.1);    // the wings
    box(1.1, 0.04, 0.35, 0xc9ced6, 0, 0.3, -1.65);  // the tail's wings
    box(0.05, 0.6, 0.45, 0x1f4fa3, 0, 0.3, -1.65);  // the fin
    box(0.45, 0.04, 2.0, 0x1f4fa3, 0, 0.1, 0);      // a stripe under it
  } else if (mode === 'bus') {
    box(0.6, 0.7, 2.2, 0xf2b705);
    box(0.61, 0.22, 1.9, 0x1b263b, 0, 0.38, -0.05);
    box(0.5, 0.28, 0.02, 0x1b263b, 0, 0.32, 1.1);
  } else if (mode === 'car') {
    box(0.55, 0.25, 1.1, 0xd32f2f);
    box(0.5, 0.22, 0.6, 0x1b263b, 0, 0.25, -0.05);
  } else {
    // a ferry: the hull, a white deck house, a red funnel
    box(0.8, 0.35, 2.6, 0x16325c);
    box(0.7, 0.4, 1.4, 0xf5f5f5, 0, 0.35, -0.2);
    cyl(0.12, 0.12, 0.4, 0xc62828, 0, 0.95, -0.6).rotation.x = 0;
  }
  return { parts, len: { plane: 3, bus: 2.2, car: 1.1 }[mode] || 2.6, gap: 0 };
}
function mpTripsRide(g, mode) {
  const was = mpTripsGlobe?.ride;
  if (was) { cancelAnimationFrame(was.raf); was.el?.remove(); for (const o of was.objs || []) g.scene().remove(o); mpTripsGlobe.ride = null; }
  if (!mode || !mpTripsGlobe) return;
  const ride = mpTripsGlobe.ride = { el: null, objs: null, raf: 0 };
  let line = null, along = null;
  // where it is at t (0..1): a plane on its arc, the rest along their way as drawn now (along the
  // rails once they're come)
  const pointAt = t => {
    if (mode === 'plane' && !g.pathsData().some(p => p.focus)) {
      const f = mpTripsFocusLeg;
      return f ? mpTripArcPoint(f.from, f.to, t) : null;
    }
    return lineLoaded() ? atKm(Math.min(1, Math.max(0, t)) * along.at(-1)) : null;
  };
  const lineLoaded = () => {
    const x = g.pathsData().find(p => p.focus && !p.sleepers);
    if (!x) return false;
    if (x.pts !== line) {
      line = x.pts;
      along = [0];
      for (let i = 1; i < line.length; i++) along.push(along[i - 1] + mpTripKm({ lat: line[i - 1][0], lng: line[i - 1][1] }, { lat: line[i][0], lng: line[i][1] }));
    }
    return true;
  };
  // the point km along the way (clamped to its ends)
  const atKm = km => {
    const at = Math.min(along.at(-1), Math.max(0, km));
    let i = 1;
    while (i < along.length - 1 && along[i] < at) i++;
    const f = along[i] > along[i - 1] ? (at - along[i - 1]) / (along[i] - along[i - 1]) : 0;
    // on the way's line, over the countries raised (a flight's: its own height there)
    const a = line[i - 1], b = line[i];
    return { lat: a[0] + (b[0] - a[0]) * f, lng: a[1] + (b[1] - a[1]) * f,
      alt: a[2] != null ? a[2] + ((b[2] ?? a[2]) - a[2]) * f : mpTripsGlobe.pathAlt ? mpTripsGlobe.pathAlt() : 0.002 };
  };
  const tOf = now => (now % MP_TRIP_RIDE_MS) / MP_TRIP_RIDE_MS;
  const KM = 6371 / 100;  // the globe's radius is 100 of the scene's units
  const put = (obj, p, q, scale) => {
    const a = g.getCoords(p.lat, p.lng, p.alt), b = g.getCoords(q.lat, q.lng, q.alt);
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
    obj.visible = true;
    obj.position.set(m.x, m.y, m.z);
    obj.up.set(m.x, m.y, m.z).normalize();
    obj.lookAt(m.x + b.x - a.x, m.y + b.y - a.y, m.z + b.z - a.z);
    obj.scale.setScalar(scale);
  };
  // the model: its roof away from the globe's middle, its nose to where it goes. By land each part sits on the way from its back
  // to its front (a carriage on the rails round a bend, not turning at each kink of them); the train
  // starts whole on its way and ends there
  const place3d = (model, now) => {
    // its size between fixed and the camera's: by the root of the camera's height -- smaller on the
    // screen as it goes up, bigger as it comes down, as a thing is, but never a speck nor all of it
    // (as big as before at 0.3 up)
    const t = tOf(now), up = g.pointOfView().altitude;
    let scale = mode === 'plane' ? Math.sqrt(up) * 0.55 : up ** 0.7 * 1.4;
    if (mode === 'plane') {
      // over its arc by half its length: never into the ground, taking off and landing too
      const up = x => x && { ...x, alt: x.alt + (model.len / 2) * scale / 100 };
      const p = up(pointAt(t)), q = up(pointAt(Math.min(1, t + 0.005))), b = up(pointAt(Math.max(0, t - 0.005)));
      if (!p) { model.parts[0].visible = false; return; }
      put(model.parts[0], b, q, scale);
      return;
    }
    if (!lineLoaded()) { for (const o of model.parts) o.visible = false; return; }
    // ... and never longer than a third of its way (Moscow - Nizhny, seen from afar)
    const total = along.at(-1), whole = (model.len + model.gap * (model.parts.length - 1)) * KM;
    scale = Math.min(scale, total / 3 / whole);
    const half = (model.len / 2) * scale * KM, gap = model.gap * scale * KM;
    const long = half * 2 + gap * (model.parts.length - 1), head = long + t * Math.max(0, total - long);
    model.parts.forEach((o, i) => {
      const mid = head - half - i * gap;
      put(o, atKm(mid - half), atKm(mid + half), scale);
    });
  };
  // the emoji over the globe, put each frame where it is on the screen; gone behind the globe
  const placeEmoji = (el, now) => {
    const t = tOf(now), p = pointAt(t);
    if (!p || mpTripKm(g.pointOfView(), p) > 9000) { el.style.display = 'none'; return; }
    const c = g.getScreenCoords(p.lat, p.lng, p.alt), b = mpTripsGlobe.div.getBoundingClientRect();
    el.style.display = c.x >= 0 && c.y >= 0 && c.x <= b.width && c.y <= b.height ? '' : 'none';
    el.style.left = `${b.left + c.x}px`;
    el.style.top = `${b.top + c.y}px`;
    el.style.transform = 'translate(-50%,-50%)';
  };
  const run = place => {
    const frame = now => {
      if (mpTripsGlobe?.ride !== ride || !mpTripsGlobe.div.isConnected) { ride.el?.remove(); for (const o of ride.objs || []) g.scene().remove(o); return; }
      ride.raf = requestAnimationFrame(frame);
      place(now);
    };
    ride.raf = requestAnimationFrame(frame);
  };
  mpTripsThreeLoad().then(T => {
    if (mpTripsGlobe?.ride !== ride) return;
    const model = mpTripModel(T, mode);
    ride.objs = model.parts;
    for (const o of ride.objs) g.scene().add(o);
    run(now => place3d(model, now));
  }, () => {
    if (mpTripsGlobe?.ride !== ride) return;
    const el = ride.el = document.createElement('div');
    el.textContent = MP_TRIP_RIDE_ICON[mode] || '🚆';
    el.style.cssText = 'position:fixed;z-index:51;pointer-events:none;font-size:22px;line-height:1;filter:drop-shadow(0 0 3px #000)';
    document.body.append(el);
    run(now => placeEmoji(el, now));
  });
}

// The tickets' legs for the globe's routes: every flight from and to the airports' places, every
// ticket by land (RZD, Eurostar, a bus) its stations' cities' places
function mpTripLegRoutes(legs, airports) {
  const at = new Map(airports.filter(a => a.lat != null).map(a => [a.iata, { name: a.city || a.iata, lat: a.lat, lng: a.lon, country: a.country || null }]));
  const flights = legs.filter(f => f.mode === 'plane' && at.has(f.from_iata) && at.has(f.to_iata) && f.from_iata !== f.to_iata)
    .map(f => ({ day: f.day, trip_id: f.trip_id, from: { ...at.get(f.from_iata), code: f.from_iata }, to: { ...at.get(f.to_iata), code: f.to_iata } }));
  const tickets = legs.filter(f => f.mode !== 'plane' && mpTripStation(f.from_place) && mpTripStation(f.to_place))
    .map(f => ({ day: f.day, mode: f.mode === 'ferry' ? 'ship' : f.mode, trip_id: f.trip_id, passenger: f.passenger || (f.other ? 'other' : null),
      from: { ...mpTripStation(f.from_place), code: f.from_place }, to: { ...mpTripStation(f.to_place), code: f.to_place } }))
    .filter(f => mpTripKm(f.from, f.to) >= 1);
  return { flights, tickets };
}

// A trip with no cities put in: its cities by its tickets (flights from mpTripLegRoutes, tickets by
// land), each from the day it's come to to the day it's left -- London 17-30 Dec 2026 by the easyJet
// in and the flight out; one only changed in, left the same day from where it's come to (a plane to
// a plane at one airport), isn't one -- but crossed, from the airport to a station, it is (Moscow,
// VKO to the train to Nizhny, 31 Dec 2026); nor one out of the trip's country (Istanbul, on the way
// out of London)
function mpTripTicketCities(t, flights = [], tickets = []) {
  const legs = [...flights.map(f => ({ ...f, mode: 'plane' })), ...tickets]
    .filter(l => l.day >= mpTripIso(mpTripNum(t.start_day) - 2) && l.day <= t.end_day && l.from && l.to);
  // a day's legs one after another: the one leaving where the last came to next
  const days = [...new Set(legs.map(l => l.day))].sort(), order = [];
  for (const d of days) {
    const left = legs.filter(l => l.day === d);
    while (left.length) {
      const at = order.at(-1)?.to.name, i = Math.max(0, left.findIndex(l => l.from.name === at));
      order.push(...left.splice(i, 1));
    }
  }
  const out = [];
  order.forEach((l, i) => {
    const next = order[i + 1], country = l.to.country || (l.mode === 'plane' ? null : t.country);
    if (t.country && country && country !== t.country) return;
    if (next && next.day === l.day && next.from.code && next.from.code === l.to.code) return;
    const start = l.day < t.start_day ? t.start_day : l.day, end = next ? next.day : t.end_day;
    if (start > t.end_day || out.at(-1)?.city === l.to.name) return;
    out.push({ id: -(t.id * 100 + i + 1), trip_id: t.id, city: l.to.name, country: t.country, lat: l.to.lat, lng: l.to.lng,
      start_day: start, end_day: end < start ? start : end, auto: true });
  });
  return out;
}

// A trip's expenses by its cities (trip_cities: {id, city, country, lat, lng, start_day, end_day}):
// a day the shortest city's on it (a day out to Luxembourg in Paris's days is Luxembourg's; a day
// of two, the one left and the one come to, the later one's); one paid before or after the trip
// (a ticket, a hotel) shared by the cities by their days (part: "4 of 11 days"). [{stay, rows}]
function mpTripCitySplit(trip, rows, stays, rideOf) {
  const ss = [...stays].sort((a, b) => (a.start_day < b.start_day ? -1 : a.start_day > b.start_day ? 1 : 0));
  const len = c => mpTripNum(c.end_day) - mpTripNum(c.start_day);
  const owner = day => ss.filter(c => c.start_day <= day && c.end_day >= day)
    .sort((a, b) => len(a) - len(b) || (a.start_day > b.start_day ? -1 : 1))[0]
    // a day no city's: the last one begun by then, else the first
    || ss.filter(c => c.start_day <= day).at(-1) || ss[0];
  const days = new Map(ss.map(c => [c, 0]));
  for (let d = mpTripNum(trip.start_day); d <= mpTripNum(trip.end_day); d++) {
    const o = owner(mpTripIso(d));
    days.set(o, days.get(o) + 1);
  }
  const all = [...days.values()].reduce((n, d) => n + d, 0) || 1;
  const out = new Map(ss.map(c => [c, []]));
  for (const r of rows) {
    if (trip.country === 'GB' && !r.moved && MP_TRIP_TFL.test(r.description || '')) {
      const london = ss.findLast(c => /^London$/i.test(c.city) && c.start_day <= r.day);
      if (london) { out.get(london).push(r); continue; }
    }
    // a hotel: its own city's, by its first night when the trip has no such city (Saint-Ouen)
    if (r.stayDay) {
      const own = ss.filter(c => c.city === r.stayCity);
      out.get(own.find(c => c.start_day <= r.stayDay && c.end_day >= r.stayDay) || own[0] || owner(r.stayDay)).push(r);
      continue;
    }
    if (r.day >= trip.start_day && r.day <= trip.end_day) {
      let city = owner(r.day);
      // On a shared day, the boarding station identifies the city of a local ride.
      const from = rideOf?.get(`${r.external_source}|${r.external_id}`)?.[0]?.stops?.[0];
      if (from?.lat != null && from.lng != null) {
        const candidates = ss.filter(c => c.start_day <= r.day && r.day <= c.end_day);
        if (candidates.length > 1 && candidates.every(c => c.lat != null && c.lng != null)) {
          for (const c of candidates) if (mpTripKm(from, c) < mpTripKm(from, city)) city = c;
        }
      }
      out.get(city).push(r);
      continue;
    }
    for (const c of ss) {
      const n = days.get(c);
      if (!n) continue;
      out.get(c).push(n === all ? r : { ...r, amount: Number(r.amount) * n / all, usd: (Number(r.usd) || 0) * n / all, part: `${n} of ${all} days`, partOf: 'the trip' });
    }
  }
  return ss.map(c => ({ stay: c, rows: out.get(c) }));
}
// the cities lived in (life_periods, MP_TRIP_LIVED_DAYS in all or more): a period's place, or the city
// of one named by its country -- Russia's 2020-22 at the grandmother's in Balakhna, Cyprus's Nicosia
// (the water bills), Georgia's Tbilisi; and the ones lived in before the periods begin (2018, Moscow):
// Balakhna, then Nizhny Novgorod; [{name, lat, lng}]
const MP_TRIP_LIVED_CITY = { 'Moscow': ['Moscow', 55.7558, 37.6173], 'Russia': ['Balakhna', 56.4950, 43.6000],
  'Antalya': ['Antalya', 36.8969, 30.7133], 'Novi Sad': ['Novi Sad', 45.2671, 19.8335], 'Cyprus': ['Nicosia', 35.1856, 33.3823],
  'Georgia': ['Tbilisi', 41.7151, 44.8271], 'Tbilisi': ['Tbilisi', 41.7151, 44.8271] };
const MP_TRIP_LIVED_BEFORE = [['Balakhna', 56.4950, 43.6000], ['Nizhny Novgorod', 56.2965, 43.9361]];
function mpTripsLivedCities(periods) {
  const days = new Map(MP_TRIP_LIVED_BEFORE.map(c => [c[0], { c, n: Infinity }]));
  const today = new Date().toISOString().slice(0, 10);
  for (const p of periods || []) {
    const c = MP_TRIP_LIVED_CITY[p.place];
    if (c) days.set(c[0], { c, n: (days.get(c[0])?.n || 0) + mpTripNum(p.end_day || today) - mpTripNum(p.start_day) + 1 });
  }
  return [...days.values()].filter(x => x.n >= MP_TRIP_LIVED_DAYS).map(({ c }) => ({ name: c[0], lat: c[1], lng: c[2] }));
}
// Routes (the globe's "Routes"): every flight (travel_legs, the airports' places) and the ways by
// land and sea between the cities -- the cities in their order by days, each reached by the way put
// in it (trip_cities.transport, else the trip's), a flight on those days instead where there was one.
// A city inside another one's days (the Vatican in Rome's, Brest in Moscow's) is a day there and back
// from it; between two trips with days between them the way goes through home (the city lived in
// then), as between two at home a day apart (North Nicosia, then Limassol)
const MP_TRIP_ROUTE_NEAR = 400;  // km: an airport this near a city is the city's
const MP_TRIP_SUBURB = 50;  // km: a one-day place this near a longer stay a day out from it, whatever the day
// km: the city's own way from or to an airport this far off drawn, the airport not its own city's (Kemer, 40 km
// from Antalya's, by bus; not Moscow's Domodedovo, 43 km)
const MP_TRIP_AIRPORT_RIDE = 39;
const MP_TRIP_AIRPORT_OFF = 50;  // km: one this far off it a dot of its own, the way to it drawn (Kayseri - Goreme by taxi)
const MP_TRIP_ROUTE_LAND_MAX = 3000;  // km: a way by land guessed no longer (Irkutsk - Khabarovsk 2205; not New York - Moscow)
const MP_TRIP_ROUTE_HOME_NEAR = 600;  // km: ... and this near home (Nizhny's Moscow, 420 km)
const MP_TRIP_HOME_BEFORE_CITY = ['Nizhny Novgorod', 56.2965, 43.9361];
// by land from home through these cities by train, then on by the city's way (then: by this one):
// abroad from Nizhny through Moscow (the bus to Riga 2017); to Montenegro from Novi Sad the train from
// Belgrade to Podgorica, the bus on (never the train to Bar); to Sarajevo and Brcko through Belgrade,
// the bus on (never straight: the bus Sarajevo - Belgrade, Dec 2023; Belgrade's bus station on the way
// from Brcko, Jul 2024). UNSURE: Novi Sad - Belgrade by train
const MP_TRIP_HOME_GATE = {
  'Nizhny Novgorod': [{ abroad: 'RU', via: [{ name: 'Moscow', lat: 55.7558, lng: 37.6173 }] }],
  'Novi Sad': [{ to: 'ME', via: [{ name: 'Belgrade', lat: 44.8125, lng: 20.4612 }, { name: 'Podgorica', lat: 42.4304, lng: 19.2594 }], then: 'bus' },
    { to: 'BA', cities: ['Sarajevo', 'Brcko'], via: [{ name: 'Belgrade', lat: 44.8125, lng: 20.4612 }], then: 'bus' }],
};
// ... and a home left by another city: from Balakhna (lived in 2020-22) only to Nizhny itself and
// what's nearer Balakhna than Nizhny (Zavolzhye by the elektrichka), every other way from Nizhny
const MP_TRIP_HOME_FROM = { 'Balakhna': { name: 'Nizhny Novgorod', lat: 56.2965, lng: 43.9361 } };
function mpTripKm(a, b) {
  const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
// A country is lived in from the day its long rent is first paid (the user, 29.12.2026): the weeks there
// before it are a trip (Turkey from 3 Mar 2022, the flat in Antalya from 7 May). The countries whose life
// periods begin before the rent; the periods as home sees them, cut to it
const MP_TRIP_RENT_FROM = { TR: '2022-05-07' };
function mpTripHomePeriods(periods) {
  return (periods || []).flatMap(p => {
    const from = MP_TRIP_RENT_FROM[mpTripPlaceCountry(p.place)];
    if (!from || p.start_day >= from) return [p];
    return p.end_day && p.end_day < from ? [] : [{ ...p, start_day: from }];
  });
}
// the city lived in on a day: that of a life period in a city lived in going then (the last begun);
// before them all, Nizhny; none between them (moving: Russia left 3 Mar 2022, Antalya's flat from
// 7 May): null, no way home drawn
function mpTripHomeCity(periods, day) {
  const all = mpTripHomePeriods(periods);
  if (!all.length || all.every(p => p.start_day > day)) return { name: MP_TRIP_HOME_BEFORE_CITY[0], lat: MP_TRIP_HOME_BEFORE_CITY[1], lng: MP_TRIP_HOME_BEFORE_CITY[2] };
  const p = all.filter(p => MP_TRIP_LIVED_CITY[p.place] && p.start_day <= day && (!p.end_day || p.end_day >= day))
    .sort((a, b) => (a.start_day < b.start_day ? -1 : 1)).at(-1);
  if (!p) return null;
  const c = MP_TRIP_LIVED_CITY[p.place];
  return { name: c[0], lat: c[1], lng: c[2] };
}
// a city lived in any day from..to: a life period of it going then, or a city lived in before them
// all (Balakhna, Nizhny) on a day before the first (Moscow not lived in yet in 2016)
function mpTripLivedIn(periods, name, from, to) {
  const all = mpTripHomePeriods(periods);
  const first = all.map(p => p.start_day).sort()[0];
  if (MP_TRIP_LIVED_BEFORE.some(c => c[0] === name) && (!first || from < first)) return true;
  return all.some(p => MP_TRIP_LIVED_CITY[p.place]?.[0] === name && p.start_day <= to && (!p.end_day || p.end_day >= from));
}
// a ticket's station: its city's place, by the city's name at its start ("Москва Ярославская",
// "Нижний Новгород (Стригино)", "Париж Северный (Gare du Nord)"); null: not known
const MP_TRIP_STATIONS = [['Люксембург', 'Luxembourg', 49.6116, 6.1319], ['Москва', 'Moscow', 55.7558, 37.6173], ['Нижний Новгород', 'Nizhny Novgorod', 56.2965, 43.9361],
  ['Санкт-Петербург', 'Saint Petersburg', 59.9343, 30.3351], ['Владимир', 'Vladimir', 56.1290, 40.4066], ['Краснодар', 'Krasnodar', 45.0355, 38.9753],
  ['Ростов', 'Rostov-on-Don', 47.2357, 39.7015], ['Ртищево', 'Rtishchevo', 52.2611, 43.7868], ['Саранск', 'Saransk', 54.1838, 45.1749],
  ['Сочи', 'Sochi', 43.6028, 39.7342], ['Лондон', 'London', 51.5072, -0.1276], ['Париж', 'Paris', 48.8566, 2.3522], ['Ла-Рошель', 'La Rochelle', 46.1603, -1.1511],
  ['Иваново', 'Ivanovo', 57.0004, 40.9739], ['Архангельск', 'Arkhangelsk', 64.5401, 40.5433],
  ['Ярославль', 'Yaroslavl', 57.6261, 39.8845], ['Турку', 'Turku', 60.4518, 22.2666], ['Хельсинки', 'Helsinki', 60.1699, 24.9384],
  ['Стокгольм', 'Stockholm', 59.3293, 18.0686], ['Таллин', 'Tallinn', 59.4370, 24.7536], ['Берлин', 'Berlin', 52.5200, 13.4050],
  ['Минск', 'Minsk', 53.9006, 27.5590], ['Йошкар-Ола', 'Yoshkar-Ola', 56.6344, 47.8999], ['Барселона', 'Barcelona', 41.3874, 2.1686], ['Мадрид', 'Madrid', 40.4168, -3.7038],
  ['Прага', 'Prague', 50.0755, 14.4378], ['Варшава', 'Warsaw', 52.2297, 21.0122], ['Львов', 'Lviv', 49.8397, 24.0297], ['Киев', 'Kyiv', 50.4501, 30.5234],
  ['Рига', 'Riga', 56.9496, 24.1052], ['Вильнюс', 'Vilnius', 54.6872, 25.2797], ['Гданьск', 'Gdansk', 54.3520, 18.6466], ['Калининград', 'Kaliningrad', 54.7104, 20.4522],
  ['Тбилиси', 'Tbilisi', 41.7151, 44.8271], ['Ереван', 'Yerevan', 40.1792, 44.4991], ['Батуми', 'Batumi', 41.6168, 41.6367], ['Кутаиси', 'Kutaisi', 42.2679, 42.6946],
  ['Сараево', 'Sarajevo', 43.8563, 18.4131], ['Белград', 'Belgrade', 44.7866, 20.4489]];
function mpTripStation(place) {
  const c = MP_TRIP_STATIONS.find(([ru]) => (place || '').startsWith(ru));
  return c ? { name: c[1], lat: c[2], lng: c[3] } : null;
}
// the stations themselves, as OpenStreetMap has them: for a trip's street map (on the globe a city's one dot).
// One not here: its city's place
const MP_TRIP_STATION_AT = [[/^Париж Северный/, 48.8804, 2.3550], [/^Париж Монпарнас/, 48.8409, 2.3193], [/^Ла-Рошель/, 46.1527, -1.1457],
  [/^Лондон Сент-Панкрас/, 51.5319, -0.1266], [/^Москва Ярославская/, 55.7784, 37.6568], [/^Москва Казанская/, 55.7735, 37.6564],
  [/^Москва Курская/, 55.7574, 37.6609], [/^Москва Октябрьская/, 55.7765, 37.6551], [/^Москва Восточный/, 55.8030, 37.7473],
  [/^Нижний Новгород Московский/, 56.3218, 43.9460], [/^Санкт-Петербург.Главный/, 59.9294, 30.3623], [/^Санкт-Петербург.Ладожский/, 59.9325, 30.4400],
  [/^Санкт-Петербург.Финляндский/, 59.9574, 30.3572], [/^Ярославль-Главный/, 57.6257, 39.8355], [/^Краснодар 1/, 45.0182, 38.9891],
  [/^Ростов-Главный/, 47.2183, 39.6904], [/^Ртищево 1/, 52.2603, 43.7885],
  [/^Хельсинки \(Катаянокка/, 60.1640, 24.9686], [/^Таллин \(терминал A/, 59.4439, 24.7603],
  [/^Стокгольм \(Вяртахамнен/, 59.3510, 18.1144], [/^Турку \(порт/, 60.4353, 22.2194], [/^Берлин \(ZOB/, 52.5078, 13.2798], [/^Париж \(Галльени/, 48.8652, 2.4161],
  [/^Москва \(Щёлковский/, 55.8108, 37.8004], [/^Минск \(Центральный/, 53.8906, 27.5533],
  [/^Прага \(Florenc/, 50.0895, 14.4401], [/^Варшава \(Zachodnia/, 52.2179, 20.9633], [/^Львов \(Стрыйская/, 49.7865, 24.0176], [/^Киев \(Центральный/, 50.4063, 30.5200],
  [/^Москва \(ВДНХ/, 55.8212, 37.6442], [/^Рига \(Прагас/, 56.9449, 24.1138], [/^Вильнюс \(Sodų/, 54.6703, 25.2804], [/^Гданьск \(Podwale/, 54.3542, 18.6449],
  [/^Калининград \(Железнодорожная/, 54.6936, 20.5025]];
function mpTripStationAt(place) {
  const s = MP_TRIP_STATION_AT.find(([re]) => re.test(place || ''));
  return s ? { lat: s[1], lng: s[2] } : null;
}
// a way from its station on: what the kept one has before it (the city's middle) cut off, where it passes nearest
const MP_TRIP_STATION_KM = 30;  // looked for no further along than this off the station
function mpTripFromStation(pts, s) {
  const k = Math.cos(s.lat * Math.PI / 180);
  let best = Infinity, from = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ay, ax] = [pts[i - 1][0] - s.lat, (pts[i - 1][1] - s.lng) * k], [by, bx] = [pts[i][0] - s.lat, (pts[i][1] - s.lng) * k];
    const [dx, dy] = [bx - ax, by - ay], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy) * 111.2;
    if (d < best) { best = d; from = i; }
    if (Math.hypot(ax, ay) * 111.2 > MP_TRIP_STATION_KM) break;
  }
  return [[s.lat, s.lng], ...pts.slice(from)];
}
// a ticket's way on the street map, station to station; ends: its cities ({from, to})
function mpTripTicketLine(l, ends, rows) {
  const a = mpTripStationAt(l.from_place), b = mpTripStationAt(l.to_place);
  let pts = mpTripGroundLine({ mode: l.mode, days: [l.day], from: { ...ends.from, ...a }, to: { ...ends.to, ...b } }, rows).pts.slice(1, -1);
  pts = a ? mpTripFromStation(pts, a) : [[ends.from.lat, ends.from.lng], ...pts];
  return b ? mpTripFromStation(pts.reverse(), b).reverse() : [...pts, [ends.to.lat, ends.to.lng]];
}
// {flights: [{from, to, day, trip}], ground: [{mode, from, to, day, trip}]}; from/to {name, lat, lng};
// trip: a trip's id; mode one of MP_TRIP_TRANSPORT's but the plane. tickets: the tickets by land
// ({day, mode, from, to, trip_id}): each a way of its own, and a way between the cities it rode
// isn't drawn again
function mpTripRoutes(trips, cities, flights, periods, tickets = []) {
  const tripOf = new Map(trips.map(t => [t.id, t]));
  const stops = (cities || []).filter(c => c.lat != null && tripOf.has(c.trip_id) && !tripOf.get(c.trip_id).hidden)
    .map(c => ({ ...c, name: c.city, t: tripOf.get(c.trip_id) }));
  const n = mpTripNum, len = c => n(c.end_day) - n(c.start_day);
  const fl = (flights || []).map(f => ({ ...f, trip: f.trip_id ?? trips.find(t => !t.hidden && t.start_day <= f.day && t.end_day >= f.day)?.id ?? null }));
  const tripAt = (id, day) => id ?? trips.find(t => !t.hidden && t.start_day <= day && t.end_day >= day)?.id ?? null;
  // a ticket with a passenger named is someone else's, bought for them (Nizhny - Saint Petersburg in
  // May 2023); mine carry none
  tickets = (tickets || []).filter(x => !x.passenger);
  const out = { flights: fl, ground: tickets.map(x => ({ mode: x.mode, from: x.from, to: x.to, day: x.day, trip: tripAt(x.trip_id, x.day), ticket: true })) };
  const rode = (a, b, d0, d1) => (tickets || []).some(x => n(x.day) >= d0 - 1 && n(x.day) <= d1 + 1 && mpTripKm(x.from, a) < 60 && mpTripKm(x.to, b) < 60);
  // flown between them on those days: a flight off near the first and one in near the second (the
  // same, or a change between: Antalya - Grozny - Moscow); one from Hong Kong to Shanghai isn't a way
  // to Shenzhen. An airport reached by a ticket from the first is its too (the train from Nizhny to
  // Moscow, then Vnukovo - Munich); from home or to it the way to the airport isn't drawn from a
  // further one (Nizhny's is Moscow, MP_TRIP_ROUTE_HOME_NEAR) -- not a bus from Nizhny to Munich
  const flew = (a, b, d0, d1, far = MP_TRIP_ROUTE_NEAR) => {
    const fs = fl.filter(f => n(f.day) >= d0 && n(f.day) <= d1);
    const tk = (tickets || []).filter(x => n(x.day) >= d0 - 1 && n(x.day) <= d1 + 1);
    const nearA = p => mpTripKm(p, a) < far || tk.some(x => mpTripKm(x.from, a) < 60 && mpTripKm(x.to, p) < MP_TRIP_ROUTE_NEAR);
    const nearB = p => mpTripKm(p, b) < far || tk.some(x => mpTripKm(x.to, b) < 60 && mpTripKm(x.from, p) < MP_TRIP_ROUTE_NEAR);
    // a flight landing by the first isn't one off it (Istanbul - Izmir, 330 km: not a flight from Izmir
    // to Ephesus); one off the second isn't one in
    return fs.some(f => nearA(f.from) && mpTripKm(f.from, a) < mpTripKm(f.to, a)) && fs.some(f => nearB(f.to) && mpTripKm(f.to, b) < mpTripKm(f.from, b));
  };
  // on foot isn't drawn: too short to see (the Vatican from Rome, North Nicosia)
  const way = (ms, last) => { const g = (ms || []).filter(m => m !== 'plane' && m !== 'walk'); return last ? g.at(-1) : g[0]; };
  const put = (a, b, mode, day, t) => {
    if (rode(a, b, n(day), n(day))) return;
    if (mode && mpTripKm(a, b) >= 1 && mpTripKm(a, b) <= MP_TRIP_ROUTE_LAND_MAX) out.ground.push({ mode, from: { name: a.name, lat: a.lat, lng: a.lng }, to: { name: b.name, lat: b.lat, lng: b.lng }, day, trip: t.id });
  };
  // a day out: a one-day city inside a longer one's days, not on its first (Pisa on Florence's last
  // day, the Vatican from Rome); one on its first is on the way in (Strasbourg, then Paris)
  // ... but one by the longer one (Pushkin by Petersburg, 50 km) a day out even on its first (that one begun then: not Antalya 2022 as a day out of Antalya 2024), if
  // reached and left the same way (not Kazan, by train from Nizhny, by bus to Innopolis)
  // ... but one on its last day reached and left by two ways is on the way out (Saint Petersburg, the
  // bus from Helsinki, the train home), a day out coming back as it went
  const twoWays = c => { const g = (c.transport || []).filter(m => m !== 'plane' && m !== 'walk'); return g.length > 1 && g[0] !== g.at(-1); };
  // ... nor one in the country lived in then, another's than the longer one's: home (Larnaca, flown
  // from Tirana)
  // ... and so is one on its last day starting a trip of its own that goes on (Essen, then Munich:
  // Amsterdam - Essen - Munich, not a day out from Amsterdam)
  const goesOn = (c, o) => o.trip_id !== c.trip_id && stops.some(x => x.trip_id === c.trip_id && n(x.start_day) > n(c.end_day));
  // ... and so is one flown from (San Francisco, a walk from Sunnyvale, then the plane to Houston)
  // ... and so is the trip's last one, on the longer one's last day, nearer home than it: on the way
  // home (Banja Luka, then Brcko, then Novi Sad)
  const homeward = (c, o) => !stops.some(x => (x.trip_id === c.trip_id || x.trip_id === o.trip_id) && n(x.end_day) > n(c.end_day))
    && [mpTripHomeCity(periods, c.end_day)].some(h => h && mpTripKm(c, h) < mpTripKm(o, h));
  const holder = c => (c.start_day !== c.end_day ? null : stops.filter(o => o !== c && o.start_day !== o.end_day
    && (n(o.start_day) < n(c.start_day) || (o.start_day === c.start_day && mpTripKm(c, o) < MP_TRIP_SUBURB && !twoWays(c))) && n(o.end_day) >= n(c.end_day) && !(o.end_day === c.end_day && (twoWays(c) || goesOn(c, o) || homeward(c, o) || (c.transport || []).at(-1) === 'plane'))
    && !(c.country && c.country !== o.country && c.country === mpTripHomeOn(periods, c.start_day)))
    .sort((a, b) => len(a) - len(b))[0] || null);
  const side = [], main = [];
  for (const c of stops) { const h = holder(c); if (h) side.push([c, h]); else main.push(c); }
  main.sort((a, b) => (a.start_day !== b.start_day ? (a.start_day < b.start_day ? -1 : 1) : a.end_day !== b.end_day ? (a.end_day < b.end_day ? -1 : 1) : a.id - b.id));
  // a city's ways in and out: its own when put in (only the plane: none on the ground -- Shanghai, flown
  // in and out), else its trip's
  const own = c => (c.transport || []).length > 0;
  const arrive = c => (own(c) ? way(c.transport) : way(c.t.transport));
  const leave = c => (own(c) ? way(c.transport, true) : way(c.t.transport, true));
  // a trip's last city a day out from the one before it, the same day and near (Innopolis from Kazan,
  // Platres from Limassol): there and back, home from that one -- not one nearer home, left by the way
  // the one before was reached by: on the way home (Alanya, then Side, then Antalya, by car)
  for (let i = main.length - 1; i > 0; i--) {
    const b = main[i], a = main[i - 1], next = main[i + 1];
    if (b.start_day === b.end_day && a.trip_id === b.trip_id && a.end_day === b.start_day && (!next || next.trip_id !== b.trip_id)
      && mpTripKm(a, b) < 60 && !twoWays(b) && (b.transport || []).at(-1) !== 'plane'
      && !(leave(b) === arrive(a) && [mpTripHomeCity(periods, b.end_day)].some(h => h && mpTripKm(b, h) < mpTripKm(a, h)))) {
      side.push([b, a]);
      main.splice(i, 1);
    }
  }
  // ... and a sight by a one-day city, the same day (the Zollverein mine from Essen, off the bus to
  // Munich): there and back, on from the city
  for (let i = main.length - 1; i > 0; i--) {
    const b = main[i], a = main[i - 1];
    if (MP_TRIP_TINY_PLACES.has(b.name) && !MP_TRIP_TINY_PLACES.has(a.name) && a.trip_id === b.trip_id && a.start_day === b.end_day
      && mpTripKm(a, b) < 10 && !twoWays(b)) {
      side.push([b, a]);
      main.splice(i, 1);
    }
  }
  const homeOf = c => c.country && c.country === mpTripHomeOn(periods, c.start_day);
  // home to a city by land through home's gates (MP_TRIP_HOME_GATE): home, the gates by train, the
  // city by its way from the last (none if it's the last gate: Podgorica)
  const gate = (h, c) => (MP_TRIP_HOME_GATE[h.name] || []).find(g => c.country && (g.to ? c.country === g.to : c.country !== g.abroad) && (!g.cities || g.cities.includes(c.name))) || null;
  const chain = (h, c, m) => {
    const g = gate(h, c);
    if (!g) return [[h, c, m]];
    const via = g.via.filter(v => mpTripKm(v, c) >= 30), pts = [h, ...via];
    const legs = pts.slice(1).map((v, i) => [pts[i], v, 'train']);
    return [...legs, [pts.at(-1), c, via.length < g.via.length ? 'train' : g.then || m]];
  };
  // flown from or to an airport off the city (Abu Dhabi's for Dubai, 120 km): the city's own way
  // between them, when put in (the bus from the airport, the taxi back)
  const airports = (a, b, d0, d1) => {
    const fs = fl.filter(f => n(f.day) >= d0 && n(f.day) <= d1);
    const off = fs.find(f => mpTripKm(f.from, a) < MP_TRIP_ROUTE_NEAR && mpTripKm(f.from, a) < mpTripKm(f.to, a));
    const on = fs.find(f => mpTripKm(f.to, b) < MP_TRIP_ROUTE_NEAR && mpTripKm(f.to, b) < mpTripKm(f.from, b));
    if (off && own(a) && mpTripKm(off.from, a) >= MP_TRIP_AIRPORT_RIDE && off.from.name !== a.name) put(a, off.from, leave(a), off.day, a.t);
    if (on && own(b) && mpTripKm(on.to, b) >= MP_TRIP_AIRPORT_RIDE && on.to.name !== b.name) put(on.to, b, arrive(b), on.day, b.t);
  };
  // a ticket home from a station off the city (Rtishchevo, 200 km from Saratov; the train home from
  // there): the city's way to the station, the ticket on -- not a way of its own from the city home;
  // and one from home to a station off the city the same way in
  // (not for a city a ticket goes to or from itself: Vladimir, by train from Moscow, on to Nizhny)
  const station = (c, h, d0, d1, out) => (tickets || []).some(x => n(x.day) >= d0 - 1 && n(x.day) <= d1 + 1
    && (mpTripKm(x.from, c) < 60 || mpTripKm(x.to, c) < 60)) ? null : (tickets || []).find(x => n(x.day) >= d0 && n(x.day) <= d1
    && mpTripKm(out ? x.from : x.to, c) >= 60 && mpTripKm(out ? x.from : x.to, c) < MP_TRIP_ROUTE_NEAR
    && mpTripKm(out ? x.to : x.from, h) < MP_TRIP_ROUTE_HOME_NEAR) || null;
  const homeFor = (c, day) => {
    const h = mpTripHomeCity(periods, day), by = h && MP_TRIP_HOME_FROM[h.name];
    return by && mpTripKm(c, by) > 20 && mpTripKm(c, h) > mpTripKm(h, by) ? by : h;
  };
  // a trip begun at a town lived in before, put in with no way of its own (Balakhna, the bus to Diveevo
  // from there and back, 2000): that town its home -- none drawn to it, the trip back to it
  const startOf = c => [stops.filter(x => x.trip_id === c.trip_id).sort((x, y) => (x.start_day < y.start_day ? -1 : x.start_day > y.start_day ? 1 : x.id - y.id))[0]]
    .find(x => x && x.start_day === x.end_day && Array.isArray(x.transport) && !x.transport.length && MP_TRIP_LIVED_BEFORE.some(l => l[0] === x.name)) || null;
  const back = a => {
    const s0 = startOf(a);
    if (s0 && s0 !== a) { put(a, s0, leave(a), a.end_day, a.t); return; }
    if (s0) return;
    const h = homeFor(a, a.end_day);
    if (!h) return;
    if (flew(a, h, n(a.end_day) - 1, n(a.end_day) + 1, MP_TRIP_ROUTE_HOME_NEAR)) { airports(a, h, n(a.end_day) - 1, n(a.end_day) + 1); return; }
    const m = leave(a), st = station(a, h, n(a.end_day), n(a.end_day) + 1, true);
    if (st) { put(a, st.from, m, a.end_day, a.t); return; }
    if (m) for (const [x, y, w] of chain(h, a, m).reverse()) put(y, x, w, a.end_day, a.t);
  };
  const off = b => {
    if (startOf(b) === b) return;
    const h = homeFor(b, b.start_day);
    if (!h) return;
    if (flew(h, b, n(b.start_day) - 1, n(b.start_day) + 1, MP_TRIP_ROUTE_HOME_NEAR)) { airports(h, b, n(b.start_day) - 1, n(b.start_day) + 1); return; }
    const st = station(b, h, n(b.start_day) - 1, n(b.start_day), false);
    if (st) { put(st.to, b, arrive(b), b.start_day, b.t); return; }
    const m = arrive(b);
    if (m) for (const [x, y, w] of chain(h, b, m)) put(x, y, w, b.start_day, b.t);
  };
  const go = (a, b) => {
    if (!flew(a, b, n(a.end_day), n(b.start_day))) put(a, b, arrive(b) || (!own(b) && leave(a)), b.start_day, b.t);
    else airports(a, b, n(a.end_day), n(b.start_day));
  };
  const ret = (a, t) => { if (!flew(a, t, n(a.end_day), n(a.end_day) + 1)) put(a, t, leave(a), a.end_day, a.t); };
  // the cities in order, a longer one held open while those inside its days go by (Rome 28 Sep -
  // 5 Oct; Florence, Venice): from one inside to the next straight, back to it after the last one
  // (Rome - Florence - Venice - Rome; Moscow - Brest - Saint Petersburg - Moscow)
  const open = [];
  let at = null;
  const within = (b, t) => n(b.start_day) >= n(t.start_day) && n(b.start_day) < n(t.end_day);
  for (const b of main) {
    if (!at) { off(b); at = b; open.push(b); continue; }
    while (open.length && !within(b, open.at(-1))) {
      const c = open.pop(), t = open.at(-1);
      if (t && !within(b, t) && n(t.end_day) > n(c.end_day)) { ret(at, t); at = t; }
    }
    const a = at, step = homeOf(a) && homeOf(b) ? 0 : 1;
    if (!open.length && a.trip_id !== b.trip_id && n(b.start_day) > n(a.end_day) + step) { back(a); off(b); } else go(a, b);
    at = b;
    open.push(b);
  }
  while (open.length) {
    const c = open.pop(), t = open.at(-1);
    if (t && n(t.end_day) > n(c.end_day)) { ret(at, t); at = t; }
  }
  if (at) back(at);
  // the days out from one city on one day, one after another and back, in the order put in (Paris -
  // Omaha Beach - Mont-Saint-Michel - Paris, a bus tour); and on the next day, when left by the way the
  // next is reached by, not the way come by (Stockholm, flown to, the night ferry, Turku; then the bus
  // back to Helsinki -- not Oxford by train and back, then Cambridge the next day)
  side.sort(([a, ha], [b, hb]) => ha.id - hb.id || (a.start_day < b.start_day ? -1 : a.start_day > b.start_day ? 1 : a.id - b.id));
  const outs = [];
  for (const [c, h] of side) {
    const g = outs.at(-1), p = g?.cs.at(-1);
    const on = g && g.h === h && (p.start_day === c.start_day
      || (n(c.start_day) === n(p.end_day) + 1 && way(p.transport, true) && way(p.transport, true) === way(c.transport) && (p.transport || [])[0] !== way(p.transport, true)));
    if (on) g.cs.push(c); else outs.push({ h, cs: [c] });
  }
  for (const { h, cs } of outs) {
    let from = h;
    for (const c of cs) {
      if (!flew(from, c, n(c.start_day), n(c.end_day))) put(from, c, arrive(c), c.start_day, c.t);
      from = c;
    }
    const last = cs.at(-1);
    if (!flew(last, h, n(last.start_day), n(last.end_day))) put(last, h, leave(last), last.end_day, last.t);
  }
  return out;
}
// A flight after 24 Feb 2022 round Ukraine, its sky shut (sky: the globe's features of Ukraine and
// Belarus): the points it flies through when its great circle crosses Ukraine, else null. From
// Russia's side (east of Ukraine, or Belarus) by the way flown: to Europe (Belgrade, Istanbul) over
// the EU, round Belarus too -- Latvia, Poland, Hungary; to Turkey and the south (Antalya) over Georgia;
// from Belarus to the south (Minsk - Yerevan) over Russia; any other (Tbilisi - London) over the
// Black Sea south of Crimea. The fewest of the way's points that keep off, the shortest of those
const MP_TRIP_UA_SHUT = '2022-02-24';
const MP_TRIP_SKY_WAYS = {
  eu: [{ lat: 57.0, lng: 27.6 }, { lat: 52.2, lng: 21.0 }, { lat: 47.0, lng: 21.9 }],
  georgia: [{ lat: 48.0, lng: 42.5 }, { lat: 42.3, lng: 43.3 }],
  russia: [{ lat: 53.3, lng: 34.5 }, { lat: 48.0, lng: 42.5 }],
  sea: [{ lat: 48.0, lng: 42.5 }, { lat: 43.6, lng: 38.5 }, { lat: 43.2, lng: 32.0 }],
};
function mpTripInside(p, f) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  return polys.some(([ring]) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > p.lat) !== (yj > p.lat) && p.lng < (xj - xi) * (p.lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  });
}
const mpTripCrosses = (a, b, fs) => mpTripGroundPoints(a, b).some(([lat, lng]) => fs.some(f => f && mpTripInside({ lat, lng }, f)));
// ... and a flight between these two the way it went, whatever the date: Kutaisi - Abu Dhabi (Wizz
// Air, 2024) round Iran -- eastern Turkey, Iraq, Kuwait, the Gulf; Larnaca - Abu Dhabi (2025, there
// and back) over Egypt -- the Suez Canal, the Red Sea, Saudi Arabia (the points a guess); listed from
// the first code
// Every flight taken checked for a straight line through shut sky (the others fly straight):
// Seoul's round North Korea, over the sea; Russia's own round Ukraine since 2015 (Sochi, Rostov -
// Moscow along the border; Bratislava - Moscow over Poland and Belarus); Syria shut -- Ankara - Abu
// Dhabi, Abu Dhabi - Sarajevo over Iraq and Turkey's south-east, Yerevan - Larnaca down Turkey to
// the sea; Tel Aviv - Baku (AZAL) over Turkey and Georgia; Vnukovo - Istanbul (Turkish Airlines, 3 Mar
// 2022) west round Ukraine over Belarus and Lithuania, down Poland from Warsaw, over Slovakia, Hungary's
// east, Romania and Bulgaria by Sliven (the points from a photo of the screen on board)
// Sabiha - Vnukovo (AJet, Dec 2026) over the Black Sea to Anapa, then north clear of Ukraine, east
// of Rostov and Voronezh (Turkish's Istanbul - Moscow 3 h in the air in Nov 2026, too short for the way
// west; the points a guess)
// Larnaca - Abu Dhabi (Wizz Air, Nov 2025) round Syria, Iraq and Israel: over Egypt's coast and
// Sinai, the Red Sea's north, then across Saudi Arabia (the points a guess)
const MP_TRIP_SKY_FLIGHTS = {
  'AUH|LCA': [{ lat: 24.9, lng: 49.5 }, { lat: 26.5, lng: 42.0 }, { lat: 28.2, lng: 35.2 }, { lat: 30.6, lng: 32.6 }],
  'AUH|KUT': [{ lat: 26.3, lng: 51.6 }, { lat: 29.3, lng: 47.9 }, { lat: 33.3, lng: 44.4 }, { lat: 38.5, lng: 43.4 }],
  'AUH|LCA': [{ lat: 24.5, lng: 45.0 }, { lat: 27.0, lng: 35.0 }, { lat: 30.6, lng: 32.3 }],
  'AUH|ESB': [{ lat: 29.3, lng: 47.9 }, { lat: 33.3, lng: 44.4 }, { lat: 37.5, lng: 43.6 }, { lat: 38.3, lng: 40.5 }],
  'AUH|SJJ': [{ lat: 29.3, lng: 47.9 }, { lat: 33.3, lng: 44.4 }, { lat: 37.5, lng: 43.6 }, { lat: 38.6, lng: 38.0 }],
  'EVN|LCA': [{ lat: 37.2, lng: 36.0 }],
  'GYD|TLV': [{ lat: 41.9, lng: 45.0 }, { lat: 41.3, lng: 42.3 }, { lat: 36.6, lng: 34.0 }],
  'ICN|VVO': [{ lat: 37.8, lng: 129.2 }, { lat: 40.8, lng: 131.2 }],
  'GMP|PEK': [{ lat: 37.3, lng: 124.0 }, { lat: 38.6, lng: 121.2 }],
  'AER|DME': [{ lat: 47.5, lng: 40.8 }, { lat: 51.6, lng: 39.4 }],
  'ROV|SVO': [{ lat: 49.5, lng: 40.9 }, { lat: 51.6, lng: 39.4 }],
  'BTS|VKO': [{ lat: 51.9, lng: 23.6 }],
  'IST|VKO': [{ lat: 42.3, lng: 26.4 }, { lat: 44.0, lng: 24.2 }, { lat: 46.2, lng: 22.3 }, { lat: 48.2, lng: 20.8 }, { lat: 49.5, lng: 20.2 }, { lat: 51.3, lng: 20.4 }, { lat: 53.2, lng: 21.8 }, { lat: 54.5, lng: 25.0 }, { lat: 55.0, lng: 30.0 }],
  'SAW|VKO': [{ lat: 44.6, lng: 37.3 }, { lat: 47.6, lng: 41.2 }, { lat: 51.0, lng: 40.6 }],
};
function mpTripFlightVia(f, sky) {
  const pair = [f.from.code, f.to.code], own = MP_TRIP_SKY_FLIGHTS[[...pair].sort().join('|')];
  if (own) return pair[0] <= pair[1] ? own : [...own].reverse();
  const ua = sky?.UA, by = sky?.BY;
  if (!ua || f.day < MP_TRIP_UA_SHUT || !mpTripCrosses(f.from, f.to, [ua])) return null;
  const belarus = p => !!by && mpTripInside(p, by);
  const russia = p => !mpTripInside(p, ua) && ((p.lng > 36 && p.lat > 46) || belarus(p));
  // r: the end on Russia's side, o: the other; the way's points listed from Russia's side
  let r = f.from, o = f.to, back = false;
  if (!russia(r) && russia(o)) { [r, o] = [o, r]; back = true; }
  let way = 'sea', avoid = [ua];
  if (russia(r)) {
    if (o.lng < 30 && o.lat > 40) { way = 'eu'; avoid = [ua, by]; }
    else if (belarus(r)) way = 'russia';
    else way = 'georgia';
  } else if (mpTripKm(o, MP_TRIP_SKY_WAYS.sea[0]) < mpTripKm(r, MP_TRIP_SKY_WAYS.sea[0])) { [r, o] = [o, r]; back = !back; }
  // (over Georgia it goes: that point kept, whatever the shortest)
  const ws = MP_TRIP_SKY_WAYS[way], last = way === 'georgia' ? ws.length : 1;
  let best = null;
  for (let i = 0; i < ws.length; i++) {
    for (let j = Math.max(i + 1, last); j <= ws.length; j++) {
      const ps = [r, ...ws.slice(i, j), o];
      if (ps.slice(1).some((q, k) => mpTripCrosses(ps[k], q, avoid))) continue;
      const km = ps.slice(1).reduce((s, q, k) => s + mpTripKm(ps[k], q), 0);
      if (!best || j - i < best.n || (j - i === best.n && km < best.km)) best = { n: j - i, km, via: ws.slice(i, j) };
    }
  }
  return best ? (back ? [...best.via].reverse() : best.via) : null;
}
// a flight's line through these points, as high in the middle as the globe's arc for its ends
// (globe.gl: half the angle between them, by 0.35) and down at both: [[lat, lng, alt]]
// ... its turns rounded (Chaikin's corners cut, on the sphere: a plane turns in a curve, not a corner)
function mpTripFlightPoints(a, via, b) {
  const r = Math.PI / 180, v = p => [Math.cos(p.lat * r) * Math.cos(p.lng * r), Math.cos(p.lat * r) * Math.sin(p.lng * r), Math.sin(p.lat * r)];
  const back = q => { const l = Math.hypot(...q); return { lat: Math.asin(q[2] / l) / r, lng: Math.atan2(q[1], q[0]) / r }; };
  let cs = [a, ...via, b].map(v);
  for (let k = 0; k < 4; k++) {
    const out = [cs[0]];
    for (let i = 1; i < cs.length; i++) {
      const [p, q] = [cs[i - 1], cs[i]];
      out.push(p.map((x, j) => 0.75 * x + 0.25 * q[j]), p.map((x, j) => 0.25 * x + 0.75 * q[j]));
    }
    out.push(cs.at(-1));
    cs = out;
  }
  const ps = [a, ...cs.slice(1, -1).map(back), b], pts = [];
  for (let i = 1; i < ps.length; i++) pts.push(...mpTripGroundPoints(ps[i - 1], ps[i]).slice(i > 1 ? 1 : 0));
  const d = pts.map((p, i) => (i ? mpTripKm({ lat: pts[i - 1][0], lng: pts[i - 1][1] }, { lat: p[0], lng: p[1] }) : 0));
  for (let i = 1; i < d.length; i++) d[i] += d[i - 1];
  const top = mpTripKm(a, b) / 6371 / 2 * 0.35, all = d.at(-1) || 1;
  return pts.map((p, i) => [p[0], p[1], top * Math.sin(Math.PI * d[i] / all)]);
}
// a way on the ground: the great circle's points, half a degree apart
// a train between these two runs through the third (Nizhny - Saint Petersburg through Moscow, the
// through train too; Minsk - Saint Petersburg through Vitebsk, not Lithuania; Nizhny - Yekaterinburg
// over the Volga at Bor, through Kirov and Perm, not Kazan; Perm - Omsk on the Trans-Siberian through
// Yekaterinburg, Tyumen and Ishim, not Kazakhstan -- the rails' router stops at the Urals, the roads
// beyond take Kurgan and Petropavlovsk; Nizhny - Volgograd, Oct 2013, through Saransk, Penza, Rtishchevo,
// Saratov and Petrov Val, as train 937 goes, not Povorino -- the points on the main line: Saratov's
// centre is by a track joined to nothing; Saratov - Rtishchevo, Mar 2021, from the same point;
// Paris - Luxembourg, Oct 2026, from the Gare de l'Est through Metz to the station): its line drawn so
const MP_TRIP_RAIL_VIA = [
  [{ lat: 56.2965, lng: 43.9361 }, { lat: 59.9343, lng: 30.3351 }, { lat: 55.7558, lng: 37.6173 }],
  [{ lat: 53.9045, lng: 27.5615 }, { lat: 59.9343, lng: 30.3351 }, { lat: 55.1904, lng: 30.2049 }],
  [{ lat: 56.2965, lng: 43.9361 }, { lat: 56.8389, lng: 60.6057 }, [{ lat: 58.5837, lng: 49.6412 }, { lat: 58.0083, lng: 56.1866 }]],
  [{ lat: 58.0105, lng: 56.2502 }, { lat: 54.9885, lng: 73.3242 }, [{ lat: 56.8389, lng: 60.6057 }, { lat: 57.1522, lng: 65.5272 }, { lat: 56.1124, lng: 69.4900 }]],
  [{ lat: 56.2965, lng: 43.9361 }, { lat: 48.7080, lng: 44.5130 }, [{ lat: 53.1951, lng: 45.0323 }, { lat: 52.2611, lng: 43.7868 }, { lat: 51.5419, lng: 45.9982 }, { lat: 50.1450, lng: 45.1798 }]],
  [{ lat: 51.5336, lng: 46.0343 }, { lat: 52.2611, lng: 43.7868 }, { lat: 51.5419, lng: 45.9982 }],
  [{ lat: 48.8566, lng: 2.3522 }, { lat: 49.6116, lng: 6.1319 }, [{ lat: 48.8768, lng: 2.3591 }, { lat: 49.1098, lng: 6.1773 }, { lat: 49.5999, lng: 6.1342 }]],
];
// ... and a bus or a car between these two through these, the router's own way the wrong one: Novi
// Sad - Banja Luka through Bijeljina and Derventa, not Croatia's motorway (2024; the towns a guess);
// Kyiv - Moscow through Chernihiv, Senkivka by the Three Sisters, Novye Yurkovichi and Klimovo, then
// Bryansk, the border today's map has shut (2016; the stretch across it the straight line); Fethiye - Antalya along the sea through Kas, Finike and Kemer,
// not over the mountains (2022); Vilnius - Gdansk through Suwalki and Olsztyn, not Kaliningrad's
// region (2017, in the Schengen area); Jerusalem - Masada down to the Dead Sea and along it past Ein
// Gedi to Masada's east gate, as the Egged buses go (486/487), not through Arad (2022; the ends within
// 15 km, not Bethlehem); Sarajevo - Belgrade (FlixBus, Feb 2023) through Visegrad and Uzice, not Zvornik
// Prague - Warsaw, the night bus (FlixBus, Oct 2016, its line a guess) through Liberec, Zawidow,
// Wroclaw and Lodz, not Ostrava and Katowice; Brcko - Belgrade (Jul 2024) through Bijeljina, Raca and
// Sremska Mitrovica, not Croatia (the towns a guess)
const MP_TRIP_ROAD_VIA = [
  [{ lat: 45.2671, lng: 19.8335 }, { lat: 44.7722, lng: 17.1910 }, [{ lat: 44.7569, lng: 19.2144 }, { lat: 44.9770, lng: 17.9090 }]],
  [{ lat: 50.4501, lng: 30.5234 }, { lat: 55.7558, lng: 37.6173 }, [{ lat: 51.4982, lng: 31.2893 }, { lat: 52.1063, lng: 31.7814 }, { lat: 52.1803, lng: 31.9201 }, { lat: 52.3769, lng: 32.1899 }]],
  [{ lat: 36.6216, lng: 29.1164 }, { lat: 36.8969, lng: 30.7133 }, [{ lat: 36.2018, lng: 29.6377 }, { lat: 36.2953, lng: 30.1460 }, { lat: 36.6027, lng: 30.5596 }]],
  [{ lat: 54.6872, lng: 25.2797 }, { lat: 54.3520, lng: 18.6466 }, [{ lat: 54.1115, lng: 22.9302 }, { lat: 53.7784, lng: 20.4942 }]],
  [{ lat: 50.0755, lng: 14.4378 }, { lat: 52.2297, lng: 21.0122 }, [{ lat: 50.7671, lng: 15.0562 }, { lat: 51.0253, lng: 15.0614 }, { lat: 51.1079, lng: 17.0385 }, { lat: 51.7592, lng: 19.4560 }]],
  [{ lat: 43.8563, lng: 18.4131 }, { lat: 44.7866, lng: 20.4489 }, [{ lat: 43.7826, lng: 19.2925 }, { lat: 43.8586, lng: 19.8488 }]],
  [{ lat: 44.8727, lng: 18.8106 }, { lat: 44.8125, lng: 20.4612 }, [{ lat: 44.7569, lng: 19.2144 }, { lat: 44.9046, lng: 19.3196 }, { lat: 44.9764, lng: 19.6122 }], 20],
  [{ lat: 31.7683, lng: 35.2137 }, { lat: 31.3156, lng: 35.3536 }, [{ lat: 31.7905, lng: 35.4580 }, { lat: 31.4616, lng: 35.3878 }, { lat: 31.3150, lng: 35.3880 }], 15],
];
// ... and any way between Russia and Finland the way it went: a train through Kouvola and Vyborg, a
// road through Hamina and Vyborg, then on through Petersburg (Helsinki - Moscow); today's map has the
// border shut (2022), a router goes round through Estonia
const MP_TRIP_SPB = { lat: 59.9343, lng: 30.3351 };
const MP_TRIP_FINLAND_VIA = { train: [{ lat: 60.8679, lng: 26.7042 }, { lat: 60.7092, lng: 28.7299 }],
  road: [{ lat: 60.5697, lng: 27.1979 }, { lat: 60.7092, lng: 28.7299 }] };
// ... and ferries by the sea way: Stockholm - Turku out through the archipelago, past Mariehamn
// (Aland) and through the Turku archipelago; Macau - Hong Kong south of Lantau and in by the Sulphur
// Channel (the ferries' way to Sheung Wan, the points a guess)
const MP_TRIP_SEA_VIA = [
  [{ lat: 22.1987, lng: 113.5439 }, { lat: 22.3193, lng: 114.1694 }, [{ lat: 22.17, lng: 113.75 }, { lat: 22.19, lng: 113.95 }, { lat: 22.25, lng: 114.08 }, { lat: 22.29, lng: 114.13 }]],
  [{ lat: 59.3293, lng: 18.0686 }, { lat: 60.4518, lng: 22.2666 }, [{ lat: 59.37, lng: 18.30 }, { lat: 59.45, lng: 18.75 }, { lat: 59.72, lng: 19.35 },
    { lat: 60.05, lng: 19.90 }, { lat: 60.12, lng: 20.45 }, { lat: 60.18, lng: 21.05 }, { lat: 60.28, lng: 21.60 }, { lat: 60.38, lng: 22.05 }]],
];
// a change on a way between two cities with no ticket kept to tell it: a small dot on it (Metz, the
// train back from Luxembourg to Paris, Oct 2026)
const MP_TRIP_CHANGES = [
  { name: 'Metz', lat: 49.1098, lng: 6.1773, mode: 'train', ends: [{ lat: 49.6116, lng: 6.1319 }, { lat: 48.8566, lng: 2.3522 }] },
];
function mpTripChanges(x) {
  const near = (p, q) => mpTripKm(p, q) < 30;
  return MP_TRIP_CHANGES.filter(c => c.mode === x.mode && ((near(x.from, c.ends[0]) && near(x.to, c.ends[1])) || (near(x.from, c.ends[1]) && near(x.to, c.ends[0]))));
}
function mpTripVia(x) {
  const near = (p, q, km = 60) => mpTripKm(p, q) < km;
  const fi = p => p.lng < 27.3 && p.lat > 59.8 && near(p, { lat: 60.1699, lng: 24.9384 }, 450);
  // Russia: east of the Baltic states and Finland, north of Ukraine
  const ru = p => p.lng > 28.5 && p.lat > 52 && !fi(p);
  const out = (f, r) => [...MP_TRIP_FINLAND_VIA[x.mode === 'train' ? 'train' : 'road'], ...(near(r, MP_TRIP_SPB, 120) ? [] : [MP_TRIP_SPB])];
  if (fi(x.from) && ru(x.to)) return out(x.from, x.to);
  if (ru(x.from) && fi(x.to)) return out(x.to, x.from).reverse();
  if (x.mode !== 'train') {
    for (const [p, q, via, km = 60] of ['ship', 'ferry', 'boat'].includes(x.mode) ? MP_TRIP_SEA_VIA : MP_TRIP_ROAD_VIA) {
      // the nearer end decides which way (Masada and Jerusalem, 52 km: each near both)
      const fwd = mpTripKm(x.from, p) + mpTripKm(x.to, q) <= mpTripKm(x.from, q) + mpTripKm(x.to, p);
      if (fwd && near(x.from, p, km) && near(x.to, q, km)) return via;
      if (!fwd && near(x.from, q, km) && near(x.to, p, km)) return [...via].reverse();
    }
    return [];
  }
  const v = MP_TRIP_RAIL_VIA.find(([p, q]) => (near(x.from, p) && near(x.to, q)) || (near(x.from, q) && near(x.to, p)));
  if (!v) return [];
  const vs = [].concat(v[2]);
  return near(x.from, v[0]) ? vs : vs.reverse();
}

// The ways along the roads and the rails (ground_routes): a router asked once for each, the page
// keeping what it found; the straight line till then, and where it found none
const MP_TRIP_GROUND_KIND = { train: 'rail', bus: 'road', car: 'road' };
// the key of a way: its kind, its ends and points through, the same either way round (back: the
// path kept is the other way's)
function mpTripGroundKey(x) {
  const kind = MP_TRIP_GROUND_KIND[x.mode];
  if (!kind || mpTripKm(x.from, x.to) < 3) return null;
  const pt = p => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`, ps = [x.from, ...mpTripVia(x), x.to].map(pt);
  const a = [kind, ...ps].join('|'), b = [kind, ...[...ps].reverse()].join('|');
  return a <= b ? { key: a, back: false, kind } : { key: b, back: true, kind };
}
// a Google polyline, precision 5: [[lat, lng]] to text and back
function mpTripPolyline(pts) {
  let out = '', last = [0, 0];
  for (const p of pts) {
    for (const i of [0, 1]) {
      const v = Math.round(p[i] * 1e5);
      let d = v - last[i];
      last[i] = v;
      d = d < 0 ? ~(d << 1) : d << 1;
      while (d >= 0x20) { out += String.fromCharCode((0x20 | (d & 0x1f)) + 63); d >>= 5; }
      out += String.fromCharCode(d + 63);
    }
  }
  return out;
}
function mpTripUnpolyline(s) {
  const pts = [], v = [0, 0];
  for (let i = 0, k = 0; i < s.length; k = 1 - k) {
    let d = 0, sh = 0, b;
    do { b = s.charCodeAt(i++) - 63; d |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20);
    v[k] += d & 1 ? ~(d >> 1) : d >> 1;
    if (k === 1) pts.push([v[0] / 1e5, v[1] / 1e5]);
  }
  return pts;
}
// fewer points, none off the line by more than tol degrees (Douglas-Peucker)
function mpTripSimplify(pts, tol = 0.005) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length), st = [[0, pts.length - 1]];
  keep[0] = keep[pts.length - 1] = 1;
  while (st.length) {
    const [i, j] = st.pop(), [a, b] = [pts[i], pts[j]], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1e-12;
    let m = -1, md = tol;
    for (let k = i + 1; k < j; k++) {
      const d = Math.abs(dy * (pts[k][0] - a[0]) - dx * (pts[k][1] - a[1])) / l;
      if (d > md) { md = d; m = k; }
    }
    if (m > 0) { keep[m] = 1; st.push([i, m], [m, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}
// one stretch by a router: [[lat, lng]] and km, null if none, or one far longer than the straight
// line (round a shut border, to a far track), or shorter (a track of its own by a place)
async function mpTripRouteStretch(kind, a, b) {
  try {
    let pts, km;
    if (kind === 'rail') {
      const j = await (await fetch(`https://routing.openrailrouting.org/route?point=${a.lat},${a.lng}&point=${b.lat},${b.lng}&profile=all_tracks&points_encoded=false`)).json();
      if (!j.paths?.[0]) return null;
      pts = j.paths[0].points.coordinates.map(c => [c[1], c[0]]); km = j.paths[0].distance / 1000;
    } else {
      const j = await (await fetch(`https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`)).json();
      if (j.code !== 'Ok' || !j.routes?.[0]) return null;
      pts = j.routes[0].geometry.coordinates.map(c => [c[1], c[0]]); km = j.routes[0].distance / 1000;
    }
    const d = mpTripKm(a, b);
    return km <= d * 1.6 + 40 && km >= d * 0.9 ? { pts, km } : null;
  } catch { return null; }
}
// a whole way, stretch by stretch between the points it runs through: a train's by the rails, else
// the roads; a stretch neither found the straight line
async function mpTripRouteWay(kind, ps) {
  const out = [], src = [];
  let km = 0;
  for (let i = 1; i < ps.length; i++) {
    let s = kind === 'rail' ? await mpTripRouteStretch('rail', ps[i - 1], ps[i]) : null;
    if (s) src.push('rail');
    else if ((s = await mpTripRouteStretch('road', ps[i - 1], ps[i]))) src.push('road');
    else { s = { pts: mpTripGroundPoints(ps[i - 1], ps[i]), km: mpTripKm(ps[i - 1], ps[i]) }; src.push('line'); }
    out.push(...(out.length ? s.pts.slice(1) : s.pts));
    km += s.km;
  }
  if (src.every(x => x === 'line')) return { path: null, km: null, source: 'none' };
  return { path: mpTripPolyline(mpTripSimplify(out)), km, source: src.join('+') };
}
// the ways drawn not yet asked: one at a time, a second apart (the routers are free ones), each kept
// in ground_routes and the lines drawn again; stopped where the table won't take one
let mpTripsGroundAsking = false;
async function mpTripsGroundAsk(ground, redraw) {
  const gr = mpTripsData?.groundRoutes;
  if (!gr || gr.off || mpTripsGroundAsking || mpTripsPublic) return;
  const todo = new Map();
  for (const x of ground) {
    const k = mpTripGroundKey(x);
    if (k && !todo.has(k.key) && !mpTripGroundFind(x, gr.rows)) todo.set(k.key, { ...k, x });
  }
  if (!todo.size) return;
  mpTripsGroundAsking = true;
  try {
    let n = 0;
    for (const { key, back, kind, x } of todo.values()) {
      const ps = [x.from, ...mpTripVia(x), x.to];
      const w = await mpTripRouteWay(kind, back ? ps.reverse() : ps);
      const { error } = await sb.from('ground_routes').upsert({ key, ...w });
      if (error) { gr.off = true; break; }
      gr.rows.set(key, w);
      if (++n % 5 === 0) redraw();
      await new Promise(f => setTimeout(f, 1000));
    }
    redraw();
  } finally { mpTripsGroundAsking = false; }
}
// a way's points to draw and km: the kept path, its ends the places' own, else the straight line
// (through the points it runs through)
// the way kept for a way drawn: its own, or one of its kind with the same points through no more than
// 15 km off each (Belgrade the city and Belgrade on the way to Podgorica, 3 km apart: one line, not
// two) -- the best of them: by the rails before the roads, the roads before none found.
// back: the path kept is the other way's
const MP_TRIP_GROUND_SAME_KM = 15;
const mpTripGroundKeyParts = new Map();  // a key: [kind, [{lat, lng}]], read once
function mpTripGroundFind(x, rows) {
  const k = mpTripGroundKey(x);
  if (!k || !rows) return null;
  const ps = [x.from, ...mpTripVia(x), x.to];
  const score = w => (w.path ? 10 : 0) + (w.source || '').split('+').filter(s => s === 'rail').length / Math.max(1, ps.length - 1);
  let best = rows.has(k.key) ? { w: rows.get(k.key), back: k.back } : null;
  for (const [key, w] of rows) {
    if (key === k.key || (best && score(w) <= score(best.w))) continue;
    if (!mpTripGroundKeyParts.has(key)) {
      const [kind, ...qs] = key.split('|');
      mpTripGroundKeyParts.set(key, [kind, qs.map(t => { const [lat, lng] = t.split(',').map(Number); return { lat, lng }; })]);
    }
    const [kind, q] = mpTripGroundKeyParts.get(key);
    if (kind !== k.kind || q.length !== ps.length) continue;
    const same = (a, b) => a.every((p, i) => mpTripKm(p, b[i]) < MP_TRIP_GROUND_SAME_KM);
    if (same(ps, q)) best = { w, back: false };
    else if (same([...ps].reverse(), q)) best = { w, back: true };
  }
  return best;
}
function mpTripGroundLine(x, rows) {
  const f = mpTripGroundFind(x, rows), w = f?.w;
  if (w?.path) {
    const p = mpTripUnpolyline(w.path);
    if (f.back) p.reverse();
    return { pts: [[x.from.lat, x.from.lng], ...p, [x.to.lat, x.to.lng]], km: Math.max(1, w.km) };
  }
  const ps = [x.from, ...mpTripVia(x), x.to];
  let pts = [], km = 0;
  for (let i = 1; i < ps.length; i++) {
    pts.push(...mpTripGroundPoints(ps[i - 1], ps[i]).slice(i > 1 ? 1 : 0));
    km += mpTripKm(ps[i - 1], ps[i]);
  }
  return { pts, km: Math.max(1, km) };
}
function mpTripGroundPoints(a, b) {
  const r = Math.PI / 180, v = p => [Math.cos(p.lat * r) * Math.cos(p.lng * r), Math.cos(p.lat * r) * Math.sin(p.lng * r), Math.sin(p.lat * r)];
  const [x, y] = [v(a), v(b)], w = Math.acos(Math.min(1, x[0] * y[0] + x[1] * y[1] + x[2] * y[2]));
  const k = Math.max(2, Math.ceil(w / r / 0.5));
  return Array.from({ length: k + 1 }, (_, i) => {
    if (w < 1e-9) return [a.lat, a.lng];
    const f = i / k, s1 = Math.sin((1 - f) * w) / Math.sin(w), s2 = Math.sin(f * w) / Math.sin(w);
    const p = [0, 1, 2].map(j => s1 * x[j] + s2 * y[j]);
    return [Math.atan2(p[2], Math.hypot(p[0], p[1])) / r, Math.atan2(p[1], p[0]) / r];
  });
}
// each way its look: the plane an arc in the air, the rest lines on the ground, each its colour and
// dash and gap, km (the same on a short way as on a long one): the train near solid, the bus dashed,
// the car long dashes, the ferry dots
const MP_TRIP_ROUTE_LOOK = { train: ['#f59e0b', 60, 10], bus: ['#34d399', 22, 18], car: ['#f472b6', 50, 25],
  ship: ['#38bdf8', 5, 12], boat: ['#38bdf8', 5, 12] };
MP_TRIP_ROUTE_LOOK.ferry = MP_TRIP_ROUTE_LOOK.ship;  // (a ticket's mode, the trips' is ship)
const MP_TRIP_ROUTE_ANY = ['#9ca3af', 20, 20];
// the globe shared by a link (share.html): the routes always on, no trip to open, no money anywhere
let mpTripsPublic = false;
const mpTripsRoutesOn = () => { try { return mpTripsPublic || localStorage.getItem('mp_trips_routes') === '1'; } catch { return mpTripsPublic; } };
const mpTripsRoutesMode = () => {
  let m;
  try { m = localStorage.getItem('mp_trips_routes_mode') || 'all'; } catch { m = 'all'; }
  return mpTripsPublic && m === 'trip' ? 'all' : m;
};
const mpTripsRoutesYear = () => { try { return localStorage.getItem('mp_trips_routes_year') || ''; } catch { return ''; } };
const mpTripsByCity = () => { try { return localStorage.getItem('mp_trips_by_city') === '1'; } catch { return false; } };

function mpTripsPrepaidOn() {
  try { return localStorage.getItem('mp_trips_prepaid') !== '0'; } catch { return true; }
}
function mpTripPrepaid(r) {
  return r.external_source === 'mobile_balance' || r.external_source === 'transit_card';
}
function mpTripExpenseLists(rows, includePrepaid, isOut, asTravel) {
  const counted = [], off = [];
  for (const r of rows) {
    if (isOut(r)) off.push(r);
    else if (!includePrepaid && mpTripPrepaid(r)) off.push(asTravel(r));
    else counted.push(asTravel(r));
  }
  return { rows: counted, off };
}

let mpTripsClock = 'local';
try { mpTripsClock = localStorage.getItem('mp_trips_clock') === 'utc' ? 'utc' : 'local'; } catch { /* private mode */ }

// Ride timestamps encode the pickup's local clock. A payment can happen on
// another day, so its bank time and manual overrides must not replace pickup.
function mpTripRowTime(row, data, mode) {
  const { timeRefs: refs, rideOf } = data;
  const src = row.external_source, xid = row.external_id, key = src + '|' + xid;
  const ride = mpRideTime(rideOf.get(key));
  const manual = refs.timeOf.get(key);
  const paid = row.paid_at?.slice(11, 16);
  const r = { src, xid, day: row.day, description: row.description, ts: row.paid_at, at: paid === '00:00' ? '' : paid };
  const pickupZone = mpExpenseRideZone(r);
  const ms = ride ? mpExpenseLocalInstant(Date.parse(ride.ts), refs, pickupZone) : mpExpenseInstant(r, refs);
  const timed = Number.isFinite(ms);
  const order = timed ? ms : Date.parse(row.day + 'T00:00:00Z');
  const approx = ride ? ride.approx : manual?.authorized_approx && ms !== refs.revolutTime.get(xid);
  const show = (day, at, zone, suffix = '') => ({ order, html: day + ' <span class="muted" title="'
    + (ride ? 'Departure · ' : 'Payment · ') + zone + '">' + (approx ? '~' : '') + at + suffix + '</span>' });
  if (!timed) {
    if (ride && mode === 'local') return show(ride.ts.slice(0, 10), ride.at, 'Local');
    return { order, html: row.day };
  }
  const local = mode === 'local';
  const zone = local && (pickupZone || mpExpenseLocation(ms, refs) || mpExpenseMerchantZone(r)) || 'UTC';
  const wall = mpExpenseWall(ms, zone);
  return show(wall.day, wall.at, zone, local && zone === 'UTC' ? ' UTC' : '');
}

function mpDrawTrips() {
  // the globe stays across draws (dragged round, it keeps its turn); the list by it is drawn anew
  if (!document.getElementById('mp_trips_list')) {
    document.getElementById('mp_trips_panel').innerHTML = '<div class="mp-trips"><div id="mp_trips_list"></div><div id="mp_trips_map"></div></div>';
  }
  const el = document.getElementById('mp_trips_list');
  const { trips, spend, firstDay } = mpTripsData;
  // no expense data: before the records, or none on the trip's days (Hong Kong 2024, paid in cash)
  const noData = t => !firstDay || t.end_day < firstDay || !((spend.get(t.parent ?? t.id) || []).length || employerIn(t).length);
  // not all its cash written down: the sums are a floor
  // not all the cash recorded -- ticked in Edit, or so little paid there a day that the rest was
  // cash (Hong Kong, $5 in two days): the sums are floors ("$5+", "$2+/day")
  // ... and dim: not an exact sum
  const dim = x => (x.partial ? ';color:#8b949e' : '');
  const plus = x => (x.partial ? '<span title="Not all the spending is recorded: it was more">+</span>' : '');
  // a trip's visas left out, when ticked in it: its sums, its year's, its pie and list without them
  const leftOut = new Map(MP_TRIP_LEAVE_OUT.map(([cat, key]) => [cat, mpTripsLeftOut(key)]));
  const isOut = (t, r) => !!leftOut.get(r.category)?.has(t.id);
  // a trip's sums in its own money, when so (whole: no cents), at its rate; in dollars without one
  const inLocal = mpTripsInLocal();
  const money = (x, usd) => {
    const l = inLocal && x.f.local;
    if (!l || !x.f.usd) return mpTripUsd(usd);
    return mpExpAmount(Math.round(usd * l.amount / x.f.usd), l.ccy).replace(/\.00(?=\D*$)/, '');
  };
  const asTravel = (r, t) => (mpTripIsWay(r, t, mpTripsData.ticketsOf?.has(`${r.external_source}|${r.external_id}`)) ? { ...r, category: MP_TRIP_WAY } : MP_TRIP_AS_HOME[r.category] ? { ...r, category: MP_TRIP_AS_HOME[r.category] } : r);
  // what the employer paid: a ticket the way there and back's, a ride the taxis'; counted in when ticked in the trip
  const employer = t => mpTripsData.employer?.get(t.parent ?? t.id) || [];
  const withEmployer = mpTripsLeftOut(MP_TRIP_EMPLOYER_KEY);
  const employerCat = r => (mpTripsData.ticketsOf?.has(`${r.external_source}|${r.external_id}`) ? MP_TRIP_WAY : 'Taxi');
  const employerIn = t => (withEmployer.has(t.parent ?? t.id) ? employer(t).map(r => ({ ...r, category: employerCat(r), byEmployer: true })) : []);
  const employerOut = t => (withEmployer.has(t.parent ?? t.id) ? [] : employer(t));
  const excludedVisits = t => [...employerOut(t), ...(mpTripsData.visits?.get(t.id) || [])];
  // (off: the visas left out and what the employer paid, not counted in -- still listed, dimmed)
  const includePrepaid = mpTripsPrepaidOn();
  const tripsShown = trips.filter(t => !t.hidden).map(t => {
    const { rows, off } = mpTripExpenseLists(spend.get(t.id) || [], includePrepaid, r => isOut(t, r), r => asTravel(r, t));
    return { t, rows: [...rows, ...employerIn(t)], off: [...off, ...excludedVisits(t)] };
  })
    .map(x => ({ ...x, f: mpTripFigures(x.t, x.rows, mpTripsWithin(x.t, trips)) }))
    .map(x => {
      const few = !noData(x.t) ? x.t.unrecorded || '' : '';
      return { ...x, few, partial: !!x.t.spend_partial || !!few };
    })
    .sort((a, b) => (a.t.start_day < b.t.start_day ? 1 : -1));
  // by city, when so: a trip with its cities known shows as them, each its days and expenses; the
  // trip's own marks (not all recorded) on each
  const byCity = mpTripsByCity();
  const citiesOf = new Map();
  for (const c of mpTripsData.cities || []) {
    if (!citiesOf.has(c.trip_id)) citiesOf.set(c.trip_id, []);
    citiesOf.get(c.trip_id).push(c);
  }
  // a trip in the country lived in then (Kazan from Nizhny, Limassol from Nicosia) isn't a journey:
  // by country it's left out, by city only its cities count; the north of Cyprus is one all the same
  const domestic = t => t.country && t.country === mpTripHomeOn(mpTripsData.periods, t.start_day) && !/northern cyprus/i.test(t.title);
  const shown = !byCity ? tripsShown.filter(x => !domestic(x.t)) : tripsShown.flatMap(x => {
    const cs = citiesOf.get(x.t.id);
    if (!cs?.length) return [x];
    const free = mpTripCitySplit(x.t, [...excludedVisits(x.t), ...x.off.filter(mpTripPrepaid)], cs, mpTripsData.rideOf);
    return mpTripCitySplit(x.t, x.rows, cs, mpTripsData.rideOf).map(({ stay, rows }, i) => {
      const t = { id: `c${stay.id}`, parent: x.t.id, title: stay.city, country: stay.country || x.t.country, start_day: stay.start_day, end_day: stay.end_day,
        note: stay.note, transport: stay.transport ?? (cs.length === 1 ? x.t.transport : []), spend_partial: x.t.spend_partial, lat: stay.lat, lng: stay.lng };
      const inner = cs.filter(o => o !== stay && o.start_day >= stay.start_day && o.end_day <= stay.end_day && (o.start_day > stay.start_day || o.end_day < stay.end_day));
      return { t, rows, off: free[i].rows, f: mpTripFigures(t, rows, inner), few: false, partial: x.partial };
    });
    // all the cities by their days, not trip by trip (the Vatican, a trip of its own on 29 Sep, between
    // Florence and Rome): the latest first; begun the same day, the one ending later higher (Strasbourg
    // on the way, then Paris), then by the order put in, the later one higher (Yaroslavl, then Moscow)
  }).sort((a, b) => (a.t.start_day !== b.t.start_day ? (a.t.start_day < b.t.start_day ? 1 : -1)
    : a.t.end_day !== b.t.end_day ? (a.t.end_day < b.t.end_day ? 1 : -1)
    : Number(String(b.t.id).replace('c', '')) - Number(String(a.t.id).replace('c', ''))));
  const years = new Map();
  // a trip over New Year (Georgia, 30 Dec 2023 - 10 Feb 2024) is in both years; a year's sum takes
  // of it what was paid on its days there (a ticket bought before the trip: the first year's)
  const yearsOf = t => {
    const out = [];
    for (let y = Number(t.start_day.slice(0, 4)); y <= Number(t.end_day.slice(0, 4)); y++) out.push(String(y));
    return out;
  };
  const partIn = (x, y) => {
    if (yearsOf(x.t).length === 1) return x.f.usd;
    const yearOfRow = r => (r.day < x.t.start_day ? x.t.start_day : r.day > x.t.end_day ? x.t.end_day : r.day).slice(0, 4);
    const all = x.rows.reduce((s, r) => s + (Number(r.usd) || 0), 0);
    const here = x.rows.filter(r => yearOfRow(r) === y).reduce((s, r) => s + (Number(r.usd) || 0), 0);
    return all ? (x.f.usd * here) / all : 0;
  };
  // ... but listed once, under the year it begins (Russia 29 Dec - 11 Jan under the first year, by
  // the UK trip before it): one trip not cut in two by a year's line; the next year's sum still has its part
  const listed = new Map();
  for (const x of shown) {
    for (const y of yearsOf(x.t)) {
      if (!years.has(y)) years.set(y, []);
      years.get(y).push(x);
    }
    const y0 = yearsOf(x.t)[0];
    if (!listed.has(y0)) listed.set(y0, []);
    listed.get(y0).push(x);
  }
  // countries: those of the trips and those lived in, the UN's members and the Vatican only
  const countries = new Set([...tripsShown.flatMap(x => mpTripGlobeCodes(x.t)), ...mpTripsLived(mpTripsData?.periods)]
    .filter(c => MP_TRIP_COUNTED.has(c)));
  const thisYearNow = new Date().toISOString().slice(0, 4);
  const thisYear = years.get(thisYearNow) || [];
  const listHidden = mpTripsListHidden();
  // an open trip's map: its places, its rides, its tickets by land; null with none of them
  const mapOf = new Map();
  const mapData = x => {
    const key = r => `${r.external_source}|${r.external_id}`, spots = [], rides = [], ways = new Map();
    for (const row of [...x.rows, ...x.off]) {
      const k = key(row), legs = mpTripsData.rideOf?.get(k), p = mpTripsData.spotOf?.get(k);
      if (legs) rides.push({ legs, row, country: mpTripsData.receiptOf?.get(k)?.country || p?.country });
      else if (p) spots.push({ p, icon: mpTripMeta(row.category || '').icon, row });
      for (const l of (row.category !== 'Mistakes' && mpTripsData.ticketsOf?.get(k)) || []) {
        const ends = l.mode !== 'plane' && mpTripLegPoints(l);
        if (!ends) continue;
        ways.set(mpTripLegKey(l), { pts: mpTripTicketLine(l, ends, mpTripsData.groundRoutes?.rows),
          colour: (MP_TRIP_ROUTE_LOOK[l.mode] || MP_TRIP_ROUTE_ANY)[0], what: `${MP_TRIP_RIDE_ICON[l.mode] || ''} ${ends.from.name} → ${ends.to.name}`,
          from: l.from_place || ends.from.name, to: l.to_place || ends.to.name, row: { ...row, day: l.day } });
      }
    }
    const d = mpTripMapData(x.t.country, spots, rides, [...ways.values()]);
    return d.fit.length ? d : null;
  };
  const soFarIds = mpTripsLeftOut(MP_TRIP_SO_FAR_KEY);
  const detail = x0 => {
    // a trip still going, ticked: its pie as spent so far, the visa, flights, hotels by the days gone by
    const soFar = x0.f.soFar && soFarIds.has(x0.t.parent ?? x0.t.id);
    const x = soFar ? { ...x0, f: { ...x0.f, ...x0.f.soFar } } : x0;
    const total = x.f.usd || 1;
    const map = mapData(x0);
    if (map) mapOf.set(String(x.t.id), { t: x.t, map });
    const times = new Map();
    const when = r => {
      if (!times.has(r)) times.set(r, mpTripRowTime(r, mpTripsData, mpTripsClock));
      return times.get(r);
    };
    const byDay = (a, b) => when(b).order - when(a).order;
    // a ticket's legs (travel_legs), listed as a ride's are
    const tkey = r => `${r.external_source}|${r.external_id}`;
    const tickets = r => (r.category === 'Mistakes' ? null : mpTripsData.ticketsOf?.get(tkey(r)));
    // ... a hotel onto its stay (hotel_stays)
    const hotels = r => mpTripsData.staysOf?.get(tkey(r));
    const opens = r => hotels(r);
    const tmark = r => (opens(r) ? ` <span title="The booking">${mpTripsOpenTickets.has(tkey(r)) ? '▾' : '▸'}🏨</span>` : '');
    const trow = (r, cols, hide) => (opens(r) && mpTripsOpenTickets.has(tkey(r))
      ? `<tr${hide}><td colspan="${cols}" style="text-align:left;padding-left:28px">${mpTripStaysHtml(hotels(r))}</td></tr>` : '');
    // a ride's legs, a click opens them on the map; its note says the same in words
    const ride = r => mpTripsData.rideOf?.get(tkey(r));
    // where it was paid, its coordinates known, no ride or ticket of its own: a click opens the map
    const spot = r => {
      const p = !ride(r) && !tickets(r) && mpTripsData.spotOf?.get(tkey(r));
      const link = p ? `<div><a href="#" data-spot="${mpEscapeHtml(tkey(r))}" data-day="${mpEscapeHtml(r.day)}" title="Show on the map" style="color:#58a6ff;text-decoration:none">📍 ${mpEscapeHtml(mpPlaceName(p))}</a></div>` : '';
      const stays = hotels(r);
      if (!stays?.length) return link;
      if (p && stays.length === 1) return link + mpTripStayAddress(stays[0]);
      return link + stays.map(h => `<div>${mpEscapeHtml(h.name)}</div>${mpTripStayAddress(h)}`).join('');
    };
    const nights = r => { const d = mpTripStayDates(hotels(r)); return d ? ` <span class="muted" title="Check-in - check-out">· ${d}</span>` : ''; };
    const what = r => `${mpEscapeHtml(mpShortDesc(r.description || ''))}${nights(r)}${r.part ? ` <span class="muted">· ${r.part} of ${r.partOf || 'the visa'}</span>` : r.share ? ` <span class="muted">· 1/${r.share} of ${r.shareOf || 'the visa'}</span>` : ''}${ride(r) ? mpRideHtml(ride(r), r.external_source, r.external_id) : r.note ? ` <span class="muted">· ${mpEscapeHtml(r.note)}</span>` : ''}${r.category === MP_TRIP_EMPLOYER || r.byEmployer ? ' <span class="muted">· paid by employer</span>' : ''}`;
    // its receipt, as in Expenses: "🧾 2 items", a click opens it
    const bill = r => (mpTripsData.receiptOf?.has(tkey(r)) ? ` <span data-trip-receipt="${mpEscapeHtml(tkey(r))}" title="Click to see the receipt" style="cursor:pointer;color:#58a6ff;white-space:nowrap">${mpItemsHtml(mpTripsData.receiptOf.get(tkey(r)))}</span>` : '');
    // an expense's row
    const row = (r, kind = '', total) => `<tr class="${kind}"${opens(r) ? ` data-ticket="${mpEscapeHtml(tkey(r))}" style="cursor:pointer"` : ''}${x.off.includes(r) ? ` style="opacity:0.4" title="${r.repaid ? 'Fully reimbursed' : r.category === MP_TRIP_EMPLOYER ? MP_TRIP_EMPLOYER : 'Left out of the sums'}"` : ''}>
      <td style="white-space:nowrap">${when(r).html}</td>
      <td style="text-align:left">${kind === 'ride-tip' ? `<span title="${mpEscapeHtml(r.description)}">↳ Tip</span>` : what(r)}${mpRideTotal(total)}${tmark(r)}${tickets(r) ? mpTripTicketsHtml(tickets(r)) : ''}${spot(r)}${bill(r)}</td><td style="text-align:center;font-size:1.2rem" title="${mpEscapeHtml(mpTripCatName(r.category || ''))}">${r.category ? mpTripMeta(r.category).icon : ''}</td>
      <td>${mpExpAmount(Number(r.amount), r.currency)}</td><td>${mpTripUsd(Number(r.usd) || 0)}</td></tr>${trow(r, 5, '')}`;
    const head = '<thead><tr><th>Date</th><th style="text-align:left">Description</th><th></th><th>Amount</th><th>USD</th></tr></thead>';
    // the pie: a slice a category, picked (again: none) -- its expenses under it, else all
    const pie = () => {
      const grouped = mpTripsGrouped();
      const ordered = mpTripCatsInOrder(x.f.byCat), inOrder = grouped ? mpTripCatsGrouped(ordered) : ordered;
      const catOf = c => (grouped ? mpTripGroupOf(c) : c);
      const metaOf = c => (grouped && MP_EXP_GROUP_META[c]) || mpTripMeta(c);
      const picked = inOrder.some(c => c.category === mpTripsPieCat) ? mpTripsPieCat : null;
      const R = 70, C = 2 * Math.PI * R;
      let from = 0;
      const slices = inOrder.map(c => {
        const f = c.usd / total, m = metaOf(c.category), on = c.category === picked;
        const arc = `<circle cx="100" cy="100" r="${R}" fill="none" stroke="${m.color}" stroke-width="${on ? 46 : 34}"
          stroke-dasharray="${Math.max(0, f * C - (inOrder.length > 1 ? 1 : 0))} ${C}" stroke-dashoffset="${-from * C}" transform="rotate(-90 100 100)"
          style="cursor:pointer;opacity:${picked && !on ? 0.45 : 1}" data-pie-cat="${mpEscapeHtml(c.category)}"><title>${mpEscapeHtml(mpTripCatName(c.category))} · ${mpTripUsd(c.usd)} · ${Math.round(f * 100)}%</title></circle>`;
        from += f;
        return arc;
      }).join('');
      // a day, beside each sum and under the pie's; none for a trip known by its months
      const aDay = n => (x.f.days ? `<span class="muted" style="width:72px;text-align:right;font-variant-numeric:tabular-nums">${n == null ? '' : `${mpTripUsd(n)}/day`}</span>` : '');
      const legend = inOrder.map(c => `<div data-pie-cat="${mpEscapeHtml(c.category)}" style="cursor:pointer;display:flex;gap:8px;align-items:center;padding:2px 6px;border-radius:4px;${c.category === picked ? 'background:#21262d;' : ''}opacity:${picked && c.category !== picked ? 0.55 : 1}">
        <span style="width:10px;height:10px;border-radius:2px;background:${metaOf(c.category).color}"></span>${metaOf(c.category).icon} ${mpEscapeHtml(mpTripCatName(c.category))}
        <b style="margin-left:auto;padding-left:16px;text-align:right;font-variant-numeric:tabular-nums">${mpTripUsd(c.usd)}</b>${aDay(c.perDay)}
        <span class="muted" style="width:48px;text-align:right;font-variant-numeric:tabular-nums">${Math.round((c.usd / total) * 100)}%</span></div>`).join('')
        + MP_TRIP_LEAVE_OUT.map(([cat]) => x.off.filter(r => r.category === cat)).filter(rs => rs.length).map(rs => `<div style="display:flex;gap:8px;align-items:center;padding:2px 6px;opacity:0.4" title="Left out of the sums">
        <span style="width:10px;height:10px;border-radius:2px;background:${mpTripMeta(rs[0].category).color}"></span>${mpTripMeta(rs[0].category).icon} ${mpEscapeHtml(mpTripCatName(rs[0].category))}
        <b style="margin-left:auto;padding-left:16px;text-align:right;font-variant-numeric:tabular-nums">${mpTripUsd(rs.reduce((n, r) => n + (Number(r.usd) || 0), 0))}</b>${aDay(null)}
        <span class="muted" style="width:48px"></span></div>`).join('');
      // (what the employer paid, not counted in, under its slice too, dimmed)
      const under = r => (r.repaid || mpTripPrepaid(r)) ? catOf(r.category) === picked : r.category === MP_TRIP_EMPLOYER && catOf(employerCat(r)) === picked;
      const rs = [...x.rows, ...(picked ? x.off.filter(under) : x.off)].filter(r => !picked || catOf(r.category) === picked || under(r)).sort(byDay);
      // all of them hidden, when so; a slice picked shows its own anyway
      const shut = listHidden && !picked;
      return `<div style="display:flex;gap:24px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
        <svg viewBox="0 0 200 200" width="220" height="220">${slices}
          <text x="100" y="96" text-anchor="middle" fill="#e6edf3" font-size="18" font-weight="600">${mpTripUsd(picked ? inOrder.find(c => c.category === picked).usd : x.f.usd)}</text>
          <text x="100" y="116" text-anchor="middle" fill="#8b949e" font-size="11">${mpEscapeHtml(picked ? mpTripCatName(picked) : 'all')}</text>
          ${x.f.days ? `<text x="100" y="132" text-anchor="middle" fill="#8b949e" font-size="11">${mpTripUsd(picked ? inOrder.find(c => c.category === picked).perDay : x.f.perDay)}/day</text>` : ''}</svg>
        <div style="flex:1;min-width:260px">${legend}</div></div>
        ${picked ? '' : `<div data-trips-list style="cursor:pointer;color:#8b949e;margin:4px 0 6px">${shut ? '▸' : '▾'} ${rs.length} expense${rs.length === 1 ? '' : 's'}</div>`}
        ${shut ? '' : `<table class="data-table">${head}<tbody>${mpRidePaymentRows(rs, mpTripsData.chainOf, mpTripsData.rideOf, row)}</tbody></table>`}`;
    };
    return `<tr class="trip-detail"><td colspan="6" style="text-align:left;background:#0d1117">
      <div style="display:flex;gap:24px;align-items:baseline;flex-wrap:wrap;margin:6px 0 10px">
        ${x.t.spend_partial ? '<span style="color:#d29922">Not all is recorded (cash, a card with no statements): it was more</span>'
          : x.few ? `<span style="color:#d29922">Not all is recorded: ${mpEscapeHtml(x.few)}</span>` : ''}
        <span style="color:#8b949e">${x.t.note ? mpEscapeHtml(x.t.note) : ''}</span>
        <span style="margin-left:auto;display:flex;gap:16px;align-items:center">
          ${MP_TRIP_LEAVE_OUT.filter(([cat]) => (spend.get(x.t.parent ?? x.t.id) || []).some(r => r.category === cat)).map(([cat, , words]) =>
            `<label style="cursor:pointer"><input type="checkbox" data-trip-leave-out="${cat}" data-trip-id="${x.t.parent ?? x.t.id}"${leftOut.get(cat).has(x.t.parent ?? x.t.id) ? ' checked' : ''}> ${words}</label>`).join('')}
          ${employer(x.t).length ? `<label style="cursor:pointer" title="Count what the employer paid in this trip's sums"><input type="checkbox" data-trip-employer="${x.t.parent ?? x.t.id}"${withEmployer.has(x.t.parent ?? x.t.id) ? ' checked' : ''}> With paid by employer</label>` : ''}
          ${x0.f.soFar ? `<label style="cursor:pointer" title="The visa, flights, hotels and eSIM by the days gone by"><input type="checkbox" data-trip-so-far="${x.t.parent ?? x.t.id}"${soFar ? ' checked' : ''}> ${x.f.days} day${x.f.days === 1 ? "" : "s"} so far</label>` : ''}
          ${x.rows.length ? `<label style="cursor:pointer" title="The shades of one colour as one: food, transport, travel, fun, shopping"><input type="checkbox" data-trips-grouped${mpTripsGrouped() ? ' checked' : ''}> by group</label>` : ''}
          ${map ? `<button class="btn" data-trip-map="${x.t.id}" title="All its places and routes on one map">Map</button>` : ''}
          <button class="btn" data-trip-edit="${x.t.parent ?? x.t.id}">Edit</button></span>
      </div>
      ${!x.rows.length && x.off.some(mpTripPrepaid) ? `<table class="data-table">${head}<tbody>${x.off.slice().sort(byDay).map(r => row(r)).join('')}</tbody></table>`
        : !x.rows.length ? `<table class="data-table"><tr><td>${x.t.end_day < firstDay ? `No expense data: the records start ${firstDay}` : 'No expense data for these days'}</td></tr></table>`
        : pie()}
    </td></tr>`;
  };
  // a journey: trips (or cities) one running into the next, a day apart at most (London, then New
  // York; Minsk, then Moscow on the way home); one of two or more marked by a faint bar on its left
  const journeyBar = (() => {
    // over all the years at once (New Year in Nizhny, 31 Dec - 7 Jan, is one journey in both); from
    // the earliest on, each against the latest day of the journey so far: a long one (Nizhny,
    // 31 Dec - 7 Jan) holds together all within it, whatever their order
    const all = [...new Set([...years.values()].flat())]
      .sort((p, q) => (p.t.start_day === q.t.start_day ? (p.t.end_day < q.t.end_day ? -1 : 1) : p.t.start_day < q.t.start_day ? -1 : 1));
    const of = new Map(), colour = new Map();
    let run = [], hi = 0, last = null, n = 0;
    // two such journeys one after the other told apart by the shade
    const close = () => {
      if (run.length > 1) { const c = n++ % 2 ? '#5b4a7d' : '#3a4a6b'; for (const x of run) colour.set(x, c); }
      run = [];
    };
    // the cities of one trip are one all the same, days on the train between them (Perm, then Omsk);
    // two trips in the country lived in a day apart are two, home between them (North Nicosia on the
    // 27th, Limassol on the 28th), unless their days meet; Moscow, then Minsk the next day, are one
    const home = x => x.t.country && x.t.country === mpTripHomeOn(mpTripsData.periods, x.t.start_day);
    for (const x of all) {
      const step = home(x) && last && home(last) ? 0 : 1;
      if (run.length && mpTripNum(x.t.start_day) > hi + step && !(x.t.parent != null && run.some(r => r.t.parent === x.t.parent))) close();
      if (!run.length || mpTripNum(x.t.end_day) >= hi) last = x;
      hi = run.length ? Math.max(hi, mpTripNum(x.t.end_day)) : mpTripNum(x.t.end_day);
      run.push(x);
      of.set(x, run[0]);
    }
    close();
    // a gap between two journeys in a year's list, a lone trip's too (Limassol - Platres, then the UK
    // a day later; Ayia Napa, then Limassol on the 17th)
    return xs => {
      const bar = new Map(xs.filter(x => colour.has(x)).map(x => [x, colour.get(x)]));
      bar.gap = new Set(xs.filter((x, i) => i && of.get(x) !== of.get(xs[i - 1])));
      return bar;
    };
  })();
  // where one lived when each trip began, a thin strip on the left (the user, 29.12.2026): the flag on
  // the first row of a run (and of a year), a line down the rest; the city on hover
  const livedOf = x => mpTripLivedAt(mpTripsData.periods, x.t.start_day);
  const livedKey = x => { const h = livedOf(x); return h ? `${h.c}|${h.city}` : ''; };
  const livedLine = 'background:linear-gradient(#30363d,#30363d) center/2px 100% no-repeat;';
  const livedCell = (xs, i) => {
    const h = livedOf(xs[i]), on = i && livedKey(xs[i]) === livedKey(xs[i - 1]);
    return `<td title="Lived then: ${h ? `${mpTripFlag(h.c)} ${mpEscapeHtml(h.city)}` : 'between homes'}" style="padding:0 3px;text-align:center;${h && on ? livedLine : ''}">${h && !on ? mpTripFlag(h.c) : ''}</td>`;
  };
  const yearHtml = [...years].sort((a, b) => b[0] - a[0]).map(([y, inYear]) => { const xs = listed.get(y) || [], bar = journeyBar(xs); return `
    <tr><th colspan="4" style="text-align:left;font-size:0.95rem">${y}</th><th colspan="2">${inYear.every(x => noData(x.t)) ? '<span style="color:#8b949e;font-weight:normal">no data</span>' : mpTripUsd(inYear.reduce((s, x) => s + partIn(x, y), 0))}</th></tr>
    ${xs.map((x, i) => `${bar.gap.has(x) ? `<tr><td style="height:10px;padding:0;border:0;${livedOf(x) && livedKey(x) === livedKey(xs[i - 1]) ? livedLine : ''}"></td><td colspan="4" style="padding:0;border:0"></td><td style="padding:0;border:0"></td></tr>` : ''}<tr data-trip="${x.t.id}" data-year="${y}" style="cursor:pointer">
      ${livedCell(xs, i)}<td style="text-align:left${bar.get(x) ? `;box-shadow:inset 3px 0 ${bar.get(x)}` : ''}">${mpTripFlags(x.t)} <b>${mpEscapeHtml(x.t.title)}</b></td>
      <td>${mpTripTransport(x.t)} ${mpTripDates(x.t)}</td><td class="muted">${x.f.days ? `${x.f.days}${x.f.of ? ` of ${x.f.of}` : ''} d` : ''}</td>
      <td>${noData(x.t) ? '<span style="color:#8b949e;font-weight:normal">no data</span>' : `<b style="${dim(x)}">${money(x, x.f.usd)}${plus(x)}</b>`}</td><td style="${dim(x)}">${x.f.days && !noData(x.t) ? `${money(x, x.f.perDay)}${plus(x)}/day` : ''}</td></tr>
      ${mpTripsOpen === x.t.id ? detail(x) : ''}`).join('')}`; }).join('');
  const hidden = trips.filter(t => t.hidden).length;
  // the routes on the globe, when ticked: all, a year's (picked) or the trip opened
  const routesOn = mpTripsRoutesOn(), routesMode = mpTripsRoutesMode();
  const routeYears = [...years.keys()].sort((a, b) => b - a);
  const routeYear = routeYears.includes(mpTripsRoutesYear()) ? mpTripsRoutesYear() : routeYears[0];
  const left = spend.visasLeft || [];
  const leftNote = left.length ? ` Visas with no trip: ${mpTripUsd(left.reduce((s, r) => s + (Number(r.usd) || 0), 0))} (${[...new Set(left.map(r => r.day.slice(0, 7)))].join(', ')}).` : '';
  el.innerHTML = `
    <div class="mp-trips-controls"><div style="display:flex;gap:28px;align-items:baseline;flex-wrap:wrap">
      <span><b style="font-size:1.4rem">${tripsShown.length}</b> trips</span>
      ${byCity ? `<span><b style="font-size:1.4rem">${new Set((mpTripsData.cities || []).map(c => `${c.country}|${c.city}`)).size}</b> cities</span>` : ''}
      <span><b style="font-size:1.4rem">${countries.size}</b> countries</span>
      <span>this year <b style="font-size:1.4rem">${mpTripUsd(thisYear.reduce((s, x) => s + partIn(x, thisYearNow), 0))}</b></span>
      <span style="margin-left:auto;display:flex;gap:16px;align-items:center;flex-wrap:wrap">
        <label title="Ride departure or payment time. Sorted by UTC.">Time <select id="mp_trips_clock">
          <option value="utc"${mpTripsClock === 'utc' ? ' selected' : ''}>UTC</option>
          <option value="local"${mpTripsClock === 'local' ? ' selected' : ''}>Local</option>
        </select></label>
        <label style="cursor:pointer"><input type="checkbox" id="mp_trips_by_city"${byCity ? ' checked' : ''}> By city</label>
        <label style="cursor:pointer"><input type="checkbox" id="mp_trips_in_local"${inLocal ? ' checked' : ''}> In local money</label>
        <label style="cursor:pointer" title="Include prepaid transit fares and mobile services in trip totals. Routes stay on the map."><input type="checkbox" id="mp_trips_prepaid"${includePrepaid ? ' checked' : ''}> Prepaid usage</label>
        <label style="cursor:pointer"><input type="checkbox" id="mp_trips_routes"${routesOn ? ' checked' : ''}> Routes</label>
        <button class="btn" id="mp_trip_add">+ Add trip</button>
        <button class="btn" id="mp_trips_share" title="A link to the globe for anyone, no money in it">Share globe</button></span>
    </div>
    ${routesOn ? `<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-top:8px">
      ${[['all', 'All'], ['year', 'A year'], ['trip', 'A trip']].map(([v, l]) => `<label style="cursor:pointer"><input type="radio" name="mp_trips_routes_mode" value="${v}"${routesMode === v ? ' checked' : ''}> ${l}</label>`).join('')}
      ${routesMode === 'year' ? `<select id="mp_trips_routes_year" style="${MP_FIELD};width:auto">${routeYears.map(y => `<option${y === routeYear ? ' selected' : ''}>${y}</option>`).join('')}</select>` : ''}
      ${routesMode === 'trip' && !mpTripsOpen ? '<span class="muted">open a trip in the list</span>' : ''}
      <span style="margin-left:auto;display:flex;gap:12px;align-items:center;flex-wrap:wrap" class="muted">
        <span><span style="display:inline-block;width:18px;border-top:2px solid rgba(255,255,255,0.8);border-radius:6px 6px 0 0;height:6px;vertical-align:middle"></span> ✈️ plane</span>
        ${['train', 'bus', 'car', 'ship'].map(m => `<span><span style="display:inline-block;width:18px;border-top:3px ${m === 'train' ? 'solid' : m === 'ship' ? 'dotted' : 'dashed'} ${MP_TRIP_ROUTE_LOOK[m][0]};vertical-align:middle"></span> ${MP_TRIP_TRANSPORT.find(x => x[0] === m)[1]} ${MP_TRIP_TRANSPORT.find(x => x[0] === m)[2].toLowerCase()}</span>`).join('')}
      </span></div>` : ''}</div>
    <p class="note">Found by the spending: rent, bills and subscriptions aren't counted, tickets bought up to ${MP_TRIP_AHEAD_DAYS} days ahead are; a visa is shared by the trips it was for.${leftNote}${hidden ? ` ${hidden} hidden.` : ''}</p>
    <table class="data-table"><thead><tr><th title="Where I lived then" style="width:1px;padding:0 3px;text-align:center">🏠</th><th style="text-align:left">Trip</th><th>Dates</th><th>Days</th><th>Spent</th><th>A day</th></tr></thead>
      <tbody>${yearHtml || '<tr><td colspan="6">No trips found yet</td></tr>'}</tbody></table>`;
  el.querySelectorAll('tr[data-trip]').forEach(tr => {
    tr.onclick = () => {
      const id = /^c/.test(tr.dataset.trip) ? tr.dataset.trip : Number(tr.dataset.trip), y = tr.dataset.year;
      const again = mpTripsOpen === id && (mpTripsOpenYear || y) === y;
      mpTripsOpen = again ? null : id;
      mpTripsOpenYear = again ? null : y;
      mpDrawTrips();
    };
  });
  el.querySelectorAll('.exp-ride').forEach(a => {
    a.onclick = e => {
      e.preventDefault();
      e.stopPropagation();
      const k = `${a.dataset.src}|${a.dataset.xid}`, legs = mpTripsData.rideOf.get(k);
      const r = [...spend.values(), ...(mpTripsData.employer?.values() || [])].flat().find(x => `${x.external_source}|${x.external_id}` === k);
      if (legs) mpOpenRide(legs, r?.day || '', Number(e.target.closest('[data-journey]')?.dataset.journey || 0));
    };
  });
  el.querySelectorAll('[data-trip-receipt]').forEach(b => {
    b.onclick = e => {
      e.stopPropagation();
      const k = b.dataset.tripReceipt, r = [...spend.values()].flat().find(x => `${x.external_source}|${x.external_id}` === k);
      if (!r) return;
      mpEditItems(r.external_source, r.external_id, { receipt: mpTripsData.receiptOf.get(k),
        r: { src: r.external_source, xid: r.external_id, day: r.day, description: r.description.replace(/ -- .*$/, ''), amt: Number(r.amount), ccy: r.currency, usd: Number(r.usd) || 0 } });
    };
  });
  el.querySelectorAll('tr[data-ticket]').forEach(tr => {
    tr.onclick = e => {
      e.stopPropagation();
      const k = tr.dataset.ticket;
      if (mpTripsOpenTickets.has(k)) mpTripsOpenTickets.delete(k); else mpTripsOpenTickets.add(k);
      mpDrawTrips();
    };
  });
  // the leg shown on the globe no longer listed (another trip opened, its ticket shut): gone from the globe
  if (mpTripsFocusLeg && !el.querySelector(`[data-leg="${CSS.escape(mpTripsFocusLeg.key)}"]`)) mpTripsFocusLeg = null;
  el.querySelectorAll('[data-leg]').forEach(b => {
    b.onclick = e => { e.preventDefault(); e.stopPropagation(); mpTripsShowLeg(b.dataset.leg); };
  });
  el.querySelectorAll('[data-spot]').forEach(a => {
    a.onclick = e => { e.preventDefault(); e.stopPropagation(); mpOpenPlace(mpTripsData.spotOf.get(a.dataset.spot), a.dataset.day); };
  });
  el.querySelectorAll('[data-trips-list]').forEach(b => {
    b.onclick = e => {
      e.stopPropagation();
      try { localStorage.setItem('mp_trips_list_hidden', mpTripsListHidden() ? '0' : '1'); } catch { /* private mode: stays as it is */ }
      mpDrawTrips();
    };
  });
  el.querySelectorAll('[data-pie-cat]').forEach(b => {
    b.onclick = e => {
      e.stopPropagation();
      mpTripsPieCat = mpTripsPieCat === b.dataset.pieCat ? null : b.dataset.pieCat;
      mpDrawTrips();
    };
  });
  el.querySelectorAll('[data-trip-map]').forEach(b => {
    b.onclick = e => {
      e.stopPropagation();
      const { t, map } = mapOf.get(b.dataset.tripMap);
      mpOpenTripMap(`${t.title || t.country} · ${t.start_day}${t.end_day === t.start_day ? '' : ` - ${t.end_day}`}`, map);
    };
  });
  el.querySelectorAll('[data-trip-edit]').forEach(b => { b.onclick = () => mpEditTrip(trips.find(t => t.id === Number(b.dataset.tripEdit))); });
  document.getElementById('mp_trip_add').onclick = () => mpEditTrip(null);
  document.getElementById('mp_trips_share').onclick = () => mpTripsShare();
  document.getElementById('mp_trips_clock').onchange = e => {
    mpTripsClock = e.target.value;
    try { localStorage.setItem('mp_trips_clock', mpTripsClock); } catch { /* private mode */ }
    mpDrawTrips();
  };
  document.getElementById('mp_trips_by_city').onchange = e => {
    try { localStorage.setItem('mp_trips_by_city', e.target.checked ? '1' : '0'); } catch { /* private mode: stays as it is */ }
    mpTripsOpen = null;
    mpDrawTrips();
  };
  document.getElementById('mp_trips_prepaid').onchange = e => {
    try { localStorage.setItem('mp_trips_prepaid', e.target.checked ? '1' : '0'); } catch { /* storage unavailable */ }
    mpDrawTrips();
  };
  document.getElementById('mp_trips_routes').onchange = e => {
    try { localStorage.setItem('mp_trips_routes', e.target.checked ? '1' : '0'); } catch { /* private mode: stays as it is */ }
    mpDrawTrips();
  };
  el.querySelectorAll('[name="mp_trips_routes_mode"]').forEach(b => {
    b.onchange = () => {
      try { localStorage.setItem('mp_trips_routes_mode', b.value); } catch { /* private mode: stays as it is */ }
      mpDrawTrips();
    };
  });
  const ry = document.getElementById('mp_trips_routes_year');
  if (ry) ry.onchange = () => {
    try { localStorage.setItem('mp_trips_routes_year', ry.value); } catch { /* private mode: stays as it is */ }
    mpDrawTrips();
  };
  document.getElementById('mp_trips_in_local').onchange = e => {
    try { localStorage.setItem('mp_trips_in_local', e.target.checked ? '1' : '0'); } catch { /* private mode: stays as it is */ }
    mpDrawTrips();
  };
  el.querySelectorAll('[data-trip-employer]').forEach(b => {
    b.onclick = e => e.stopPropagation();
    b.onchange = () => {
      const ids = mpTripsLeftOut(MP_TRIP_EMPLOYER_KEY), id = Number(b.dataset.tripEmployer);
      if (b.checked) ids.add(id); else ids.delete(id);
      try { localStorage.setItem(MP_TRIP_EMPLOYER_KEY, JSON.stringify([...ids])); } catch { /* private mode: stays as it is */ }
      mpDrawTrips();
    };
  });
  el.querySelectorAll('[data-trip-leave-out]').forEach(b => {
    b.onclick = e => e.stopPropagation();
    b.onchange = () => {
      const key = MP_TRIP_LEAVE_OUT.find(([cat]) => cat === b.dataset.tripLeaveOut)[1];
      const ids = mpTripsLeftOut(key), id = Number(b.dataset.tripId);
      if (b.checked) ids.add(id); else ids.delete(id);
      try { localStorage.setItem(key, JSON.stringify([...ids])); } catch { /* private mode: stays as it is */ }
      mpDrawTrips();
    };
  });
  el.querySelectorAll('[data-trips-grouped]').forEach(b => {
    b.onclick = e => e.stopPropagation();
    b.onchange = () => {
      try { localStorage.setItem('mp_trips_grouped', b.checked ? '1' : '0'); } catch { /* private mode: stays as it is */ }
      mpTripsPieCat = null;
      mpDrawTrips();
    };
  });
  el.querySelectorAll('[data-trip-so-far]').forEach(b => {
    b.onclick = e => e.stopPropagation();
    b.onchange = () => {
      const ids = mpTripsLeftOut(MP_TRIP_SO_FAR_KEY), id = Number(b.dataset.tripSoFar);
      if (b.checked) ids.add(id); else ids.delete(id);
      try { localStorage.setItem(MP_TRIP_SO_FAR_KEY, JSON.stringify([...ids])); } catch { /* private mode: stays as it is */ }
      mpDrawTrips();
    };
  });
  for (const x of shown) x.noData = noData(x.t);
  mpDrawTripsMap(shown, byCity);
}

// The globe (globe.gl: WebGL, turns smoothly where Plotly's SVG globe redrew every country at each
// move), its script and the countries' borders (Natural Earth 1:50m, small ones like the Vatican in)
// fetched when the tab is first drawn
const MP_TRIP_GLOBE_JS = 'https://cdn.jsdelivr.net/npm/globe.gl@2.46.2/dist/globe.gl.min.js';
const MP_TRIP_GLOBE_GEO = 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/ne_50m_admin_0_countries.geojson';
// ... and these lakes over the land, the sea's colour (the countries' shapes have them as land)
const MP_TRIP_GLOBE_LAKES_GEO = 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/ne_50m_lakes.geojson';
const MP_TRIP_LAKES = new Set(['Lake Baikal', 'Dead Sea', 'Lake Superior', 'Lake Michigan', 'Lake Huron', 'Lake Erie', 'Lake Ontario']);
const MP_TRIP_SEA = '#0a1260';
// a lake as high as a country lit, a touch over it, to cover it
const mpTripLakeAlt = (f, cam, lit) => (f.lake ? Math.min(0.012, Math.max(0.0012, cam * 0.007)) * 1.2 : lit);
let mpTripsGlobe = null;       // {g: the globe, div}
// The globe draws 60 times a second as long as the page is open, seen or not: a busy graphics card, and with
// a map over it (js/app/rides.js) the whole computer froze (25.12.2026). Drawn only on the screen, with nothing over it
let mpTripsGlobeCovered = false;
function mpTripsGlobeRun(covered = mpTripsGlobeCovered) {
  mpTripsGlobeCovered = covered;
  if (!mpTripsGlobe) return;
  if (mpTripsGlobe.seen && !covered) mpTripsGlobe.g.resumeAnimation(); else mpTripsGlobe.g.pauseAnimation();
}
// Northern Cyprus has no code of its own (its trips are CY, by the title): on the globe it's this
const MP_TRIP_NORTH_CYPRUS = 'CY-N';
const mpTripGlobeCodes = t => mpTripCountries(t).map(c => (c === 'CY' && /northern cyprus/i.test(t.title) ? MP_TRIP_NORTH_CYPRUS : c));
const MP_TRIP_LIVED_DAYS = 60;  // a country lived in this long in all (life_periods) is green, as in the travel app
// What counts as a country: the 193 members of the UN and the Vatican (not Palestine, Hong Kong,
// Macao, Kosovo, the north of Cyprus)
const MP_TRIP_COUNTED = new Set(('VA ' +
  'AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CN CO KM CG CR ' +
  'CI HR CU CY CZ KP CD DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU IS IN ID IR ' +
  'IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM MC MN ME MA MZ MM NA NR ' +
  'NP NL NZ NI NE NG MK NO OM PK PW PA PG PY PE PH PL PT QA KR MD RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ' +
  'ZA SS ES LK SD SR SE CH SY TJ TH TL TG TO TT TN TR TM TV UG UA AE GB TZ US UY UZ VU VE VN YE ZM ZW').split(' '));
// The country lived in on a day: that of the last life period begun by then that began a life there,
// MP_TRIP_LIVED_DAYS or more in it over the year from its start (the Moscow flat in 2019, not the USA
// trip; Turkey from its rent in May 2022, mpTripHomePeriods; not Batumi for a week in April 2022, though Georgia
// was lived in years later). Left for good, it's home no more (Serbia in June 2025): null.
// Before the periods begin, Russia (Apr 1991 - Mar 2022 in the travel app)
const MP_TRIP_HOME_BEFORE = 'RU';
function mpTripHomeOn(periods, day) {
  const all = mpTripHomePeriods(periods).map(p => ({ c: mpTripPlaceCountry(p.place), from: mpTripNum(p.start_day), to: mpTripNum(p.end_day || '9999-12-31') })).filter(p => p.c);
  const n = mpTripNum(day);
  const daysFrom = (c, from) => all.filter(p => p.c === c)
    .reduce((s, p) => s + Math.max(0, Math.min(p.to, from + 364) - Math.max(p.from, from) + 1), 0);
  const home = all.filter(p => p.from <= n && daysFrom(p.c, p.from) >= MP_TRIP_LIVED_DAYS).sort((a, b) => a.from - b.from).at(-1);
  if (!home) return MP_TRIP_HOME_BEFORE;
  return all.some(p => p.c === home.c && p.to >= n && p.from <= n + 365) ? home.c : null;
}
// Where one lived on a day, for the list's last column: {c, city} -- the country of mpTripHomeOn, its
// city that of the last life period there begun by then (Antalya, also on a week in Istanbul; the
// 2020-22 Russia's Balakhna; Nizhny before the periods). null: between two homes
function mpTripLivedAt(periods, day) {
  const c = mpTripHomeOn(periods, day);
  if (!c) return null;
  const p = mpTripHomePeriods(periods).filter(p => MP_TRIP_LIVED_CITY[p.place] && p.start_day <= day && mpTripPlaceCountry(p.place) === c)
    .sort((a, b) => (a.start_day < b.start_day ? -1 : 1)).at(-1);
  return { c, city: p ? MP_TRIP_LIVED_CITY[p.place][0] : c === MP_TRIP_HOME_BEFORE ? MP_TRIP_HOME_BEFORE_CITY[0] : '' };
}
// The countries lived in (life_periods, MP_TRIP_LIVED_DAYS in all or more): Set of codes
function mpTripsLived(periods) {
  const days = new Map();
  const today = new Date().toISOString().slice(0, 10);
  for (const p of periods || []) {
    const c = mpTripPlaceCountry(p.place);
    if (c) days.set(c, (days.get(c) || 0) + mpTripNum(p.end_day || today) - mpTripNum(p.start_day) + 1);
  }
  return new Set([...days].filter(([, n]) => n >= MP_TRIP_LIVED_DAYS).map(([c]) => c));
}
let mpTripsGlobeLoad = null;   // the script and the borders: [features]
function mpTripsGlobeData() {
  const script = () => new Promise((ok, no) => {
    if (typeof Globe !== 'undefined') { ok(); return; }
    const el = document.createElement('script');
    el.src = MP_TRIP_GLOBE_JS;
    el.onload = ok;
    el.onerror = () => no(new Error('The globe did not load'));
    document.head.append(el);
  });
  // (the lakes not loaded: the globe without them)
  const lakes = () => fetch(MP_TRIP_GLOBE_LAKES_GEO).then(r => (r.ok ? r.json() : { features: [] })).catch(() => ({ features: [] }));
  mpTripsGlobeLoad ||= Promise.all([script(), fetch(MP_TRIP_GLOBE_GEO).then(r => {
    if (!r.ok) throw new Error(`The countries' borders did not load: ${r.status}`);
    return r.json();
  }), lakes()]).then(([, geo, lk]) => [...geo.features.map(f => ({ type: f.type, geometry: f.geometry,
    code: f.properties.NAME === 'N. Cyprus' ? MP_TRIP_NORTH_CYPRUS : f.properties.ISO_A2_EH })),
  ...lk.features.filter(f => MP_TRIP_LAKES.has(f.properties.name)).map(f => ({ type: f.type, geometry: f.geometry, code: null, lake: f.properties.name }))])
    .catch(e => { mpTripsGlobeLoad = null; throw e; });
  return mpTripsGlobeLoad;
}
// a country's middle, near enough: the middle of its biggest ring's box; span: the box's size, degrees
function mpTripCountryMiddle(f) {
  const rings = f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map(p => p[0]);
  const ring = rings.reduce((m, r) => (r.length > m.length ? r : m));
  const lngs = ring.map(p => p[0]), lats = ring.map(p => p[1]);
  const [w, e, s, n] = [Math.min(...lngs), Math.max(...lngs), Math.min(...lats), Math.max(...lats)];
  return { lng: (w + e) / 2, lat: (s + n) / 2, span: Math.max(e - w, n - s), code: f.code };
}
const MP_TRIP_GLOBE_TINY = 1.5;  // a country smaller (degrees) gets a dot too: the Vatican, Singapore

// The globe: the countries been to lit, a country's trips and dollars on hover; a click opens
// the last trip there. A trip opened: the globe turns and comes close to its countries.
async function mpDrawTripsMap(shown, byCity = false) {
  const div = document.getElementById('mp_trips_map');
  if (!div) return;
  let features;
  try {
    features = await mpTripsGlobeData();
  } catch (e) {
    div.innerHTML = `<p class="note">${mpEscapeHtml(e.message)}</p>`;
    return;
  }
  if (!div.isConnected) return;
  const by = new Map();
  for (const x of shown) {
    const cs = mpTripGlobeCodes(x.t);
    for (const c of cs) {
      const k = by.get(c) || { usd: 0, n: 0, last: null, data: false };
      k.usd += x.f.usd / cs.length;
      k.n++;
      if (!x.noData) k.data = true;
      if (!k.last || x.t.start_day > k.last.start_day) k.last = x.t;
      by.set(c, k);
    }
  }
  const open = shown.find(x => x.t.id === mpTripsOpen)?.t;
  const lived = mpTripsLived(mpTripsData?.periods);
  // by city: the cities' dots, the countries dark (but the one lived in); a city opened, its dot
  const dots = byCity ? [...shown.filter(x => x.t.lat != null).reduce((m, x) => {
    const k = `${x.t.country}|${x.t.title}`, d = m.get(k) || { lat: x.t.lat, lng: x.t.lng, name: x.t.title, usd: 0, n: 0, last: null, data: false, stays: [] };
    d.usd += x.f.usd; d.n++;
    d.stays.push(x.t);
    if (!x.noData) d.data = true;
    if (!d.last || x.t.start_day > d.last.start_day) d.last = x.t;
    return m.set(k, d);
  }, new Map()).values()] : [];
  const lit = new Set(byCity ? (open ? mpTripGlobeCodes(open) : []) : open ? mpTripGlobeCodes(open) : [...by.keys(), ...lived]);
  const colour = c => (open ? '#ffffff' : lived.has(c) ? '#9ad7a4' : '#c9d3ff');
  if (mpTripsGlobe?.div !== div) {
    if (mpTripsGlobe) { mpTripsGlobe.watch.disconnect(); mpTripsGlobe.g._destructor(); }
    div.innerHTML = '';
    const g = Globe({ animateIn: false })(div)
      .width(div.clientWidth).height(div.clientHeight || 460)
      .backgroundColor('rgba(0,0,0,0)')
      .atmosphereColor('#3b4fd8').atmosphereAltitude(0.12)
      .polygonsData(features)
      .polygonSideColor(() => 'rgba(10,18,96,0.6)')
      .polygonStrokeColor(() => '#1b2150')
      .polygonCapCurvatureResolution(2)
      .polygonsTransitionDuration(250);
    g.globeMaterial().color.set(MP_TRIP_SEA);
    g.pointOfView({ lat: 40, lng: 40, altitude: 1.7 });
    new ResizeObserver(() => { if (div.clientWidth) g.width(div.clientWidth).height(div.clientHeight); }).observe(div);
    const watch = new IntersectionObserver(es => { if (mpTripsGlobe?.g === g) { mpTripsGlobe.seen = es.at(-1).isIntersecting; mpTripsGlobeRun(); } });
    mpTripsGlobe = { g, div, step: null, alt: null, mouse: null, seen: true, watch };
    watch.observe(div);
    // where the cursor is on the globe, for a city's dot to come before the routes over it
    div.addEventListener('pointermove', e => { const b = div.getBoundingClientRect(); mpTripsGlobe.mouse = { x: e.clientX - b.left, y: e.clientY - b.top }; });
    // the countries raised by how far the camera is: from afar a low one flickers through the globe
    // (the depth buffer can't tell them apart), close up a high one floats off it; redrawn by steps
    g.onZoom(({ altitude }) => {
      const step = Math.round(Math.log(altitude) / Math.log(1.4));
      if (step === mpTripsGlobe.step || !mpTripsGlobe.alt) return;
      mpTripsGlobe.step = step;
      g.polygonAltitude(mpTripsGlobe.alt);
      if (mpTripsGlobe.pathAlt) g.pathPointAlt(p => p[2] ?? mpTripsGlobe.pathAlt());
    });
  }
  const g = mpTripsGlobe.g;
  // a trip opened: the camera as it was kept, to go back to once it's shut (it comes close to the trip below)
  const openKey = open ? open.id : null;
  if (openKey != null && mpTripsGlobe.openKey == null) mpTripsGlobe.before = g.pointOfView();
  if (openKey == null && mpTripsGlobe.openKey != null) {
    g.pointOfView(mpTripsGlobe.before || { altitude: 1.7 }, 900);
    setTimeout(() => { if (mpTripsGlobe?.g === g) g.polygonAltitude(mpTripsGlobe.alt); }, 950);
    mpTripsGlobe.before = null;
  }
  mpTripsGlobe.openKey = openKey;
  // the globe on the whole page and back (Esc too), the switches kept over it (.mp-trips-wide in
  // style.css); it takes the page's size by the ResizeObserver (the shared globe: the whole page always)
  if (!div.querySelector('.mp-globe-full') && !mpTripsPublic) {
    const b = document.createElement('button');
    b.className = 'btn mp-globe-full';
    b.title = 'The whole page';
    b.textContent = '⛶';
    b.style.cssText = 'position:absolute;top:8px;right:8px;z-index:5;padding:2px 8px;font-size:18px;line-height:1';
    const wide = on => {
      div.closest('.mp-trips').classList.toggle('mp-trips-wide', on);
      document.body.style.overflow = on ? 'hidden' : '';
    };
    b.onclick = () => wide(!div.closest('.mp-trips').classList.contains('mp-trips-wide'));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && div.closest('.mp-trips')?.classList.contains('mp-trips-wide')) wide(false); });
    div.append(b);
  }
  const routes = mpTripsDrawRoutes(g, open, { UA: features.find(f => f.code === 'UA'), BY: features.find(f => f.code === 'BY') });
  const label = c => {
    if (!lit.has(c)) return '';
    const k = by.get(c);
    const name = c === MP_TRIP_NORTH_CYPRUS ? 'Northern Cyprus' : mpTripCountryName(c);
    const bits = [lived.has(c) ? 'lived here' : '', k ? `${k.n} trip${k.n === 1 ? '' : 's'}${mpTripsPublic ? '' : ` · ${k.data ? mpTripUsd(k.usd) : 'no data'}`}` : ''].filter(Boolean);
    return `<div style="background:#161b22;padding:4px 8px;border-radius:4px;font-size:13px">${mpEscapeHtml(name)} · ${bits.join(' · ')}</div>`;
  };
  const openLast = c => {
    const last = by.get(c)?.last;
    if (!last || mpTripsPublic) return;
    mpTripsOpen = last.id;
    mpTripsOpenYear = null;
    mpDrawTrips();
    document.querySelector(`#mp_trips_list tr[data-trip="${last.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const middles = features.filter(f => lit.has(f.code)).map(mpTripCountryMiddle);
  if (byCity) {
    const openDot = open && dots.find(d => d.name === open.title && d.lat === open.lat);
    // the cities lived in green, not their countries
    const home = mpTripsLivedCities(mpTripsData?.periods).filter(h => !dots.some(d => d.name === h.name)).map(h => ({ ...h, home: true }));
    for (const d of dots) if (mpTripsLivedCities(mpTripsData?.periods).some(h => h.name === d.name)) d.home = true;
    // a city's dot on a city lived in (North Nicosia, 2 km off Nicosia) flickers through it at one
    // height: the green one alone, the other's trips in its label and click; the cities lived in
    // rule: green always (a trip opened too), wider, above the rest
    const near = (a, b) => Math.hypot(a.lat - b.lat, a.lng - b.lng) < 0.4;
    for (const h of home) h.near = dots.filter(d => near(d, h));
    const pts = [...dots.filter(d => !home.some(h => h.near.includes(d))), ...home];
    // the routes on: an airport a flight ends at with no city by it (50 km), a change of planes
    // (Shymkent, Astana - Antalya), a small dot -- an arc not ending nowhere
    if (mpTripsRoutesOn()) {
      for (const f of mpTripsData?.flights || []) {
        for (const e of [f.from, f.to]) {
          if (!pts.some(p => mpTripKm(p, e) < MP_TRIP_AIRPORT_OFF)) pts.push({ name: e.name, lat: e.lat, lng: e.lng, n: 0, transit: 'plane', stays: [] });
        }
      }
      // ... and so a station a ticket of mine starts or ends at, no city by it (Rtishchevo: from Saratov
      // there, then the train home)
      for (const x of (mpTripsData?.tickets || []).filter(x => !x.passenger)) {
        for (const e of [x.from, x.to]) {
          if (!pts.some(p => mpTripKm(p, e) < MP_TRIP_AIRPORT_OFF)) pts.push({ name: e.name, lat: e.lat, lng: e.lng, n: 0, transit: x.mode, stays: [] });
        }
      }
      // ... and a change put in by hand on a way drawn (Metz)
      for (const c of new Set((routes?.ground || []).flatMap(mpTripChanges))) {
        if (!pts.some(p => mpTripKm(p, c) < 10)) pts.push({ name: c.name, lat: c.lat, lng: c.lng, n: 0, transit: c.mode, stays: [] });
      }
    }
    for (const h of home) h.last = h.near.map(d => d.last).sort((a, b) => (a.start_day < b.start_day ? 1 : -1))[0] || null;
    const times = d => `${d.n} time${d.n === 1 ? '' : 's'}${mpTripsPublic ? '' : ` · ${d.data ? mpTripUsd(d.usd) : 'no data'}`}`;
    // the routes of a year or a trip: a city they don't touch (no stay then, no way from or to it) faint
    const ends = routes?.touches ? [...routes.flights, ...routes.ground].flatMap(x => [x.from, x.to, ...mpTripChanges(x)]) : [];
    // a city lived in green only if lived in then (Moscow in 2016: not yet), else as any other city:
    // bright if been in then (through Moscow by train), faint if not
    const livedThen = d => d.home && (!routes?.span || mpTripLivedIn(mpTripsData.periods, d.name, ...routes.span));
    const touched = d => !routes?.touches || livedThen(d) || [d, ...(d.near || [])].some(e => (e.stays || []).some(routes.touches))
      || ends.some(e => mpTripKm(e, d) < 30);
    // a city pointed at: it and its ways as they are, every other city faint (the ways' ends too: the
    // ways are what's looked at, a dot over them hides them)
    let hov = null, linked = null;
    const dotColour = d => {
      const c = livedThen(d) ? '#22c55e' : open ? (d === openDot ? '#ffffff' : '#5b6bd8') : '#c9d3ff';
      const a = linked ? (linked.has(d) ? 1 : 0.1) : touched(d) ? 1 : 0.18;
      return a === 1 ? c : `rgba(${[1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)).join(',')},${a})`;
    };
    // a way's end: the city it belongs to, the nearest within 50 km (kept: the dots don't move); a
    // small place only its own (Sheremetyevo Moscow's, not Mendeleevo's 13 km off)
    const allDots = [...pts, ...pts.flatMap(p => p.near || [])], dotOf = new Map();
    const nearestDot = e => {
      const k = `${e.lat},${e.lng}`;
      if (!dotOf.has(k)) {
        let c = null, km = 50;
        for (const q of allDots) {
          const x = mpTripKm(e, q);
          if (x < km && (x < 3 || !(MP_TRIP_SMALL_PLACES.has(q.name) || MP_TRIP_TINY_PLACES.has(q.name)))) { km = x; c = q; }
        }
        dotOf.set(k, c);
      }
      return dotOf.get(k);
    };
    const point = d => {
      if (d === hov) return;
      hov = d;
      // an airport up to 50 km off its city (Abu Dhabi) -- the nearest city's, not another's near it
      // (Nizhny's ways not Balakhna's)
      linked = d ? new Set([d]) : null;
      const mine = d ? [d, ...(d.near || [])] : [];
      const at = e => { const c = nearestDot(e); return !!c && mine.includes(c); };
      const hl = x => at(x.from) || at(x.to) || (!!d?.transit && mpTripChanges(x).some(c => c.name === d.name));
      g.pointColor(p => dotColour(p));
      routes?.hover?.(d ? hl : null);
    };
    const dotAlt = d => (d.home ? 0.014 : MP_TRIP_TINY_PLACES.has(d.name) ? 0.004 : d.transit || MP_TRIP_SMALL_PLACES.has(d.name) ? 0.006 : 0.01);
    const dotRadius = d => (d.home ? (MP_TRIP_SMALL_PLACES.has(d.name) ? 0.12 : 0.24) : d === openDot ? (MP_TRIP_TINY_PLACES.has(d.name) ? 0.07 : MP_TRIP_SMALL_PLACES.has(d.name) ? 0.13 : 0.25) : MP_TRIP_TINY_PLACES.has(d.name) ? 0.05 : d.transit ? 0.07 : MP_TRIP_SMALL_PLACES.has(d.name) ? 0.09 : 0.18);
    // a city's dot before a flight or a way over it: the cursor on a dot's pillar (foot to top, on
    // the screen), the arcs and the lines let through to it
    const onDot = () => {
      const m = mpTripsGlobe.mouse;
      if (!m) return false;
      if (onDot.at === m) return onDot.hit;
      onDot.at = m;
      onDot.hit = pts.some(d => {
        const a = g.getScreenCoords(d.lat, d.lng, 0), b = g.getScreenCoords(d.lat, d.lng, dotAlt(d)), e = g.getScreenCoords(d.lat + dotRadius(d), d.lng, 0);
        const r = Math.hypot(e.x - a.x, e.y - a.y) + 2, dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
        const t = l ? Math.max(0, Math.min(1, ((m.x - a.x) * dx + (m.y - a.y) * dy) / l)) : 0;
        return Math.hypot(m.x - a.x - t * dx, m.y - a.y - t * dy) <= r;
      });
      return onDot.hit;
    };
    g.pointerEventsFilter((o, x) => !(x && x.days && x.from && onDot()));
    g.ringsData([]).pointsData(pts)
      .pointColor(d => dotColour(d)).onPointHover(point)
      .pointAltitude(dotAlt)
      .pointRadius(dotRadius)
      .pointLabel(d => `<div style="background:#161b22;padding:4px 8px;border-radius:4px;font-size:13px">${mpEscapeHtml(d.name)}${d.home ? ' · lived here' : ''}${d.transit ? ` · a change of ${d.transit === 'plane' ? 'planes' : d.transit === 'bus' ? 'buses' : 'trains'}` : ''}${d.n ? ` · ${times(d)}` : ''}${(d.near || []).map(x => ` · ${mpEscapeHtml(x.name)} ${times(x)}`).join('')}</div>`)
      .onPointClick(d => {
        if (!d.last || mpTripsPublic) return;
        mpTripsOpen = d.last.id;
        mpTripsOpenYear = null;
        mpDrawTrips();
        document.querySelector(`#mp_trips_list tr[data-trip="${d.last.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    g.polygonCapColor(f => (f.lake ? MP_TRIP_SEA : lit.has(f.code) ? (open ? '#2a3170' : colour(f.code)) : '#05071a'))
      .polygonAltitude(mpTripsGlobe.alt = f => {
        const cam = g.pointOfView().altitude;
        return mpTripLakeAlt(f, cam, lit.has(f.code) ? Math.min(0.012, Math.max(0.0012, cam * 0.007)) : Math.min(0.005, Math.max(0.0007, cam * 0.003)));
      })
      .polygonLabel(() => '').onPolygonClick(() => {});
    if (open && open.lat != null) {
      g.pointOfView({ lat: open.lat, lng: open.lng, altitude: 0.25 }, 900);
      setTimeout(() => { if (mpTripsGlobe?.g === g) g.polygonAltitude(mpTripsGlobe.alt); }, 950);
    }
    return;
  }
  // a dot for a tiny country only on the whole globe; a trip opened comes close enough to see its shape
  g.pointerEventsFilter(() => true);
  g.pointsData(open ? [] : middles.filter(m => m.span < MP_TRIP_GLOBE_TINY))
  // ... but one too small to see even close (the Vatican): rings on the ground round it
  g.ringsData(open ? middles.filter(m => m.span < 0.1) : [])
    .ringColor(() => t => `rgba(255,255,255,${1 - t})`).ringMaxRadius(0.6).ringPropagationSpeed(0.6).ringRepeatPeriod(1200).ringAltitude(0.0007)
    .pointColor(m => colour(m.code)).pointAltitude(0.015).pointRadius(0.35)
    .pointLabel(m => label(m.code)).onPointClick(m => openLast(m.code)).onPointHover(() => {});
  g.polygonCapColor(f => (f.lake ? MP_TRIP_SEA : lit.has(f.code) ? colour(f.code) : '#05071a'))
    .polygonAltitude(mpTripsGlobe.alt = f => {
      const cam = g.pointOfView().altitude;
      return mpTripLakeAlt(f, cam, lit.has(f.code) ? Math.min(0.012, Math.max(0.0012, cam * 0.007)) : Math.min(0.005, Math.max(0.0007, cam * 0.003)));
    })
    .polygonLabel(f => (f.lake ? '' : label(f.code)))
    .onPolygonClick(f => openLast(f.code));
  // a trip opened: its countries' middle, closer the smaller they are
  if (open && middles.length) {
    const span = Math.max(...middles.map(m => m.span));
    g.pointOfView({ lat: middles.reduce((s, m) => s + m.lat, 0) / middles.length,
      lng: middles.reduce((s, m) => s + m.lng, 0) / middles.length, altitude: Math.min(1.2, Math.max(0.08, span / 40)) }, 900);
    // the camera's flight may not tell onZoom: the countries' height set again where it lands
    setTimeout(() => { if (mpTripsGlobe?.g === g) g.polygonAltitude(mpTripsGlobe.alt); }, 950);
  }
}

// The routes on the globe (mpTripRoutes), when ticked: all, a year's, or the trip opened's (a city
// opened: its trip's); the flights arcs in the air, the rest lines on the ground just over the
// countries, raised with them as the camera comes close
function mpTripsDrawRoutes(g, open, sky) {
  const on = mpTripsRoutesOn() && mpTripsData;
  let r = { flights: [], ground: [] }, all = null;
  if (on) {
    all = mpTripRoutes(mpTripsData.trips, mpTripsData.cities, mpTripsData.flights, mpTripsData.periods, mpTripsData.tickets);
    const mode = mpTripsRoutesMode(), id = open ? open.parent ?? open.id : null;
    const years = [...new Set(mpTripsData.trips.filter(t => !t.hidden).flatMap(t => [t.start_day.slice(0, 4), t.end_day.slice(0, 4)]))].sort().reverse();
    const year = years.includes(mpTripsRoutesYear()) ? mpTripsRoutesYear() : years[0];
    const keep = x => (mode === 'year' ? x.day.slice(0, 4) === year : mode === 'trip' ? id != null && x.trip === id : true);
    r = { flights: all.flights.filter(keep), ground: all.ground.filter(keep) };
    // a year or a trip picked: what it touches, for the rest of the dots to go faint
    if (mode === 'year' || (mode === 'trip' && id != null)) r.touches = (x) => (mode === 'year' ? [x.start_day.slice(0, 4), x.end_day.slice(0, 4)].includes(year) : id != null && (x.parent ?? x.id) === id);
    // ... and its days, for a city lived in to be green only if lived in then
    if (mode === 'year') r.span = [`${year}-01-01`, `${year}-12-31`];
    else if (r.touches) {
      const t = mpTripsData.trips.find(x => x.id === id);
      if (t) r.span = [t.start_day, t.end_day];
    }
  }
  const fmt = d => mpTripDates({ start_day: d, end_day: d });
  const icon = m => MP_TRIP_TRANSPORT.find(x => x[0] === m)?.[1] || '';
  // the flights between two airports, there and back, one arc (two on one place flicker through each
  // other in stripes), the dates in its label; a thin line, as the ways on the ground, whatever the
  // camera (a stroke in degrees grows fat up close)
  // (one round Ukraine, after 24 Feb 2022: a line of its own, the arc's height along its way)
  const pairs = new Map();
  for (const f of r.flights) {
    const via = mpTripFlightVia(f, sky);
    const k = [f.from.code, f.to.code].sort().join('|') + (via ? '|round' : '');
    if (!pairs.has(k)) pairs.set(k, { ...f, via, days: [] });
    pairs.get(k).days.push(f.day);
  }
  const dates = ds => ds.map(d => `${fmt(d)} ${d.slice(0, 4)}`).join(', ');
  const daysTip = (m, f) => `<div style="background:#161b22;padding:4px 8px;border-radius:4px;font-size:13px">${icon(m)} ${mpEscapeHtml(f.from.name)} - ${mpEscapeHtml(f.to.name)} · ${dates(f.days)}</div>`;
  const flightTip = f => daysTip('plane', f);
  const round = [...pairs.values()].filter(f => f.via).map(f => ({ ...f, flight: true, pts: mpTripFlightPoints(f.from, f.via, f.to), km: 1 }));
  const flown = '#ff4b3a';  // the flight clicked: a dashed red line, as a flight's route on a map (white: lost on a trip's white land)
  // a leg clicked in its ticket (mpTripsShowLeg): a flight an arc, a way by land along the roads, rails, sea
  // (a flight not flown straight -- round Ukraine, round Syria and Iraq: along its way, as the routes' are)
  const focus = mpTripsFocusLeg, focusVia = focus?.mode === 'plane' ? mpTripFlightVia({ ...focus, day: focus.days[0] }, sky) : null;
  const focusAir = focus?.mode === 'plane' && !focusVia ? [focus] : [];
  const focusSky = focusVia ? [{ ...focus, flight: true, pts: mpTripFlightPoints(focus.from, focusVia, focus.to), km: 1 }] : [];
  g.arcsData([...[...pairs.values()].filter(f => !f.via), ...focusAir])
    .arcStartLat(f => f.from.lat).arcStartLng(f => f.from.lng).arcEndLat(f => f.to.lat).arcEndLng(f => f.to.lng)
    .arcColor(f => (f.focus ? [flown, flown] : ['rgba(255,255,255,0.8)', 'rgba(255,255,255,0.8)'])).arcStroke(f => (f.focus ? 0.07 : null)).arcAltitudeAutoScale(MP_TRIP_ARC_SCALE)
    .arcDashLength(f => (f.focus ? 0.025 : 1)).arcDashGap(f => (f.focus ? 0.015 : 0)).arcDashAnimateTime(0)
    .arcLabel(f => daysTip(f.focus ? f.mode : 'plane', f))
    .arcsTransitionDuration(0);
  mpTripsGlobe.pathAlt = () => Math.min(0.013, Math.max(0.0016, g.pointOfView().altitude * 0.0075));
  const look = x => (x.flight ? ['#ffffff', 1, 0] : MP_TRIP_ROUTE_LOOK[x.mode] || MP_TRIP_ROUTE_ANY);
  const rows = mpTripsData?.groundRoutes?.rows;
  const flightColour = 'rgba(255,255,255,0.8)';
  // one way taken many times (Nizhny - Moscow by train), either way round, one line, its dates in its
  // label: dozens one over another, faint each, add up to a bright one
  const ways = new Map();
  for (const x of r.ground) {
    const pt = p => `${p.lat.toFixed(2)},${p.lng.toFixed(2)}`, k = `${x.mode}|${[pt(x.from), pt(x.to)].sort().join('|')}`;
    if (!ways.has(k)) ways.set(k, { ...x, days: [] });
    ways.get(k).days.push(x.day);
  }
  // a train's: drawn as a railway on a map -- black, white dashes along it (a dashed line over it)
  const focusLand = focus && focus.mode !== 'plane' ? [{ ...focus, ...mpTripGroundLine(focus, rows) }] : [];
  if (focusLand[0] && MP_TRIP_FOCUS_LOOK[focusLand[0].mode]?.marks) focusLand.push({ ...focusLand[0], sleepers: true });
  // its look: the way, or the marks over it ([colour, stroke, dash km, gap km]; gap 0: solid)
  const fl = x => {
    if (x.flight) return [flown, 1.2, 0.025, 0.015];  // dash and gap a part of it, as the arc's
    const k = MP_TRIP_FOCUS_LOOK[x.mode] || MP_TRIP_FOCUS_LOOK.ferry;
    return x.sleepers ? k.marks : k.way;
  };
  g.pathsData([...[...ways.values()].map(x => ({ ...x, ...mpTripGroundLine(x, rows) })), ...round, ...focusLand, ...focusSky])
    .pathPoints('pts').pathPointLat(p => p[0]).pathPointLng(p => p[1]).pathPointAlt(p => p[2] ?? mpTripsGlobe.pathAlt())
    .pathColor(x => (x.focus ? fl(x)[0] : x.flight ? flightColour : look(x)[0])).pathStroke(x => (x.focus ? fl(x)[1] : x.flight ? null : 1.6))
    .pathDashLength(x => (x.focus ? (x.flight ? fl(x)[2] : fl(x)[3] ? Math.min(1, fl(x)[2] / x.km) : 1) : x.flight ? 1 : Math.min(1, look(x)[1] / x.km)))
    .pathDashGap(x => (x.focus ? (x.flight ? fl(x)[3] : fl(x)[3] / x.km) : x.flight || look(x)[1] >= x.km ? 0 : look(x)[2] / x.km))
    .pathDashAnimateTime(0)
    .pathLabel(x => (x.flight ? flightTip(x) : daysTip(x.mode, x))).pathTransitionDuration(0);
  // a city pointed at: its ways as they are, the rest faint (hl null: all as they are)
  const faint = (c, a) => `rgba(${[1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)).join(',')},${a})`;
  r.hover = hl => {
    g.arcColor(f => { const c = f.focus ? flown : !hl || hl(f) ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.06)'; return [c, c]; });
    g.pathColor(x => (x.focus ? fl(x)[0] : x.flight ? (!hl || hl(x) ? flightColour : 'rgba(255,255,255,0.06)') : !hl || hl(x) ? look(x)[0] : faint(look(x)[0], 0.1)));
  };
  // the ways not yet along the roads and the rails asked for, the lines drawn again as they come
  mpTripsRide(g, focus ? focus.mode : null);
  if (all || focusLand.length) mpTripsGroundAsk([...(all?.ground || []), ...focusLand],
    () => g.pathsData(g.pathsData().map(x => (x.flight ? x : { ...x, ...mpTripGroundLine(x, mpTripsData.groundRoutes.rows) }))));
  return r;
}

// the towns, villages and sights (no city of their own size: Trakai, Balakhna, Akademgorodok) a
// smaller dot on the globe, the cities' over them; one lived in (Balakhna) green still, smaller
const MP_TRIP_SMALL_PLACES = new Set([
  'Akademgorodok', 'Arzamas', 'Aydin', 'Ayia Napa', 'Balakhna', 'Bar', 'Bethlehem', 'Bodrum', 'Borjomi', 'Brcko',
  'Budva', 'Cambridge', 'Carmel', 'Chkalovsk', 'Dzerzhinsk', 'Fethiye', 'Fussen', 'Gorodets', 'Herceg Novi', 'Innopolis',
  'Jurmala', 'Kemer', 'Knyaginino', 'Kotor', 'Kronshtadt', 'Kstovo', 'La Rochelle', 'Lyskovo', 'Marmaris', 'Mir', 'Niksic',
  'Obninsk', 'Oxford', 'Paphos', 'Pushkin', 'Rostov Veliky', 'Santa Cruz', 'Semyonov', 'Sergiev Posad', 'Side', 'Sunnyvale', 'Trakai', 'Turgutreis',
  'Vagharshapat', 'Vatican City', 'Vyborg', 'Windsor', 'Zaandam', 'Zavolzhye', 'Zelenogradsk', 'Zhujiajiao']);

// ... and smaller still: what's no town -- a sight, a beach, a village, the summer camp
const MP_TRIP_TINY_PLACES = new Set([
  'Baptism Site', 'Dead Sea', 'Masada', 'Petra', 'Stonehenge', 'DMZ', 'Great Wall', 'Salda Lake', 'Ephesus', 'Troy',
  'Cappadocia', 'Omaha Beach', 'Mont-Saint-Michel', 'Yug camp', 'Mendeleevo', 'Listvyanka', 'Zavidovo', 'Ananye', 'Diveevo', 'Platres', 'Tahtali', 'Grand Canyon',
  'Bixby Bridge', 'Googleplex', 'Apple Park', 'Stanford', 'Angkor Wat', 'Zollverein']);

// The globe's link for anyone (globe_shares, share.html): made once, shown to copy; a new one makes
// the old one dead, as does taking it back
async function mpTripsShare() {
  const url = t => new URL(`share.html?t=${t}`, location.href.replace(/[?#].*$/, '')).href;
  const got = await sb.from('globe_shares').select('token').limit(1);
  if (got.error) { alert(got.error.message); return; }
  let token = got.data[0]?.token;
  if (!token) {
    const { data, error } = await sb.from('globe_shares').insert({}).select('token').single();
    if (error) { alert(error.message); return; }
    token = data.token;
  }
  const form = mpDialog('Share the globe', `
    <p class="muted" style="font-size:13px">Anyone with the link sees the globe: the cities, the routes, where you lived. No money, no notes.</p>
    <input readonly value="${mpEscapeHtml(url(token))}" style="${MP_FIELD}" onfocus="this.select()">
    <div style="display:flex;gap:8px"><button type="button" data-act="copy">Copy</button><button type="button" data-act="new">New link</button>
      <button type="button" data-act="stop">Stop sharing</button></div>`);
  const save = form.querySelector('[data-act=save]');
  save.textContent = 'Done';
  form.querySelector('[data-act=copy]').onclick = () => navigator.clipboard?.writeText(url(token));
  form.querySelector('[data-act=new]').onclick = async () => {
    const d = await sb.from('globe_shares').delete().eq('token', token);
    if (d.error) { alert(d.error.message); return; }
    form.closest('dialog').close();
    mpTripsShare();
  };
  form.querySelector('[data-act=stop]').onclick = async () => {
    const d = await sb.from('globe_shares').delete().eq('token', token);
    if (d.error) { alert(d.error.message); return; }
    form.closest('dialog').close();
  };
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
    ${mpTripsData?.hasTransport ? `<div style="display:flex;gap:12px;flex-wrap:wrap">${MP_TRIP_TRANSPORT.map(([k, icon, name]) =>
      `<label><input type="checkbox" name="transport" value="${k}"${(t?.transport || []).includes(k) ? ' checked' : ''}> ${icon} ${name}</label>`).join('')}</div>` : ''}
    ${mpTripsData?.hasPartial ? `<label><input type="checkbox" name="partial"${t?.spend_partial ? ' checked' : ''}> Not all is recorded (cash, a card with no statements)</label>` : ''}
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
    if (mpTripsData?.hasPartial) row.spend_partial = f.partial.checked;
    if (mpTripsData?.hasTransport) row.transport = [...form.querySelectorAll('input[name=transport]:checked')].map(i => i.value);
    if (row.end_day < row.start_day) { alert('The trip ends before it starts'); return; }
    const btn = form.querySelector('[data-act=save]');
    const { error } = await mpWriteRetry(() => (t ? sb.from('trips').update(row).eq('id', t.id) : sb.from('trips').insert(row)), btn);
    if (error) { alert(error.message); return; }
    done();
  });
}
