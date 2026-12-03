// The Quality tab: the lecture's criteria of a high-quality company (ROCE > 20%,
// no big debts, management that thinks like an owner, a strong moat), each scored
// 0..10, and the total (0..100). Everything is computed by
// erp_valuation/quality_rating.py into data/quality_rating.json -- how each score is
// counted is in that script's docstring; this file only draws the tables.

let qualityData = null;
let qualityView = 'total';
// signals marked reviewed (public.quality_signal_reviews, migration ...295): hidden until their text changes
let qualityReviewed = new Set();
let qualityShowReviewed = false;
// the switch: a long-serving hired CEO with results counted (yellow) or the lecture's rule as it is (red)
let qualityLongCeo = true;
try { qualityLongCeo = localStorage.getItem('quality_long_ceo') !== '0'; } catch (e) { /* no storage: on */ }
// the second switch: Russia's politics criterion (a bet on the end of the war) counted or not
let qualityPolitics = true;
try { qualityPolitics = localStorage.getItem('quality_politics') !== '0'; } catch (e) { /* no storage: on */ }
const qW = (d, m) => (!qualityPolitics && d.weights_without_politics && d.weights_without_politics[m]) || d.weights[m];
// a row as the switches have it: the management cells and score, and the total from the weights in force
const qM = (r, d, m) => {
  const strict = !qualityLongCeo && r.mgmt_strict != null;
  const scores = strict ? { ...r.scores, mgmt: r.mgmt_strict } : r.scores;
  const w = d && m ? qW(d, m) : null;
  const total = w ? 10 * ['roce', 'debt', 'mgmt', 'moat', 'politics', 'growth'].reduce((t, k) => t + (w[k] || 0) * (scores[k] || 0), 0) : r.total;
  return { ...r, total, scores, mgmt_cells: strict ? r.mgmt_cells_strict : r.mgmt_cells };
};
const qKey = (r, x) => `${r.ticker}|${x.kind}|${x.url || x.text}`;
const qOpen = r => (r.signals || []).filter(x => !qualityReviewed.has(qKey(r, x)));

const Q_VIEWS = [['total', 'Total'], ['mgmt', 'Management'], ['roce', 'ROCE'], ['debt', 'Debt'], ['moat', 'Moat'], ['growth', 'Growth'], ['politics', 'Politics']];

// slide-like colours: 8..10 blue, 6..8 green, 4..6 yellow, 2..4 orange, 0..2 red
const qScoreClass = s => s >= 8 ? 'q-B' : s >= 6 ? 'q-G' : s >= 4 ? 'q-Y' : s >= 2 ? 'q-O' : 'q-R';
const qRoceClass = r => r == null ? 'q-R' : r === 'inf' || r >= 30 ? 'q-B' : r >= 20 ? 'q-G' : r >= 15 ? 'q-Y' : r >= 10 ? 'q-O' : 'q-R';
const qDebtClass = x => x == null ? '' : x <= 0 ? 'q-B' : x < 1 ? 'q-G' : x < 2 ? 'q-Y' : x < 3 ? 'q-O' : 'q-R';
const qNum = (x, d = 1) => x == null ? '—' : Number(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const qPct = r => r == null ? '—' : r === 'inf' ? 'capital ≤ 0' : `${Math.round(r)}%`;
const qName = r => `<td class="ticker">${r.name} <span class="q-tk">${r.ticker}</span>${r.weights_as === 'ru' ? ' <span class="q-own" title="Judged as a CIS company: the Russian weights and ROE scale">RU weights</span>' : ''}</td>`;
const qScore = s => s == null ? '<td class="q-c" title="REIT / utility: ROCE does not apply, its weight spread over the rest">n/a</td>' : `<td class="q-c ${qScoreClass(s)}">${qNum(s)}</td>`;
const Q_MARKETS = ['ru', 'us', 'eu', 'asia'];
const qYear = r => `${r.year || '—'}${r.ccy && !['USD', 'RUB'].includes(r.ccy) ? `<br><span class="q-sub">sums in ${r.ccy}</span>` : ''}`;
const qMarket = m => ({ ru: 'Russia', us: 'US', eu: 'Europe', asia: 'Asia and CIS' })[m];
// the sums are in each report's currency outside Russia and the US (marked on the row)
const qCcy = m => m === 'ru' ? 'bn ₽' : m === 'us' ? 'bn $' : 'bn';

// widths: optional column widths in % (the Total table: each criterion as wide as its weight)
function qTable(head, rows, widths) {
  const cols = widths ? `<colgroup>${widths.map(w => `<col style="width:${w.toFixed(1)}%">`).join('')}</colgroup>` : '';
  return `<div style="overflow-x:auto"><table class="data-table q-table"${widths ? ' style="table-layout:fixed"' : ''}>${cols}<thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

// what may have made a hand grade stale (erp_valuation/quality_rating.py: signals): to check by hand,
// then marked reviewed -- they don't show again
function qSignals(d, kinds) {
  const pick = r => ({ ...r, signals: (r.signals || []).filter(x => kinds.includes(x.kind)) });
  const rows = Q_MARKETS.filter(m => d[m]).flatMap(m => d[m].map(pick).filter(r => r.signals.length).map(r => ({ ...r, market: m })));
  const nReviewed = rows.reduce((n, r) => n + r.signals.length - qOpen(r).length, 0);
  const list = rows.map(r => ({ ...r, shown: qualityShowReviewed ? r.signals : qOpen(r) })).filter(r => r.shown.length);
  const area = k => ({ mgmt: 'Management', moat: 'Moat', data: 'Data' })[k] || k;
  const toggle = nReviewed ? ` <button class="btn" type="button" id="quality_show_reviewed" style="padding:2px 8px;font-size:0.75rem">${qualityShowReviewed ? 'hide' : 'show'} reviewed (${nReviewed})</button>` : '';
  if (!list.length) return nReviewed ? `<div class="section-title">To check by hand (0)${toggle}</div>` : '';
  const line = (r, x) => {
    const done = qualityReviewed.has(qKey(r, x));
    const text = x.url ? `<a href="${x.url}" target="_blank" rel="noopener">${x.text}</a>` : x.text;
    const btn = mpIsSignedIn ? ` <button class="btn q-review" type="button" data-key="${qKey(r, x).replace(/"/g, '&quot;')}" data-done="${done ? 1 : ''}" style="padding:0 6px;font-size:0.7rem">${done ? 'unmark' : 'reviewed'}</button>` : '';
    return `<div${done ? ' style="opacity:0.45"' : ''}><b>${area(x.kind)}</b>: ${text}${btn}</div>`;
  };
  return `<div class="section-title">To check by hand (${list.reduce((n, r) => n + qOpen(r).length, 0)})${toggle}</div><p class="note">${({ mgmt: 'Filings (SEC) and news (smart-lab) of the last 30 days about the management or the owners.', moat: 'The margin falling, or a strong moat without a high ROCE in the reports.', data: 'Hand-set numbers over half a year old.' })[kinds[0]]} Look, change the grade if needed, mark reviewed.</p>`
    + qTable(['Company', 'Market', 'What changed'], list.map(r => `<tr>${qName(r)}<td>${qMarket(r.market)}</td><td class="q-text">${r.shown.map(x => line(r, x)).join('')}</td></tr>`));
}

function qTotal(d) {
  return Q_MARKETS.filter(m => d[m]).map(m => {
    const rowsM = d[m].map(r => qM(r, d, m)).sort((a, b) => b.total - a.total);
    const w = qW(d, m), p = k => `<br><span class="q-sub">${Math.round(w[k] * 100)}%</span>`;
    return `<div class="section-title">${qMarket(m)}</div>` + qTable(
      ['Company', 'ROCE' + p('roce'), 'Debt' + p('debt'), 'Management' + p('mgmt'), 'Moat' + p('moat'), ...(w.growth ? ['Growth' + p('growth')] : []), ...(w.politics ? ['Politics' + p('politics')] : []), 'Total'],
      rowsM.map(r => `<tr>${qName(r).replace('</td>', qOpen(r).length ? ' <span class="q-check" title="' + qOpen(r).map(x => x.text.replace(/"/g, '&quot;')).join('; ') + '">check</span></td>' : '</td>')}${qScore(r.scores.roce)}${qScore(r.scores.debt)}${qScore(r.scores.mgmt)}${qScore(r.scores.moat)}${w.growth ? qScore(r.scores.growth) : ''}${w.politics ? qScore(r.scores.politics) : ''}<td><b>${Math.round(r.total)}</b></td></tr>`), [24, ...['roce', 'debt', 'mgmt', 'moat', ...(w.growth ? ['growth'] : []), ...(w.politics ? ['politics'] : [])].map(k => 68 * w[k]), 8])
  }).join('');
}

function qMgmt(d) {
  const head = ['Company', 'How the shares appeared<br><span class="q-sub">10%</span>', 'Who runs it<br><span class="q-sub">30%</span>',
    'Major shareholder<br><span class="q-sub">30%</span>', 'Founder today<br><span class="q-sub">10%</span>',
    'How minorities were treated<br><span class="q-sub">20%</span>', 'Score'];
  const table = rows => qTable(head, rows.sort((a, b) => b.mgmt - a.mgmt).map(r =>
    `<tr>${qName(r)}${r.mgmt_cells.map(([c, t]) => `<td class="q-cell q-${c}">${t}</td>`).join('')}<td><b>${qNum(r.mgmt)}</b></td></tr>`));
  const withCells = m => d[m].filter(r => r.mgmt_cells).map(r => qM(r)).map(r => ({ ...r, mgmt: r.scores.mgmt }));
  return qSignals(d, ['mgmt']) + `<p class="note">The lecture's table; the rest of the world answered by the same questions. Cell colour: blue 1, dark green 0.8, green 0.6, yellow 0.4, orange and purple 0.2, red 0; columns weighted 10 / 30 / 30 / 10 / 20.</p>`
    + `<div class="section-title">Russia</div>` + table([...withCells('ru'), ...d.ru_slide_only])
    + ['us', 'eu', 'asia'].filter(m => d[m]).map(m => `<div class="section-title">${qMarket(m)}</div>` + table(withCells(m))).join('');
}

function qRoce(d) {
  return Q_MARKETS.filter(m => d[m]).map(m => {
    const ccy = qCcy(m);
    const cap = m === 'ru' ? 'equity + debt' : 'assets − current liabilities − goodwill';
    const roce = d[m].filter(r => r.kind === 'ROCE' && !r.roce_sub).sort((a, b) => (b.scores.roce ?? -1) - (a.scores.roce ?? -1));
    const subs = d[m].filter(r => r.roce_sub).sort((a, b) => b.scores.roce - a.scores.roce);
    const roe = d[m].filter(r => r.kind !== 'ROCE').sort((a, b) => b.scores.roce - a.scores.roce);
    return `<div class="section-title">${qMarket(m)}</div>` + qTable(
      ['Company', `EBIT, ${ccy}`, `Capital employed<br><span class="q-sub">${cap}</span>`, 'ROCE', 'Capital without cash', 'ROCE without cash', 'Report', 'Score'],
      roce.map(r => `<tr>${qName(r)}<td>${qNum(r.ebit)}</td><td>${qNum(r.cap)}</td><td class="q-c ${qRoceClass(r.roce)}">${qPct(r.roce)}</td>`
        + `<td>${qNum(r.cap_nocash)}</td><td class="q-c ${qRoceClass(r.roce_nocash)}">${qPct(r.roce_nocash)}</td><td>${qYear(r)}</td>`
        + `<td title="${r.basis}"><b>${qNum(r.scores.roce)}</b><br><span class="q-sub"${r.bank_funds ? ` title="${r.bank_funds.what}: ${qNum(r.bank_funds.value)} bn ₽ (${r.bank_funds.date}) out of the debt"` : ''}>${r.roce_sub ? `${r.roce_sub.label}: ${qNum(r.roce_sub.value)}%` : r.roce_exbank != null ? `${r.basis}: ${qPct(r.roce_exbank)}` : r.basis}</span></td></tr>`))
      + (subs.length ? `<p class="note">REITs and utilities: ROCE is low by design for them -- their industry's measure instead, against ~their cost of capital.</p>` + qTable(
        ['Company', 'Measure', 'Value', 'Centre', 'ROCE (for reference)', 'Report', 'Score'],
        subs.map(r => `<tr>${qName(r)}<td class="q-text">${r.roce_sub.label}</td><td class="q-c ${qScoreClass(r.scores.roce)}">${qNum(r.roce_sub.value)}%</td>`
          + `<td>~${qNum(r.roce_sub.center)}%</td><td>${qPct(r.roce)}</td><td>${qYear(r)}</td><td><b>${qNum(r.scores.roce)}</b></td></tr>`)) : '')
      + (roe.length ? `<p class="note">Banks and exchanges: ROE instead of ROCE.</p>` + qTable(['Company', 'ROE', 'Report', 'Score'],
        roe.map(r => `<tr>${qName(r)}<td class="q-c ${qRoceClass(r.ret)}">${qPct(r.ret)}</td><td>${r.year || '—'}</td><td><b>${qNum(r.scores.roce)}</b></td></tr>`)) : '');
  }).join('');
}

// growth: real (less the currency's inflation) revenue growth -- a bank's net income; half the
// three-year yearly rate, half the last year's (erp_valuation/quality_rating.py: growth)
function qGrowth(d) {
  const pc = x => x == null ? '—' : `${x >= 0 ? '+' : ''}${Math.round(x)}%`;
  const cls = (x, i) => x == null ? '' : qScoreClass(10 / (1 + Math.exp(-(x - i - 5) / 3)));
  return `<p class="note">Revenue (banks: net income) less the currency's inflation; half the three-year yearly rate, half the last year's. 5% real a year scores 5, 10% scores 8.4. ${Math.round(d.weights.ru.growth * 100)}% of the total.</p>`
    + Q_MARKETS.filter(m => d[m]).map(m => {
      const rows = d[m].slice().sort((a, b) => b.scores.growth - a.scores.growth);
      return `<div class="section-title">${qMarket(m)}</div>` + qTable(['Company', 'What', 'Years', 'A year, 3 years', 'Last year', 'Inflation', 'Score'],
        rows.map(r => { const g = r.growth; return `<tr>${qName(r)}<td>${g ? (g.metric === 'revenue' ? 'revenue' : 'net income') : 'no reports'}</td><td>${g ? `${g.from}–${g.to}` : '—'}</td>`
          + `<td class="q-c ${g ? cls(g.cagr, g.inflation) : ''}">${g ? pc(g.cagr) : '—'}</td><td class="q-c ${g ? cls(g.last, g.inflation) : ''}">${g ? pc(g.last) : '—'}</td>`
          + `<td>${g ? `${g.inflation}% ${r.ccy || ''}` : '—'}</td><td><b>${qNum(r.scores.growth)}</b></td></tr>`; }));
    }).join('');
}

function qDebt(d) {
  return qSignals(d, ['data']) + Q_MARKETS.filter(m => d[m]).map(m => {
    const ccy = qCcy(m);
    const rows = d[m].filter(r => !r.capital && !r.scores.debt_by_hand).sort((a, b) => (a.nd_ebitda ?? 99) - (b.nd_ebitda ?? 99));
    const banks = d[m].filter(r => r.capital).sort((a, b) => b.scores.debt - a.scores.debt);
    const hand = d[m].filter(r => r.scores.debt_by_hand);
    const head = r => r.capital.ratio - r.capital.min;
    return `<div class="section-title">${qMarket(m)}</div>` + qTable(
      ['Company', `Debt, ${ccy}`, 'Cash', 'Net debt', 'EBITDA', 'Net debt / EBITDA', 'Report', 'Score'],
      rows.map(r => `<tr>${qName(r)}<td${r.debt_note ? ` title="${r.debt_note}"` : ''}>${qNum(r.debt)}${r.debt_note ? '*' : ''}</td><td>${qNum(r.cash)}</td>`
        + `<td>${qNum(r.net_debt)}</td><td>${qNum(r.ebitda)}</td><td class="q-c ${r.debt_regulated || r.debt_telecom ? '' : qDebtClass(r.nd_ebitda)}">${qNum(r.nd_ebitda)}${r.debt_regulated ? '<br><span class="q-sub">REIT / utility</span>' : r.debt_telecom ? '<br><span class="q-sub">telecom</span>' : ''}</td><td>${qYear(r)}</td>`
        + `<td><b>${qNum(r.scores.debt)}</b></td></tr>`))
      + (banks.length ? `<p class="note">Banks: debt is their raw material. Instead: capital adequacy over its minimum with buffers.</p>` + qTable(
        ['Bank', 'Capital adequacy', 'Minimum', 'Headroom, pp', 'Ratio', 'As of', 'Score'],
        banks.map(r => `<tr>${qName(r)}<td>${qNum(r.capital.ratio)}%</td><td>${qNum(r.capital.min)}%</td>`
          + `<td class="q-c ${qScoreClass(r.scores.debt)}">${qNum(head(r))}</td><td class="q-text">${r.capital.what}</td>`
          + `<td><a href="${r.capital.source}" target="_blank" rel="noopener">${r.capital.date}</a></td><td><b>${qNum(r.scores.debt)}</b></td></tr>`)) : '')
      + (hand.length ? `<p class="note">No numbers in the reports: scored by hand.</p>` + qTable(['Company', 'Why', 'Score'],
        hand.map(r => `<tr>${qName(r)}<td class="q-text">${r.debt_hand_note || ''}</td><td><b>${qNum(r.scores.debt)}</b></td></tr>`)) : '');
  }).join('') + `<p class="note">REITs and utilities: income regulated or in long leases, so the score's centre is 6.5× EBITDA, not 2×; telecoms 3.5×. Caterpillar, IBM: without their lending arms. US banks: centre 0.5 pp (the Fed's stress buffer is in their minimum). * see the cell's tooltip.</p>`;
}

function qMoat(d) {
  const head = ['Company', 'What it is', 'Source of the edge<br><span class="q-sub">30%</span>', 'How long it holds<br><span class="q-sub">25%</span>',
    'Competitors<br><span class="q-sub">20%</span>', 'Pricing power<br><span class="q-sub">25%</span>', 'Score'];
  return qSignals(d, ['moat']) + `<p class="note">By hand: reports have no moat. Four questions, a colour each (blue 1, dark green 0.8, green 0.6, yellow 0.4, orange 0.2, red 0), weighted 30 / 25 / 20 / 25.</p>`
    + Q_MARKETS.filter(m => d[m]).map(m => `<div class="section-title">${qMarket(m)}</div>` + qTable(head,
      [...d[m]].sort((a, b) => b.scores.moat - a.scores.moat || a.name.localeCompare(b.name)).map(r =>
        `<tr>${qName(r)}<td class="q-text"><b>${r.moat[0]}</b>: ${r.moat[1]}</td>`
        + (r.moat_cells || []).map(([c, t]) => `<td class="q-cell q-${c}">${t}</td>`).join('')
        + `<td><b>${qNum(r.scores.moat)}</b></td></tr>`))).join('');
}

// Russia only: what the end of the war and of the sanctions would bring -- a scenario bet, not quality
function qPolitics(d) {
  const head = ['Company', 'The fighting stops<br><span class="q-sub">40%</span>', 'Key rate and risk premium falling<br><span class="q-sub">35%</span>',
    'Sanctions lifted<br><span class="q-sub">15%</span>', 'Western competitors back<br><span class="q-sub">10%</span>', 'Score'];
  return `<p class="note">Russia only, 35% of the total: a bet on the end of the war and of the sanctions, not quality. By hand, a colour each (blue 1 … red 0).</p>`
    + `<div class="section-title">Russia</div>` + qTable(head, [...d.ru].filter(r => r.politics_cells).sort((a, b) => b.scores.politics - a.scores.politics).map(r =>
      `<tr>${qName(r)}${r.politics_cells.map(([c, t]) => `<td class="q-cell q-${c}">${t}</td>`).join('')}<td><b>${qNum(r.scores.politics)}</b></td></tr>`));
}

function qDraw() {
  const d = qualityData;
  document.querySelectorAll('#quality_views .btn').forEach(b => b.classList.toggle('primary', b.dataset.view === qualityView));
  const body = { total: qTotal, mgmt: qMgmt, roce: qRoce, debt: qDebt, moat: qMoat, growth: qGrowth, politics: qPolitics }[qualityView](d);
  document.getElementById('quality_body').innerHTML = body;
  const t = document.getElementById('quality_show_reviewed');
  if (t) t.addEventListener('click', () => { qualityShowReviewed = !qualityShowReviewed; qDraw(); });
  document.querySelectorAll('#quality_body .q-review').forEach(b => b.addEventListener('click', () => qReview(b.dataset.key, !b.dataset.done)));
}

async function qReview(key, done) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;
  const { error } = done
    ? await sb.from('quality_signal_reviews').upsert({ user_id: session.user.id, signal_key: key })
    : await sb.from('quality_signal_reviews').delete().eq('signal_key', key);
  if (error) { alert(`Not saved: ${error.message}`); return; }
  if (done) qualityReviewed.add(key); else qualityReviewed.delete(key);
  qDraw();
}

async function qLoadReviewed() {
  if (!mpIsSignedIn) return;
  const { data, error } = await sb.from('quality_signal_reviews').select('signal_key');
  if (!error) qualityReviewed = new Set((data || []).map(x => x.signal_key));
}

async function mpRenderQuality() {
  const status = document.getElementById('quality_status');
  if (!qualityData) {
    try {
      const res = await fetch('data/quality_rating.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status);
      qualityData = await res.json();
    } catch (e) {
      status.textContent = `data/quality_rating.json not loaded (${e.message})`;
      return;
    }
    document.getElementById('quality_views').innerHTML = Q_VIEWS.map(([k, t]) => `<button class="btn" type="button" data-view="${k}">${t}</button>`).join('');
    document.querySelectorAll('#quality_views .btn').forEach(b => b.addEventListener('click', () => { qualityView = b.dataset.view; qDraw(); }));
    const views = document.getElementById('quality_views');
    views.insertAdjacentHTML('beforeend', `<label style="margin-left:12px" title="A hired CEO 8+ years at the helm with a ROCE / ROE score 8+ (yellow), or one who rebuilt the company and runs it like an owner (green: Gref at Sber, Nadella at Microsoft…), instead of red for who runs it. Off: the lecture's rule as it is."><input type="checkbox" id="quality_long_ceo"${qualityLongCeo ? ' checked' : ''}> count long-serving CEOs with results</label>`);
    views.insertAdjacentHTML('beforeend', `<label style="margin-left:12px" title="Russia: the end of the war and of the sanctions, 35% of the total. Off: Russia's weights as before it (ROCE 30, moat 20, management 20, debt 20, growth 10)."><input type="checkbox" id="quality_politics"${qualityPolitics ? ' checked' : ''}> count politics (Russia)</label>`);
    document.getElementById('quality_politics').addEventListener('change', e => {
      qualityPolitics = e.target.checked;
      try { localStorage.setItem('quality_politics', qualityPolitics ? '1' : '0'); } catch (err) { /* no storage */ }
      qDraw();
    });
    document.getElementById('quality_long_ceo').addEventListener('change', e => {
      qualityLongCeo = e.target.checked;
      try { localStorage.setItem('quality_long_ceo', qualityLongCeo ? '1' : '0'); } catch (err) { /* no storage */ }
      qDraw();
    });
    status.textContent = `Reports as of ${qualityData.updated}.`;
  }
  await qLoadReviewed();
  qDraw();
}
