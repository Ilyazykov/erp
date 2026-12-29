// Small helpers shared by the page's other scripts (js/app/*.js, one global
// scope, loaded in index.html's order -- this one first). Each replaces code
// that used to be repeated word for word in several places.

// Every row of a query, past PostgREST's 1000-row page cap: build() makes the
// query afresh for each page. { rows, error }: on an error, the rows of the
// pages before it and that error -- each caller keeps its own way of handling it.
async function mpFetchAllRows(build) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) return { rows, error };
    rows.push(...data);
    if (data.length < 1000) return { rows, error: null };
  }
}

// The same, throwing the query's error message.
async function mpFetchAll(build) {
  const { rows, error } = await mpFetchAllRows(build);
  if (error) throw new Error(error.message);
  return rows;
}

// A daily history (a row a day, ready in capital_days): its stretches of days at once, not the pages
// one after another (28.12.2026: Capital by broker took 34 s).
// build(q => q with the days' filter) makes the query; { rows, error } as mpFetchAllRows.
const MP_DAYS_FROM = '2019-10-01';   // the first stretch: all before it
async function mpFetchDays(build) {
  const cuts = [];
  for (let t = Date.parse(MP_DAYS_FROM); t < Date.now(); t += 900 * 864e5) cuts.push(new Date(t).toISOString().slice(0, 10));
  const parts = await Promise.all([null, ...cuts].map((from, i) => mpFetchAllRows(() => build(q => {
    const since = from ? q.gte('day', from) : q;
    return cuts[i] ? since.lt('day', cuts[i]) : since;
  }))));
  return { rows: parts.flatMap(p => p.rows), error: parts.find(p => p.error)?.error || null };
}

// One load at a time by its key: a tab opened again while it loads waits for the same one.
const mpLoadsNow = {};
function mpLoadOnce(key, load) {
  return mpLoadsNow[key] = mpLoadsNow[key] || load().finally(() => { delete mpLoadsNow[key]; });
}

// POSTs `body` as JSON to the Edge Function `fn` as the signed-in user: its
// answer, or an Error with the function's own message. `region`: the
// x-region the function is to run in (Binance, Bybit and Revolut X refuse US
// addresses: the project's own region).
async function mpCallEdge(fn, body, region) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new Error('Sign in first.');
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${session.access_token}`, 'Content-Type': 'application/json', ...(region ? { 'x-region': region } : {}) },
    body: JSON.stringify(body),
  });
  const r = await res.json();
  if (!res.ok) throw new Error(r.error || res.statusText);
  return r;
}

// A sync's last result as stored with its status (last_sync_result, JSON
// text): {} when there is none or it isn't JSON.
function mpSyncResult(s) {
  let r = {};
  try { r = JSON.parse(s.last_sync_result || '{}'); } catch { /* not JSON */ }
  return r;
}

// Whole days from now to the start (UTC) of day `day` (YYYY-MM-DD), rounded up.
function mpDaysUntil(day) {
  return Math.ceil((Date.parse(`${day}T00:00:00Z`) - Date.now()) / 86400000);
}

// The day n days after `day` (YYYY-MM-DD; n < 0: before), in UTC.
function mpDayShift(day, n) {
  return new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

// A setting kept in the browser; nothing happens where storage is off.
function mpSave(key, value) {
  try { localStorage.setItem(key, value); } catch { /* no storage */ }
}

// A window (dialog) closed by a click outside it. Pressed there too: a drag out of it -- a map, a
// chart, a text being selected -- doesn't close. Something typed in its named fields: asked first.
function mpCloseOutside(dlg) {
  if (dlg.closesOutside) return;
  dlg.closesOutside = true;
  // (its padding is the dialog too: by the place, not the target alone)
  const outside = e => {
    const box = dlg.getBoundingClientRect();
    return e.target === dlg && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom);
  };
  let pressed = false;
  dlg.addEventListener('pointerdown', e => { pressed = outside(e); }, true);
  dlg.addEventListener('click', e => {
    if (pressed && outside(e) && (!dlg.typedIn || confirm('Close without saving?'))) dlg.close();
    pressed = false;
  });
  dlg.addEventListener('input', e => { if (e.target.name) dlg.typedIn = true; });
  dlg.addEventListener('close', () => { dlg.typedIn = false; });
}
