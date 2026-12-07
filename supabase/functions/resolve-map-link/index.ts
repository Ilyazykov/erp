// A short Google Maps link (maps.app.goo.gl/..., goo.gl/maps/...) opened to the full one
// (google.com/maps/place/<name>/@lat,lng...!3d..!4d..), which mpPlaceFromLink reads. The
// browser can't follow the redirect itself (no CORS on goo.gl), so the place form asks here
// (27.11.2026: a pasted maps.app.goo.gl link filled nothing). Google's hosts only.
// A Yandex Maps link (yandex.ru/maps/-/CXDLBY2y, or the full /maps/org/<slug>/<id>/, 08.12.2026):
// opened the same way, then the organisation's page read for its name, point and address (the
// link itself has only the map's centre and a transliterated slug, "magnoliya"), and Google's id
// of the same place looked up by its name and address (googleId).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const SHORT = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl)\//;
const GOOGLE = /^https:\/\/([a-z0-9-]+\.)*(google\.[a-z.]+|goo\.gl)(\/|$)/;
const GOOGLE_SEARCH = /^https:\/\/(www\.)?google\.[a-z.]+\/maps\/search\//;
const YANDEX = /^https:\/\/(www\.)?yandex\.[a-z.]+\/maps\//;
const YA_SHORT = /^https:\/\/(www\.)?yandex\.[a-z.]+\/maps\/-\//;

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36';

type Org = { name: string; lat: number | null; lng: number | null; city: string; street: string; house: string };

// The organisation's card on its page: {"type":"business",...,"title":..,"coordinates":[lng,lat],
// "compositeAddress":{"country","locality","street","house"},...,"uri":"ymapsbm1://org?oid=<oid>"}.
// In English for the form; in Russian to look the place up on Google (Google finds a Moscow cafe by
// "Му-Му, Москва, Климентовский переулок, 10, стр. 1", not by "Mu-Mu, Moscow, Klimentovskiy Lane").
async function yandexOrg(oid: string, slug: string, lang: 'en' | 'ru'): Promise<Org | null> {
  const path = slug ? `${slug}/${oid}` : oid;
  const url = lang === 'ru' ? `https://yandex.ru/maps/org/${path}/?lang=ru` : `https://yandex.com/maps/org/${path}/`;
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': lang } });
  if (!res.ok) return null;
  const html = await res.text();
  const at = html.indexOf(`"uri":"ymapsbm1://org?oid=${oid}"`);
  if (at < 0) return null;
  const start = html.lastIndexOf('{"type":"business"', at);
  if (start < 0) return null;
  const card = html.slice(start, at + 20000);
  const str = (re: RegExp) => { const m = card.match(re); return m ? JSON.parse(`"${m[1]}"`) as string : ''; };
  const pt = card.match(/"coordinates":\[(-?[\d.]+),(-?[\d.]+)\]/);
  const ca = card.match(/"compositeAddress":(\{[^{}]*\})/);
  const addr = ca ? JSON.parse(ca[1]) : {};
  return {
    name: str(/"title":"((?:[^"\\]|\\.)*)"/),
    lat: pt ? Number(pt[2]) : null, lng: pt ? Number(pt[1]) : null,
    city: addr.locality || '', street: addr.street || '', house: addr.house || '',
  };
}

// Google's id (0x…:0x…) of the same place, from Google Maps' search (an undocumented answer: a
// list whose results hold [14][9] = [,,lat,lng], [14][10] = the id, [14][11] = the name). Taken only
// when it's sure: the name the same as Yandex's (in English or Russian, letters and digits alone),
// within 100 m of Yandex's point, and one such place only -- else none, the field left to fill.
// (08.12.2026: "Магнолия" on Maly Gnezdnikovsky 9с7 found only the building -- no id.)
const norm = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function metres(a: [number, number], b: [number, number]) {
  const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r;
  return Math.hypot(x, y) * 6371000;
}
async function googleSearch(q: string, map?: { lat: number; lng: number; alt: number }) {
  // the map the search is typed over (as the browser sends it: its centre and height in metres)
  const pb = map ? `&pb=${encodeURIComponent(`!4m12!1m3!1d${map.alt}!2d${map.lng}!3d${map.lat}!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!7i20!10b1`).replace(/%21/g, '!')}` : '';
  const res = await fetch(`https://www.google.com/search?tbm=map&hl=en&q=${encodeURIComponent(q)}${pb}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) return [];
  const text = await res.text();
  const data = JSON.parse(text.slice(text.indexOf('\n') + 1));
  return ((data?.[0]?.[1] || []) as unknown[]).flatMap(r => {
    const e = Array.isArray(r) ? r[14] : null;
    return Array.isArray(e) && typeof e[10] === 'string' && Array.isArray(e[9])
      ? [{ id: e[10] as string, name: String(e[11] ?? ''), lat: Number(e[9][2]), lng: Number(e[9][3]), address: String(e[39] ?? '') }] : [];
  });
}
async function googleId(orgs: (Org | null)[]) {
  const own = orgs.filter((o): o is Org => !!o && !!o.name && o.lat != null);
  if (!own.length) return null;
  const names = new Set(own.map(o => norm(o.name)));
  const at: [number, number] = [own[0].lat!, own[0].lng!];
  const queries = [...new Set(own.map(o => [o.name, o.city, o.street, o.house].filter(Boolean).join(', ')))].reverse();
  const ids = new Set<string>();
  for (const q of queries) {
    for (const r of await googleSearch(q).catch(() => [])) {
      if (/^0x0:/.test(r.id) || !names.has(norm(r.name)) || !(metres(at, [r.lat, r.lng]) <= 100)) continue;
      ids.add(r.id);
    }
  }
  return ids.size === 1 ? [...ids][0] : null;
}

// A search's link (google.com/maps/search/Superdry/@51.89,-0.36,10z), shared from the list of results
// and not from the place's card, holds no place: only the words and the map (08.12.2026: Superdry at
// Stansted). The same search over the same map, the places on that map, nearest its centre first --
// the form fills itself from one, offers the list to choose from when there are more.
async function searchLinkPlaces(url: string) {
  const m = url.match(/\/maps\/search\/([^/]+)\/@(-?[\d.]+),(-?[\d.]+),([\d.]+)z/);
  if (!m || /!3d-?[\d.]+!4d/.test(url)) return [];
  const q = decodeURIComponent(m[1].replace(/\+/g, ' '));
  const lat = Number(m[2]), lng = Number(m[3]), zoom = Number(m[4]);
  const alt = Math.round(1.5e8 / 2 ** zoom);
  // the map 1024 px wide: half of it, about the height (Google answers beyond the map, and by where
  // the asker is: Tbilisi's shops first, from Tbilisi)
  const reach = alt;
  const found = await googleSearch(q, { lat, lng, alt }).catch(() => []);
  return found
    .filter(r => !/^0x0:/.test(r.id))
    .map(r => ({ ...r, metres: Math.round(metres([lat, lng], [r.lat, r.lng])) }))
    .filter(r => r.metres <= reach)
    .sort((a, b) => a.metres - b.metres)
    .slice(0, 20);
}

Deno.serve(async (req) => {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Missing Authorization header' }, 401);
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: 'Not authenticated' }, 401);

    const { url } = await req.json();
    if (typeof url === 'string' && YANDEX.test(url)) {
      let cur = url;
      for (let hop = 0; hop < 5 && YA_SHORT.test(cur); hop++) {
        const res = await fetch(cur, { redirect: 'manual' });
        await res.body?.cancel();
        const loc = res.headers.get('location');
        if (!loc) break;
        cur = new URL(loc, cur).toString();
        if (!YANDEX.test(cur)) return json({ error: `Redirected off Yandex: ${new URL(cur).hostname}` }, 400);
      }
      if (YA_SHORT.test(cur)) return json({ error: 'The link did not open' }, 400);
      // the organisation's page (/maps/org/<slug>/<oid>/), or a point on the map with the organisation
      // chosen (/maps/2/saint-petersburg/?mode=poi&poi[uri]=ymapsbm1://org?oid=<oid>, 08.12.2026)
      const poi = decodeURIComponent(cur).match(/ymapsbm1:\/\/org\?oid=(\d+)/);
      const org = cur.match(/\/maps\/(?:\d+\/[^/]+\/)?org\/(?:([^/?\d][^/?]*)\/)?(\d+)/) || (poi ? [poi[0], '', poi[1]] : null);
      if (poi && !/\/org\//.test(cur)) cur = `https://yandex.com/maps/org/${poi[1]}/`;
      const [en, ru] = org
        ? await Promise.all((['en', 'ru'] as const).map(l => yandexOrg(org[2], org[1] || '', l).catch(() => null)))
        : [null, null];
      const google_id = en || ru ? await googleId([en, ru]).catch(() => null) : null;
      const place = en || ru ? { ...(en || ru)!, google_id } : null;
      return json({ url: cur, place });
    }
    if (typeof url === 'string' && GOOGLE_SEARCH.test(url)) return json({ url, results: await searchLinkPlaces(url) });
    if (typeof url !== 'string' || !SHORT.test(url)) return json({ error: 'Not a short Google Maps link' }, 400);

    let cur = url;
    for (let hop = 0; hop < 5; hop++) {
      const res = await fetch(cur, { redirect: 'manual' });
      await res.body?.cancel();
      const loc = res.headers.get('location');
      if (!loc) break;
      let next = new URL(loc, cur).toString();
      // the EU consent page holds the place's link in "continue"
      const u = new URL(next);
      if (u.hostname === 'consent.google.com' && u.searchParams.get('continue')) next = u.searchParams.get('continue')!;
      if (!GOOGLE.test(next)) return json({ error: `Redirected off Google: ${new URL(next).hostname}` }, 400);
      cur = next;
      if (!SHORT.test(cur)) break;
    }
    if (SHORT.test(cur)) return json({ error: 'The link did not open' }, 400);
    return json({ url: cur, results: GOOGLE_SEARCH.test(cur) ? await searchLinkPlaces(cur) : undefined });
  } catch (err) {
    return json({ error: String(err) }, 500);
  }
});
