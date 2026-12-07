// A short Google Maps link (maps.app.goo.gl/..., goo.gl/maps/...) opened to the full one
// (google.com/maps/place/<name>/@lat,lng...!3d..!4d..), which mpPlaceFromLink reads. The
// browser can't follow the redirect itself (no CORS on goo.gl), so the place form asks here
// (27.11.2026: a pasted maps.app.goo.gl link filled nothing). Google's hosts only.
// A Yandex Maps link (yandex.ru/maps/-/CXDLBY2y, or the full /maps/org/<slug>/<id>/, 08.12.2026):
// opened the same way, then the organisation's page read for its name, point and address (the
// link itself has only the map's centre and a transliterated slug, "magnoliya").
import { createClient } from 'jsr:@supabase/supabase-js@2';

const SHORT = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl)\//;
const GOOGLE = /^https:\/\/([a-z0-9-]+\.)*(google\.[a-z.]+|goo\.gl)(\/|$)/;
const YANDEX = /^https:\/\/(www\.)?yandex\.[a-z.]+\/maps\//;
const YA_SHORT = /^https:\/\/(www\.)?yandex\.[a-z.]+\/maps\/-\//;

// The organisation's card on its page: {"type":"business",...,"title":..,"coordinates":[lng,lat],
// "compositeAddress":{"country","locality","street","house"},...,"id":"<oid>"}.
async function yandexOrg(oid: string, slug: string) {
  const res = await fetch(`https://yandex.com/maps/org/${slug}/${oid}/`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36' },
  });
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
      const org = cur.match(/\/maps\/(?:\d+\/[^/]+\/)?org\/(?:([^/?\d][^/?]*)\/)?(\d+)/);
      const place = org ? await yandexOrg(org[2], org[1] || 'org').catch(() => null) : null;
      return json({ url: cur, place });
    }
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
    return json({ url: cur });
  } catch (err) {
    return json({ error: String(err) }, 500);
  }
});
