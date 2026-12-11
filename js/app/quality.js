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
  // a country risk (China) is points off the total, kept when the switches recount it
  // ...and a failed S&P 500 earnings rule halves it (profit_fail_factor)
  const total = w ? (10 * ['roce', 'debt', 'mgmt', 'moat', 'politics', 'profit'].reduce((t, k) => t + (w[k] || 0) * (scores[k] || 0), 0) - (r.country_risk ? r.country_risk.points : 0))
    * (scores.profit === 0 ? (d.profit_fail_factor ?? 1) : 1) : r.total;
  return { ...r, total, scores, mgmt_cells: strict ? r.mgmt_cells_strict : r.mgmt_cells };
};
// the profit cell's tip: the twelve months' and the last period's net income, bn of the report's currency
const qProfitTip = r => { const p = r.profit || {}; return `Net income, last 12 months: ${qNum(p.ltm, 2)}; last ${p.period ? 'period (' + p.period + ')' : 'quarter: not reported (twice a year)'}: ${qNum(p.last, 2)} bn ${r.ccy || ''} (${p.src || ''})`; };
// the S&P 500's earnings rule's cell: the last 4 quarters' net income and the last quarter's above zero
const qProf = r => r.scores.profit == null ? '<td class="q-c" title="No quarterly figures">—</td>'
  : `<td class="q-c ${qScoreClass(r.scores.profit)}" title="${qProfitTip(r)}">${r.scores.profit ? 'yes' : 'no'}</td>`;
const qKey = (r, x) => `${r.ticker}|${x.kind}|${x.url || x.text}`;
const qOpen = r => (r.signals || []).filter(x => !qualityReviewed.has(qKey(r, x)));

const Q_VIEWS = [['total', 'Total'], ['mgmt', 'Management'], ['roce', 'ROCE'], ['debt', 'Debt'], ['moat', 'Moat'], ['politics', 'Politics']];

// slide-like colours: 8..10 blue, 6..8 green, 4..6 yellow, 2..4 orange, 0..2 red
const qScoreClass = s => s >= 8 ? 'q-B' : s >= 6 ? 'q-G' : s >= 4 ? 'q-Y' : s >= 2 ? 'q-O' : 'q-R';
const qRoceClass = r => r == null ? 'q-R' : r === 'inf' || r >= 30 ? 'q-B' : r >= 20 ? 'q-G' : r >= 15 ? 'q-Y' : r >= 10 ? 'q-O' : 'q-R';
const qDebtClass = x => x == null ? '' : x <= 0 ? 'q-B' : x < 1 ? 'q-G' : x < 2 ? 'q-Y' : x < 3 ? 'q-O' : 'q-R';
const qNum = (x, d = 1) => x == null ? '—' : Number(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const qPct = r => r == null ? '—' : r === 'inf' ? 'capital ≤ 0' : `${Math.round(r)}%`;
const qName = r => `<td class="ticker">${r.name} <span class="q-tk">${r.ticker}</span>${r.country_risk ? ` <span class="q-own" title="${r.country_risk.why}">${r.country_risk.country} −${r.country_risk.points}</span>` : ''}${r.weights_as === 'ru' ? ' <span class="q-own" title="Judged as a CIS company: the Russian weights and ROE scale">RU weights</span>' : ''}</td>`;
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
    const w = qW(d, m), p = k => `<br><span class="q-sub">${Math.round((w[k] || 0) * 100)}%</span>`;
    // the S&P 500's earnings rule: the last 4 quarters' net income and the last quarter's above zero (10, else 0)
    return `<div class="section-title">${qMarket(m)}</div>` + qTable(
      ['Company', 'ROCE' + p('roce'), 'Debt' + p('debt'), 'Management' + p('mgmt'), 'Moat' + p('moat'), ...(w.politics ? ['Politics' + p('politics')] : []), `<span title="S&amp;P 500 rule: net income of the last 4 quarters and of the last quarter above zero; 'no' multiplies the total by ${d.profit_fail_factor ?? 1}">Profit</span>` + (d.profit_fail_factor != null && d.profit_fail_factor !== 1 ? `<br><span class="q-sub">no: ×${d.profit_fail_factor}</span>` : p('profit')), 'Total'],
      rowsM.map(r => `<tr>${qName(r).replace('</td>', qOpen(r).length ? ' <span class="q-check" title="' + qOpen(r).map(x => x.text.replace(/"/g, '&quot;')).join('; ') + '">check</span></td>' : '</td>')}${qScore(r.scores.roce)}${qScore(r.scores.debt)}${qScore(r.scores.mgmt)}${qScore(r.scores.moat)}${w.politics ? qScore(r.scores.politics) : ''}${qProf(r)}<td><b>${Math.round(r.total)}</b></td></tr>`), [24, ...['roce', 'debt', 'mgmt', 'moat', ...(w.politics ? ['politics'] : [])].map(k => 62 * w[k]), 6, 8])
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
      roce.map(r => `<tr>${qName(r)}<td${r.one_off ? ` title="${mpEscapeHtml(r.one_off)}"` : ''}>${qNum(r.ebit)}${r.one_off ? '<br><span class="q-sub">less one-off</span>' : ''}</td><td>${qNum(r.cap)}</td><td class="q-c ${qRoceClass(r.roce)}">${qPct(r.roce)}</td>`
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

// ---------- Foreign selection: the quality rating turned into a basket of foreign stocks ----------
// The foreign companies without a red (< 2) or orange (< 4) score -- the held ones stay whatever their colours;
// each GICS sector gets its share of today's US Stocks basket (US_TICKERS / US_SECTORS, valuation.js: the
// sector split is a choice); inside a sector a quality threshold (at least the best 3 not held), a limit on the
// count, the share split by a curve of the quality, optionally tilted by the price (earnings yield against the
// usual one for its measure: ×√, ×0.5..×2, no bonus for a country risk -- Tencent), then a minimal position and a
// cap on the largest, both kept inside the sector. Each share beside its value when "remember" was pressed.
const QS_CURVES = [['A', '(Q/80)³', q => Math.pow(q / 80, 3)], ['B', '(Q/80)⁸', q => Math.pow(q / 80, 8)],
  ['E', '(Q/80)¹⁶', q => Math.pow(q / 80, 16)], ['F', '(Q/80)²⁴', q => Math.pow(q / 80, 24)], ['EQ', 'equal', () => 1]];
const QS_OPTS = {
  th: [[0, 'none'], [75, '75+'], [80, '80+'], [85, '85+']],
  mx: [[0, 'no limit'], [10, '10'], [8, '8'], [5, '5']],
  curve: QS_CURVES.map(([k, n]) => [k, `${k === 'EQ' ? '' : k + ' '}${n}`]),
  tilt: [[0, 'off'], [1, 'on: × √(vs usual), ×0.5..×2']],
  mp: [[0, 'none'], [0.5, '0.5%'], [1, '1%']],
  cap: [[0, 'none'], [5, '5%'], [4, '4%']],
};
// the chosen variant (03.12.2026)
const QS_DEFAULT = { th: 85, mx: 5, curve: 'B', tilt: 1, mp: 1, cap: 5 };
const QS_LABEL = { th: 'Quality threshold in a sector', mx: 'At most in a sector', curve: 'Split a sector by', tilt: 'Price tilt', mp: 'Minimal position', cap: 'Largest position' };
let qsState = { ...QS_DEFAULT };
try { qsState = { ...QS_DEFAULT, ...JSON.parse(localStorage.getItem('qsel_state') || '{}') }; } catch (e) { /* defaults */ }
let qsBase = null;        // the remembered portfolio, for "was"
let qsHeld = null;        // the foreign stocks held now (portfolio_value_usd), loaded once when signed in
// the sector minimum's choices, both selections; -1: every sector equal (100% over the number of sectors)
const QS_SMIN = [[0, 'none'], [1, '1%'], [2, '2%'], [3, '3%'], [4, '4%'], [5, '5%'], [6, '6%'], [7, '7%'], [8, '8%'], [-1, 'equal']];
const qsSmin = (v, n) => v === -1 ? 100 / Math.max(1, n) : v;
// "at most in a sector": past the best mx not held of a sector (by quality) out of pass; the held ones stay
function qsAtMost(rows, pass, mx, isHeld) {
  if (!mx) return;
  for (const sec of new Set(rows.map(x => x.sec)))
    rows.filter(x => x.sec === sec && pass.has(x) && !isHeld(x)).sort((a, b) => b.q - a.q).slice(mx)
      .forEach(x => { pass.delete(x); x.why = [`beyond ${mx} in a sector`]; x.filled = false; });
}
const qsRed = s => s != null && s < 2, qsOrange = s => s != null && s >= 2 && s < 4;
// the other way (the checkbox "By quality, as the Russian selection", 12.12.2026): no sector budgets; every company's
// share by the quality curve over all of them, filtered as the Russian one (held ones never dropped, at least N a
// sector made up with the best of the filtered-out), every sector up to a minimum, then the minimal position and the
// cap. Its panel is the Russian one's
const QF_OPTS = {
  curve: ['Quality curve', QS_CURVES.map(([k, n]) => [k, `${k === 'EQ' ? '' : k + ' '}${n}`])],
  smin: ['Sector minimum', QS_SMIN],
  red: ['Drop red (< 2)', [[0, 'no'], [1, 'yes']]],
  orange: ['Drop orange (< 4)', [[0, 'no'], [1, 'yes']]],
  th: ['Quality at least', [[0, 'any'], [50, '50'], [60, '60'], [65, '65'], [70, '70'], [75, '75'], [80, '80'], [85, '85'], [90, '90']]],
  minN: ['At least in a sector', [[0, 'none'], [1, '1'], [2, '2'], [3, '3']]],
  mx: ['At most in a sector', [[0, 'no limit'], [10, '10'], [8, '8'], [5, '5'], [3, '3']]],
  tilt: ['Price tilt', [[0, 'off'], [1, 'on: × √(vs usual), ×0.5..×2']]],
  mp: ['Minimal position', [[0, 'none'], [0.5, '0.5%'], [1, '1%']]],
  cap: ['Largest position', [[0, 'none'], [5, '5%'], [4, '4%']]],
};
// the Russian selection's chosen variant (03.12.2026); no minimal position and no cap, as it had none
const QF_DEFAULT = { curve: 'E', smin: 2, red: 1, orange: 1, th: 70, minN: 3, mx: 0, tilt: 1, mp: 0, cap: 0 };
let qsVsBase = false;  // "Compare with today's base" pressed (the checkbox's way): the US Stocks basket's base weights
let qfState = { ...QF_DEFAULT };
try { qfState = { ...QF_DEFAULT, ...JSON.parse(localStorage.getItem('qfsel_state') || '{}') }; } catch (e) { /* defaults */ }
let qsByQ = false;
try { qsByQ = localStorage.getItem('qsel_byq') === '1'; } catch (e) { /* off */ }

// companies taken out of both selections by hand (the × beside a name), held ones too; this browser's
let qsExcluded = new Set();
try { qsExcluded = new Set(JSON.parse(localStorage.getItem('qsel_excluded') || '[]')); } catch (e) { /* none */ }
const qsExSave = () => { try { localStorage.setItem('qsel_excluded', JSON.stringify([...qsExcluded])); } catch (e) { /* no storage */ } };
const qsXBtn = t => ` <button type="button" class="q-x" data-qx="${t}" title="Take out of the selection">×</button>`;
// the line under a selection: what was taken out by hand, each with a button to bring it back
const qsExLine = rows => {
  const ex = rows.filter(r => qsExcluded.has(r.ticker));
  return ex.length ? `<p class="note">Taken out by hand: ${ex.map(r => `${r.name} <button type="button" class="btn" data-qx-back="${r.ticker}">bring back</button>`).join(' ')}</p>` : '';
};

async function qsLoadHeld() {
  if (qsHeld || !mpIsSignedIn) return;
  const { data, error } = await sb.from('portfolio_value_usd').select('ticker, asset_class, value_usd');
  if (!error) qsHeld = new Set((data || []).filter(r => r.asset_class === 'us_stock' && Number(r.value_usd) > 0).map(r => r.ticker));
}

function qsCompute(d) {
  const held = qsHeld || new Set();
  const all = ['us', 'eu', 'asia'].flatMap(m => d[m] || []).filter(r => r.sector);
  // the usual yield: the median of each measure over all the foreign rated companies
  const ys = {};
  all.forEach(r => { const v = r.value; if (v && v.yield > 0) (ys[v.metric] ??= []).push(v.yield); });
  const med = Object.fromEntries(Object.entries(ys).map(([k, v]) => { v.sort((a, b) => a - b); const n = v.length; return [k, n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2]; }));
  const rows = all.filter(r => !qsExcluded.has(r.ticker)).map(r => {
    const s = r.scores, ks = ['roce', 'debt', 'mgmt', 'moat'];
    const v = r.value, rel = v && v.yield > 0 && med[v.metric] ? v.yield / med[v.metric] : null;
    return { r, t: r.ticker, q: r.total, sec: r.sector, mine: held.has(r.ticker), red: ks.filter(k => qsRed(s[k])), orange: ks.filter(k => qsOrange(s[k])), rel };
  });
  if (qsByQ) return qsComputeByQ(rows, med);
  const cut = rows.filter(x => (x.red.length || x.orange.length) && !x.mine);
  const ok = rows.filter(x => !cut.includes(x));
  // each sector's budget: today's basket
  const budget = {};
  US_TICKERS_BASE.forEach(([t, w]) => { const s = Object.keys(US_SECTORS_BASE).find(k => US_SECTORS_BASE[k].includes(t)); if (s) budget[s] = (budget[s] || 0) + w; });
  const f = QS_CURVES.find(c => c[0] === qsState.curve)[2];
  const bySec = {}, below = {};
  for (const sec of Object.keys(budget)) {
    const list = ok.filter(x => x.sec === sec).sort((a, b) => b.q - a.q), fresh = list.filter(x => !x.mine);
    const n = Math.max(Math.min(3, fresh.length), fresh.filter(x => x.q >= qsState.th).length);
    const keep = new Set(fresh.slice(0, qsState.mx ? Math.min(n, qsState.mx) : n));
    bySec[sec] = list.filter(x => x.mine || keep.has(x));
    below[sec] = fresh.filter(x => !keep.has(x));
    const raw = x => f(x.q) * (qsState.tilt && x.rel ? Math.min(x.r.country_risk ? 1 : 2, Math.max(0.5, Math.sqrt(x.rel))) : 1);
    const tot = bySec[sec].reduce((a, x) => a + raw(x), 0);
    bySec[sec].forEach(x => { x.inSec = tot ? 100 * raw(x) / tot : 0; });
  }
  const live = Object.keys(budget).filter(k => bySec[k].length);
  const gone = Object.keys(budget).filter(k => !bySec[k].length);
  const scale = 100 / live.reduce((a, k) => a + budget[k], 0);
  const stk = live.flatMap(k => bySec[k].map(x => ({ x, t: x.t, sec: k, w: budget[k] * scale * x.inSec / 100 })));
  return qsFinish(stk, live, { bySec, below, cut, med, gone, budget }, qsState.mp, qsState.cap);
}

// the minimal position and the cap, both kept inside the sector; the sectors' sums
function qsFinish(stk, live, rest, mp, cap, smin = 0) {
  // the minimal position: the smallest one below it (not held) out, one at a time, its share to its sector
  for (let i = 0; mp && i < 300; i++) {
    const out = stk.filter(y => !y.x.mine && y.w < mp).sort((a, b) => a.w - b.w)[0];
    if (!out) break;
    const rest = stk.filter(y => y.sec === out.sec && y !== out);
    if (!rest.length) break;
    const sum = rest.reduce((a, y) => a + y.w, 0);
    rest.forEach(y => { y.w += out.w * y.w / sum; });
    stk = stk.filter(y => y !== out);
  }
  // the cap: the excess to the rest of the sector (or of all, if the sector is at the cap everywhere); never below
  // an equal share, or the weights would no longer reach 100% (15 stocks can't all be at 5%)
  // and a sector's few never below its minimum: one energy company alone holds the energy's 8%, not the cap's 5%
  if (cap) cap = Math.max(cap, 100 / Math.max(1, stk.length));
  const nIn = {};
  stk.forEach(y => { nIn[y.sec] = (nIn[y.sec] || 0) + 1; });
  const capOf = y => Math.max(cap, smin / nIn[y.sec]);
  for (let i = 0; cap && i < 50; i++) {
    const over = stk.filter(y => y.w > capOf(y) + 1e-9);
    if (!over.length) break;
    for (const o of over) {
      const ex = o.w - capOf(o); o.w = capOf(o);
      let to = stk.filter(y => y.sec === o.sec && y.w < capOf(y) - 1e-9);
      if (!to.length) to = stk.filter(y => y.w < capOf(y) - 1e-9);
      const sum = to.reduce((a, y) => a + y.w, 0);
      to.forEach(y => { y.w += ex * y.w / sum; });
    }
  }
  stk.sort((a, b) => b.w - a.w);
  const secW = live.map(k => ({ k, w: stk.filter(y => y.sec === k).reduce((a, y) => a + y.w, 0) })).sort((a, b) => b.w - a.w);
  return { stk, secW, live, ...rest };
}

// the checkbox's way (QF_OPTS): the Russian selection's steps on the foreign companies
function qsComputeByQ(rows, med) {
  const K = ['roce', 'debt', 'mgmt', 'moat'], st = qfState;
  rows.forEach(x => {
    const s = x.r.scores;
    x.why = [...new Set([...(st.red ? K.filter(k => qsRed(s[k])).map(k => 'red ' + k) : []), ...(st.orange ? K.filter(k => qsOrange(s[k])).map(k => 'orange ' + k) : []),
      ...(st.th && x.q < st.th ? [`quality < ${st.th}`] : [])])];
    x.filled = false;
  });
  const pass = new Set(rows.filter(x => x.mine || !x.why.length));
  if (st.minN) for (const sec of new Set(rows.map(x => x.sec))) {
    const inS = rows.filter(x => x.sec === sec), have = inS.filter(x => pass.has(x)).length;
    inS.filter(x => !pass.has(x)).sort((a, b) => b.q - a.q).slice(0, Math.max(0, st.minN - have)).forEach(x => { pass.add(x); x.filled = true; });
  }
  qsAtMost(rows, pass, st.mx, x => x.mine);
  const ok = rows.filter(x => pass.has(x));
  const f = QS_CURVES.find(c => c[0] === st.curve)[2];
  const tilt = x => st.tilt && x.rel ? Math.min(x.r.country_risk ? 1 : 2, Math.max(0.5, Math.sqrt(x.rel))) : 1;
  const raw = ok.map(x => f(x.q) * tilt(x)), sum = raw.reduce((a, b) => a + b, 0) || 1;
  ok.forEach((x, i) => { x.w0 = 100 * raw[i] / sum; });
  const live = [...new Set(ok.map(x => x.sec))];
  const S = Object.fromEntries(live.map(k => [k, ok.filter(x => x.sec === k).reduce((a, x) => a + x.w0, 0)]));
  const T = { ...S }, sm = qsSmin(st.smin, live.length);
  // every sector up to the minimum, taken from the sectors above it pro rata to their excess
  if (sm) for (let i = 0; i < 50; i++) {
    const low = live.filter(k => T[k] < sm - 1e-9);
    if (!low.length) break;
    const need = low.reduce((a, k) => a + sm - T[k], 0);
    low.forEach(k => { T[k] = sm; });
    const high = live.filter(k => T[k] > sm + 1e-9), ex = high.reduce((a, k) => a + T[k] - sm, 0);
    if (ex <= 0) break;
    high.forEach(k => { T[k] -= need * (T[k] - sm) / ex; });
  }
  const bySec = {}, below = {};
  live.forEach(k => {
    bySec[k] = ok.filter(x => x.sec === k);
    bySec[k].forEach(x => { x.inSec = S[k] ? 100 * x.w0 / S[k] : 0; });
    below[k] = rows.filter(x => x.sec === k && !pass.has(x) && !x.why.some(w => w.startsWith('red') || w.startsWith('orange')));
  });
  const stk = ok.map(x => ({ x, t: x.t, sec: x.sec, w: x.w0 * T[x.sec] / S[x.sec] }));
  // out for a red or an orange score (the quality's below is shown under each sector)
  const cut = rows.filter(x => !pass.has(x) && x.why.some(w => w.startsWith('red') || w.startsWith('orange')));
  cut.forEach(x => { x.red = x.why.filter(w => w.startsWith('red')).map(w => w.slice(4)); x.orange = x.why.filter(w => w.startsWith('orange')).map(w => w.slice(7)); });
  return qsFinish(stk, live, { bySec, below, cut, med, gone: [], budget: null }, st.mp, st.cap, sm);
}

// a ring with its list; "was" against the remembered portfolio
function qsRing(title, parts, center, was) {
  const R = 100, r = 60, cx = 110, cy = 110;
  const p = (rr, a) => `${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`;
  let a0 = -Math.PI / 2, s = '';
  for (const x of parts) {
    const a1 = a0 + 2 * Math.PI * x.w / 100, big = a1 - a0 > Math.PI ? 1 : 0;
    const tip = (x.tip || `${x.k}: ${x.w.toFixed(1)}%`).replace(/"/g, '&quot;');
    s += `<path class="qs-slice" data-k="${String(x.k).replace(/"/g, '&quot;')}" data-tip="${tip}" d="M${p(R, a0)} A${R},${R} 0 ${big} 1 ${p(R, a1)} L${p(r, a1)} A${r},${r} 0 ${big} 0 ${p(r, a0)} Z" fill="${x.col}" stroke="#0d1117" stroke-width="1"></path>`;
    a0 = a1;
  }
  const li = parts.map(x => {
    const b = was ? was[x.k] : undefined, dd = b == null ? null : x.w - b;
    const em = !was ? '' : b == null ? '<em class="up">new</em>' : Math.abs(dd) < 0.05 ? '<em>=</em>' : `<em class="${dd > 0 ? 'up' : 'down'}">was ${b < 1 ? b.toFixed(2) : b.toFixed(1)}</em>`;
    return `<li><i style="background:${x.col}"></i><span>${x.label || x.k}</span><b>${x.w < 1 ? x.w.toFixed(2) : x.w.toFixed(1)}%</b>${em}</li>`;
  }).join('');
  return `<div class="qs-ring"><div class="qs-h">${title}</div><svg viewBox="0 0 220 220" role="img" aria-label="${title}">${s}<text x="${cx}" y="${cy + 5}" text-anchor="middle" fill="#c9d1d9" font-size="14" font-weight="600">${center}</text></svg><ul>${li}</ul></div>`;
}

// one set of widths, %, for every sector's table: the columns line up from one sector to the next
const QS_WIDTHS = [26, 7.5, 7.5, 7.5, 7.5, 5.5, 6.5, 7.5, 8, 9, 9];
function qSelection(d) {
  const c = qsCompute(d);
  // "Compare with today's base": the US Stocks basket's base weights, each in its sector
  let was = qsBase;
  if (qsByQ && qsVsBase) {
    const tot = US_TICKERS_BASE.reduce((a, [, w]) => a + w, 0), secOf = t => Object.keys(US_SECTORS_BASE).find(k => US_SECTORS_BASE[k].includes(t));
    const stk = Object.fromEntries(US_TICKERS_BASE.map(([t, w]) => [t, 100 * w / tot])), sec = {};
    US_TICKERS_BASE.forEach(([t]) => { const k = secOf(t); if (k) sec[k] = (sec[k] || 0) + stk[t]; });
    const inSec = Object.fromEntries(US_TICKERS_BASE.map(([t]) => { const k = secOf(t); return [t, k && sec[k] ? 100 * stk[t] / sec[k] : 0]; }));
    was = { stk, sec, inSec, n: US_TICKERS_BASE.length };
  }
  // in a sector: the final shares, after the minimal position and the cap
  const secSum = Object.fromEntries(c.secW.map(y => [y.k, y.w]));
  c.live.forEach(k => c.bySec[k].forEach(x => { const y = c.stk.find(z => z.t === x.t); x.fin = y && secSum[k] ? 100 * y.w / secSum[k] : null; }));
  const now = { stk: Object.fromEntries(c.stk.map(y => [y.t, y.w])), sec: Object.fromEntries(c.secW.map(y => [y.k, y.w])), inSec: {}, n: c.stk.length };
  c.live.forEach(k => c.bySec[k].forEach(x => { if (x.fin != null) now.inSec[x.t] = x.fin; }));
  if (!qsBase) qsBase = now;
  if (!was) was = qsBase;
  window.__qsNow = now;
  const byQ = `<label class="qs-opt" title="On: as the Russian selection: every company by the quality curve, filtered, each sector up to a minimum. Off: each sector keeps its share of the US Stocks basket"><input type="checkbox" id="qs_byq"${qsByQ ? ' checked' : ''}> By quality, as the Russian selection</label>`;
  const bar = byQ + (qsByQ
    ? Object.entries(QF_OPTS).map(([k, [lbl, vals]]) => `<span class="qs-opt"><span>${lbl}:</span>${vals.map(([v, n]) =>
      `<button type="button" class="btn${qfState[k] === v ? ' primary' : ''}" data-qf="${k}" data-v="${v}">${n}</button>`).join('')}</span>`).join('')
    : Object.keys(QS_OPTS).map(k => `<span class="qs-opt"><span>${QS_LABEL[k]}:</span>${QS_OPTS[k].map(([v, n]) =>
      `<button type="button" class="btn${qsState[k] === v ? ' primary' : ''}" data-qs="${k}" data-v="${v}">${n}</button>`).join('')}</span>`).join(''))
    + `<span class="qs-opt"><button type="button" class="btn" id="qs_remember">Remember for comparison</button>${qsByQ ? `<button type="button" class="btn" id="qs_vsbase">${qsVsBase ? 'Compare with what was' : "Compare with today's base"}</button>` : ''}<button type="button" class="btn" id="qs_reset">Defaults</button></span>`;
  const col = i => `hsl(${(i * 137.508 + 210) % 360}, 62%, 56%)`;
  const fw = w => (w < 1 ? w.toFixed(2) : w.toFixed(1)) + '%';
  const secParts = c.secW.map(y => ({ k: y.k, w: y.w, col: MP_SECTOR_COLORS[y.k] || '#5c6470',
    tip: `<b>${y.k}</b>: ${fw(y.w)}<br>` + c.stk.filter(z => z.sec === y.k).map(z => `${z.t} ${fw(z.w)}`).join('<br>') }));
  const colOf = Object.fromEntries(c.stk.map((y, i) => [y.t, col(i)]));
  const stkParts = c.stk.map((y, i) => ({ k: y.t, label: `${y.t}${y.x.mine ? ' · held' : ''}`, w: y.w, col: col(i),
    tip: `<b>${y.x.r.name}</b> (${y.t})${y.x.mine ? ' · held' : ''}: ${fw(y.w)}<br>${y.sec}, quality ${Math.round(y.x.q)}${y.x.rel ? `, price ×${y.x.rel.toFixed(2)} vs usual` : ''}` }));
  const head = `<div class="section-title">Portfolio: ${c.stk.length} stocks${was.n !== c.stk.length ? ` (was ${was.n})` : ''}, ${c.secW.length} sectors`
    + (c.gone.length && c.budget ? ` <span class="q-sub">· no company left in ${c.gone.join(', ')}: its ${c.gone.map(k => c.budget[k]).join(', ')}% of the basket shared out</span>` : '') + '</div>';
  const rings = `<div class="qs-rings">${qsRing('By sector', secParts, `${c.secW.length} sectors`, was && was.sec)}${qsRing('By stock', stkParts, `${c.stk.length} stocks`, was && was.stk)}</div>`;
  const wIn = Object.fromEntries(c.stk.map(y => [y.t, y.w]));
  const sections = c.live.slice().sort((a, b) => c.bySec[b].length - c.bySec[a].length).map(sec => {
    const list = c.bySec[sec].slice().sort((a, b) => b.q - a.q);
    const rowsH = list.map(x => {
      const b = was && was.inSec ? was.inSec[x.t] : undefined, dd = b == null || x.fin == null ? null : x.fin - b;
      const em = !was || x.fin == null ? '' : b == null ? ' <em class="up">new</em>' : Math.abs(dd) < 0.05 ? '' : ` <em class="${dd > 0 ? 'up' : 'down'}">was ${b.toFixed(1)}</em>`;
      const th = qsByQ ? qfState.th : qsState.th;
      const tag = (x.mine ? ` <span class="q-own">held</span>${x.red.length ? ' <span class="q-check">red</span>' : x.orange.length ? ' <span class="q-check">orange</span>' : x.q < th ? ' <span class="q-own">below threshold</span>' : ''}` : '')
        + (x.filled ? ' <span class="q-own">to make up the sector</span>' : '') + qsXBtn(x.t);
      const v = x.r.value;
      return `<tr>${qName(x.r).replace('</td>', tag + '</td>')}${qScore(x.r.scores.roce)}${qScore(x.r.scores.debt)}${qScore(x.r.scores.mgmt)}${qScore(x.r.scores.moat)}${qProf(x.r)}<td><b>${Math.round(x.q)}</b></td>`
        + `<td title="${v ? v.metric : ''}">${v && v.yield != null ? v.yield.toFixed(1) + '%' : '—'}</td><td class="${x.r.country_risk ? '' : x.rel >= 1.3 ? 'pos' : x.rel <= 0.7 ? 'neg' : ''}">${x.rel ? '×' + x.rel.toFixed(2) : '—'}${x.r.country_risk ? ' *' : ''}</td>`
        + `<td class="qs-w">${x.fin == null ? `<span class="q-sub">out: under ${qsState.mp}%</span>` : x.fin.toFixed(1) + '%' + em}</td><td><b>${wIn[x.t] != null ? (wIn[x.t] < 1 ? wIn[x.t].toFixed(2) : wIn[x.t].toFixed(1)) + '%' : '—'}</b></td></tr>`;
    }).join('');
    const bl = c.below[sec].length ? `<p class="note">Below the threshold or the limit: ${c.below[sec].map(x => `${x.r.name} ${Math.round(x.q)}`).join(', ')}</p>` : '';
    const inS = list.filter(x => x.fin != null).sort((a, b) => b.fin - a.fin);
    const parts = inS.map(x => ({ k: x.t, w: x.fin, col: colOf[x.t], tip: `<b>${x.r.name}</b> (${x.t}): ${x.fin.toFixed(1)}% of the sector, ${(wIn[x.t] || 0).toFixed(2)}% of the portfolio` }));
    return `<div class="section-title">${sec} <span class="q-sub">${inS.length} in the portfolio · ${(secSum[sec] || 0).toFixed(1)}% of it${c.budget ? ` (${(c.budget[sec] || 0)}% of the basket)` : ''}</span></div>`
      + `<div class="qs-sec">${qsRing('', parts, `${(secSum[sec] || 0).toFixed(1)}%`, null)}<div style="min-width:0">`
      + qTable(['Company', 'ROCE', 'Debt', 'Management', 'Moat', 'Profit', 'Total', 'Yield', 'vs usual', 'In sector', 'Portfolio'], [rowsH], QS_WIDTHS) + bl + '</div></div>';
  }).join('');
  const cut = c.cut.slice().sort((a, b) => b.q - a.q);
  const cutH = `<div class="section-title">Out: a red or orange score <span class="q-sub">${cut.length}</span></div>`
    + qTable(['Company', 'Sector', 'ROCE', 'Debt', 'Management', 'Moat', 'Total', 'Why'], cut.map(x =>
      `<tr>${qName(x.r)}<td>${x.sec}</td>${qScore(x.r.scores.roce)}${qScore(x.r.scores.debt)}${qScore(x.r.scores.mgmt)}${qScore(x.r.scores.moat)}<td>${Math.round(x.q)}</td><td class="q-text">${[...x.red.map(k => 'red ' + k), ...x.orange.map(k => 'orange ' + k)].join(', ')}</td></tr>`), [28, 14, 7.5, 7.5, 7.5, 7.5, 6.5, 21.5]);
  const note = qsByQ ? `<p class="note">The foreign companies of the rating, as the Russian selection: the share by the quality curve over all of them${qfState.tilt ? ` (and the price tilt: the earnings yield against the usual for its measure — ${Object.entries(c.med).map(([k, v]) => `${k} ${v.toFixed(1)}%`).join(', ')}; * a country risk, no bonus)` : ''}. The filters never drop a held one; "at least in a sector" makes the count up with the best of the filtered-out; each sector up to the minimum, taken from the others pro rata; then the minimal position and the cap, inside the sector. "was": as when Remember was pressed (first: as the tab opened).</p>`
    : `<p class="note">The foreign companies of the rating without a red (&lt; 2) or orange (&lt; 4) score; the held ones stay. Each sector keeps its share of the US Stocks basket; inside it, the threshold (at least the best 3 not held), the limit, the curve (and the price tilt: the earnings yield against the usual for its measure — ${Object.entries(c.med).map(([k, v]) => `${k} ${v.toFixed(1)}%`).join(', ')}; * a country risk, no bonus), then the minimal position and the cap, inside the sector. "was": as when Remember was pressed (first: as the tab opened). An experiment: the basket's base weights are not changed.</p>`;
  return `<div class="qs-bar">${bar}</div>` + head + rings + note + sections + cutH + qsExLine(['us', 'eu', 'asia'].flatMap(m => d[m] || []));
}

function qsBind() {
  let tip = document.getElementById('qs_tip');
  if (!tip) { tip = document.createElement('div'); tip.id = 'qs_tip'; tip.className = 'qs-tip'; document.body.appendChild(tip); }
  document.querySelectorAll('#quality_body .qs-slice').forEach(el => {
    el.addEventListener('mousemove', e => { tip.innerHTML = el.dataset.tip; tip.style.display = 'block';
      const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8); tip.style.left = x + 'px'; tip.style.top = (e.clientY + 14) + 'px'; });
    el.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  });
  document.querySelectorAll('#quality_body [data-qs]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.qs, v = b.dataset.v;
    qsState[k] = k === 'curve' ? v : Number(v);
    try { localStorage.setItem('qsel_state', JSON.stringify(qsState)); } catch (e) { /* no storage */ }
    qDraw();
  }));
  document.querySelectorAll('#quality_body [data-qf]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.qf, v = b.dataset.v;
    qfState[k] = k === 'curve' ? v : Number(v);
    try { localStorage.setItem('qfsel_state', JSON.stringify(qfState)); } catch (e) { /* no storage */ }
    qDraw();
  }));
  const byq = document.getElementById('qs_byq');
  if (byq) byq.addEventListener('change', () => {
    qsByQ = byq.checked;
    try { localStorage.setItem('qsel_byq', qsByQ ? '1' : '0'); } catch (e) { /* no storage */ }
    qDraw();
  });
  const rem = document.getElementById('qs_remember');
  if (rem) rem.addEventListener('click', () => { qsBase = window.__qsNow; qsVsBase = false; qDraw(); });
  const vb = document.getElementById('qs_vsbase');
  if (vb) vb.addEventListener('click', () => { qsVsBase = !qsVsBase; qDraw(); });
  const rs = document.getElementById('qs_reset');
  if (rs) rs.addEventListener('click', () => {
    if (qsByQ) { qfState = { ...QF_DEFAULT }; try { localStorage.removeItem('qfsel_state'); } catch (e) { /* fine */ } }
    else { qsState = { ...QS_DEFAULT }; try { localStorage.removeItem('qsel_state'); } catch (e) { /* fine */ } }
    qDraw();
  });
}

// ---------- Russian selection: the Russian companies of the rating turned into base weights ----------
// Step 1: the share of each by a curve of its quality (the total with politics), optionally tilted by the price
// (earnings yield at today's MOEX price against the median of its measure over the Russian companies: × √, ×0.5..×2,
// a loss ×0.5). Filters (red < 2, orange < 4, a minimal quality) never drop what's in today's base; at least N a
// sector, made up by the best of the filtered-out. Step 2: every sector up to a minimal share, taken from the
// sectors above it pro rata to their excess. "was": today's base weights (the funds out, the stocks to 100%) or
// what Remember kept.
// the panel is one with the foreign selection's "By quality" way: the same choices, the same defaults
const QR_OPTS = QF_OPTS;
const QR_DEFAULT = QF_DEFAULT;
let qrState = { ...QR_DEFAULT };
try { qrState = { ...QR_DEFAULT, ...JSON.parse(localStorage.getItem('qrsel_state') || '{}') }; } catch (e) { /* defaults */ }
// each Russian sector's GICS counterpart: the site's sector colours, the RU Stocks sector donut
const QR_GICS = { Financials: 'Financials', 'Oil & gas': 'Energy', 'Metals & materials': 'Materials', 'Internet & telecom': 'Communication Services',
  IT: 'Information Technology', Consumer: 'Consumer Discretionary', 'Health care': 'Health Care', Power: 'Utilities', 'Real estate': 'Real Estate',
  'Industrials & transport': 'Industrials' };
let qrBase = null;     // what "was" compares with: the tab as it opened, or what Remember kept
let qrVsBase = false;  // "Compare with today's base" pressed: today's base weights instead
let qrNow = null;      // today's base weights of the Russian stocks (target_weights_base.json), the funds out, to 100%
const QR_FUNDS = new Set(['TRND', 'AKME', 'AKFN']);

async function qrLoadBase() {
  if (qrNow) return;
  try {
    const b = await (await fetch('data/target_weights_base.json', { cache: 'no-cache' })).json();
    const st = Object.entries(b).filter(([t]) => !QR_FUNDS.has(t)), tot = st.reduce((a, [, w]) => a + w, 0);
    qrNow = Object.fromEntries(st.map(([t, w]) => [t, 100 * w / tot]));
  } catch (e) { qrNow = {}; }
}

function qrCompute(d) {
  const K = ['roce', 'debt', 'mgmt', 'moat', 'politics'];
  const now = qrNow || {};
  const ys = {};
  d.ru.forEach(r => { const v = r.value; if (v && v.yield > 0) (ys[v.metric] ??= []).push(v.yield); });
  const med = Object.fromEntries(Object.entries(ys).map(([k, v]) => { v.sort((a, b) => a - b); const n = v.length; return [k, n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2]; }));
  const rows = d.ru.filter(r => r.sector && !qsExcluded.has(r.ticker)).map(r => {
    const v = r.value, y = v ? v.yield : null;
    const why = [...(qrState.red ? K.filter(k => qsRed(r.scores[k])).map(() => 'red') : []), ...(qrState.orange ? K.filter(k => qsOrange(r.scores[k])).map(() => 'orange') : []),
      ...(qrState.th && r.total < qrState.th ? [`quality < ${qrState.th}`] : [])];
    return { r, t: r.ticker, q: r.total, sec: r.sector, held: (now[r.ticker] || 0) > 0, why: [...new Set(why)], y, m: v && v.metric, rel: y > 0 && med[v.metric] ? y / med[v.metric] : null };
  });
  const pass = new Set(rows.filter(x => x.held || !x.why.length));
  rows.forEach(x => { x.filled = false; });
  if (qrState.minN) for (const s of new Set(rows.map(x => x.sec))) {
    const inS = rows.filter(x => x.sec === s), have = inS.filter(x => pass.has(x)).length;
    inS.filter(x => !pass.has(x)).sort((a, b) => b.q - a.q).slice(0, Math.max(0, qrState.minN - have)).forEach(x => { pass.add(x); x.filled = true; });
  }
  qsAtMost(rows, pass, qrState.mx, x => x.held);
  const live = rows.filter(x => pass.has(x));
  const f = QS_CURVES.find(c => c[0] === qrState.curve)[2];
  const tilt = x => !qrState.tilt || x.y == null ? 1 : x.y <= 0 ? 0.5 : Math.min(2, Math.max(0.5, Math.sqrt(x.rel)));
  const raw = live.map(x => f(x.q) * tilt(x)), sum = raw.reduce((a, b) => a + b, 0);
  live.forEach((x, i) => { x.w = 100 * raw[i] / sum; });
  const secs = [...new Set(live.map(x => x.sec))];
  const S = Object.fromEntries(secs.map(s => [s, live.filter(x => x.sec === s).reduce((a, x) => a + x.w, 0)]));
  const T = { ...S }, sm = qsSmin(qrState.smin, secs.length);
  if (sm) for (let i = 0; i < 50; i++) {
    const low = secs.filter(s => T[s] < sm - 1e-9);
    if (!low.length) break;
    const need = low.reduce((a, s) => a + sm - T[s], 0);
    low.forEach(s => { T[s] = sm; });
    const high = secs.filter(s => T[s] > sm + 1e-9), ex = high.reduce((a, s) => a + T[s] - sm, 0);
    if (ex <= 0) break;
    high.forEach(s => { T[s] -= need * (T[s] - sm) / ex; });
  }
  live.forEach(x => { x.w = x.w * T[x.sec] / S[x.sec]; });
  // the minimal position and the cap, as the foreign selection's (qsFinish): inside the sector, a held one kept
  const done = qsFinish(live.map(x => ({ x: { mine: x.held }, t: x.t, sec: x.sec, w: x.w, ref: x })), secs, {}, qrState.mp, qrState.cap, sm), fin = done.stk;
  fin.forEach(y => { y.ref.w = y.w; });
  const kept = new Set(fin.map(y => y.ref));
  const small = live.filter(x => !kept.has(x));
  small.forEach(x => { x.why = [`under ${qrState.mp}%`]; });
  return { live: live.filter(x => kept.has(x)), out: [...rows.filter(x => !pass.has(x)), ...small], secW: Object.fromEntries(done.secW.map(y => [y.k, y.w])), med, now };
}

function qRuSelection(d) {
  const c = qrCompute(d);
  const nowSec = {};
  d.ru.forEach(r => { if (r.sector) nowSec[r.sector] = (nowSec[r.sector] || 0) + (c.now[r.ticker] || 0); });
  window.__qrNow = { stk: Object.fromEntries(c.live.map(x => [x.t, x.w])), sec: { ...c.secW } };
  if (!qrBase) qrBase = window.__qrNow;
  const was = qrVsBase ? { stk: c.now, sec: nowSec } : qrBase;
  const fw = w => (w < 1 ? w.toFixed(2) : w.toFixed(1)) + '%';
  const bar = Object.entries(QR_OPTS).map(([k, [lbl, vals]]) => `<span class="qs-opt"><span>${lbl}:</span>${vals.map(([v, n]) =>
    `<button type="button" class="btn${qrState[k] === v ? ' primary' : ''}" data-qr="${k}" data-v="${v}">${n}</button>`).join('')}</span>`).join('')
    + `<span class="qs-opt"><button type="button" class="btn" id="qr_remember">Remember for comparison</button><button type="button" class="btn" id="qr_vsbase">${qrVsBase ? 'Compare with what was' : "Compare with today's base"}</button><button type="button" class="btn" id="qr_reset">Defaults</button></span>`;
  const stk = c.live.slice().sort((a, b) => b.w - a.w);
  const secs = Object.entries(c.secW).sort((a, b) => b[1] - a[1]);
  // the site's sector colours, each Russian sector by its GICS counterpart (QR_GICS)
  const scol = {};
  [...new Set(d.ru.map(r => r.sector))].forEach(s => { scol[s] = MP_SECTOR_COLORS[QR_GICS[s]] || '#5c6470'; });
  const col = i => `hsl(${(i * 137.508 + 200) % 360}, 60%, 55%)`;
  const secParts = secs.map(([k, w]) => ({ k, w, col: scol[k], tip: `<b>${k}</b>: ${fw(w)}<br>` + stk.filter(x => x.sec === k).map(x => `${x.t} ${fw(x.w)}`).join('<br>') }));
  const colOf = Object.fromEntries(stk.map((x, i) => [x.t, col(i)]));
  const stkParts = stk.map((x, i) => ({ k: x.t, label: `${x.t}${x.held ? ' · held' : ''}`, w: x.w, col: col(i),
    tip: `<b>${x.r.name}</b> (${x.t}): ${fw(x.w)}<br>${x.sec}, quality ${Math.round(x.q)}${x.rel ? `, price ×${x.rel.toFixed(2)} vs usual` : ''}` }));
  const head = `<div class="section-title">Portfolio: ${stk.length} stocks, ${secs.length} sectors <span class="q-sub">· "was": ${qrVsBase ? "today's base weights (no funds, to 100%)" : 'as the tab opened, or as remembered'}</span></div>`;
  const rings = `<div class="qs-rings">${qsRing('By sector', secParts, `${secs.length} sectors`, was.sec)}${qsRing('By stock', stkParts, `${stk.length} stocks`, was.stk)}</div>`;
  const note = `<p class="note">The Russian companies of the rating. The share by the quality curve (the total with politics)${qrState.tilt ? ', tilted by the price: the earnings yield at today\'s MOEX price against the median of its measure (' + Object.entries(c.med).map(([k, v]) => `${k} ${v.toFixed(1)}%`).join(', ') + '); a loss counts as the dearest' : ''}. The filters never drop what's in today's base; "at least in a sector" makes the count up with the best of the filtered-out; then each sector up to the minimum, taken from the others pro rata. An experiment: the base weights are not changed.</p>`;
  const sections = secs.map(([sec, sw]) => {
    const list = stk.filter(x => x.sec === sec).sort((a, b) => b.q - a.q);
    const cols = list.map(x => colOf[x.t]);
    const parts = list.map((x, i) => ({ k: x.t, w: 100 * x.w / sw, col: cols[i], tip: `<b>${x.r.name}</b> (${x.t}): ${(100 * x.w / sw).toFixed(1)}% of the sector, ${fw(x.w)} in all` }));
    const rowsH = list.map((x, i) => {
      const b = was.stk[x.t], dd = b == null ? null : x.w - b;
      const em = b == null ? '' : Math.abs(dd) < 0.05 ? '' : ` <em class="${dd > 0 ? 'up' : 'down'}">${dd > 0 ? '+' : ''}${dd.toFixed(1)}</em>`;
      const tag = (x.held ? ' <span class="q-own">held</span>' : '') + (x.filled ? ' <span class="q-own">to make up the sector</span>' : '') + qsXBtn(x.t);
      return `<tr>${qName(x.r).replace('<td class="ticker">', `<td class="ticker"><i style="display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:6px;background:${cols[i]}"></i>`).replace('</td>', tag + '</td>')}`
        + ['roce', 'debt', 'mgmt', 'moat', 'politics'].map(k => qScore(x.r.scores[k])).join('') + qProf(x.r) + `<td><b>${Math.round(x.q)}</b></td>`
        + `<td title="${x.m || ''}">${x.y == null ? '—' : x.y.toFixed(1) + '%'}</td><td class="${x.rel >= 1.3 ? 'pos' : (x.rel != null && x.rel <= 0.7) || (x.y != null && x.y <= 0) ? 'neg' : ''}">${x.rel != null ? '×' + x.rel.toFixed(2) : x.y != null && x.y <= 0 ? 'loss' : '—'}</td>`
        + `<td><b>${fw(x.w)}</b></td><td class="qs-w">${b == null ? '—' : fw(b)}${em}</td></tr>`;
    }).join('');
    const bsec = was.sec[sec];
    return `<div class="section-title">${sec} <span class="q-sub">${list.length} · ${fw(sw)}${bsec != null ? ` (was ${fw(bsec)})` : ''}</span></div>`
      + `<div class="qs-sec">${qsRing('', parts, fw(sw), null)}<div style="min-width:0">`
      + qTable(['Company', 'ROCE', 'Debt', 'Management', 'Moat', 'Politics', 'Profit', 'Total', 'Yield', 'vs usual', 'Share', 'Was'], [rowsH], [24, 7, 7, 8, 7, 7, 5, 6, 7, 7, 7, 8]) + '</div></div>';
  }).join('');
  const outH = c.out.length ? `<div class="section-title">Out <span class="q-sub">${c.out.length}</span></div><p class="note">${c.out.sort((a, b) => b.q - a.q).map(x => `${x.r.name} ${Math.round(x.q)} (${x.why.join(', ')})`).join('; ')}</p>` : '';
  return `<div class="qs-bar">${bar}</div>` + head + rings + note + sections + outH + qsExLine(d.ru);
}

function qrBind() {
  document.querySelectorAll('#quality_body [data-qr]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.qr, v = b.dataset.v;
    qrState[k] = k === 'curve' ? v : Number(v);
    try { localStorage.setItem('qrsel_state', JSON.stringify(qrState)); } catch (e) { /* no storage */ }
    qDraw();
  }));
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
  on('qr_remember', () => { qrBase = window.__qrNow; qrVsBase = false; qDraw(); });
  on('qr_vsbase', () => { qrVsBase = !qrVsBase; qDraw(); });
  on('qr_reset', () => { qrState = { ...QR_DEFAULT }; try { localStorage.removeItem('qrsel_state'); } catch (e) { /* fine */ } qDraw(); });
}

function qDraw() {
  const d = qualityData;
  document.querySelectorAll('#quality_views .btn').forEach(b => b.classList.toggle('primary', b.dataset.view === qualityView));
  // the rating's own switches don't apply to the selection
  document.querySelectorAll('#quality_views label').forEach(l => { l.style.display = qualityView === 'selection' || qualityView === 'ru_selection' ? 'none' : ''; });
  const body = { total: qTotal, mgmt: qMgmt, roce: qRoce, debt: qDebt, moat: qMoat, politics: qPolitics, selection: qSelection, ru_selection: qRuSelection }[qualityView](d);
  document.getElementById('quality_body').innerHTML = body;
  if (qualityView === 'selection' || qualityView === 'ru_selection') qsBind();
  if (qualityView === 'ru_selection') qrBind();
  const t = document.getElementById('quality_show_reviewed');
  if (t) t.addEventListener('click', () => { qualityShowReviewed = !qualityShowReviewed; qDraw(); });
  document.querySelectorAll('#quality_body .q-review').forEach(b => b.addEventListener('click', () => qReview(b.dataset.key, !b.dataset.done)));
  // a company's name opens its price chart (update-capital-history loads five years of each; ADI is the
  // Telegram Wallet token in the site's prices, not Analog Devices: no chart)
  const ru = new Map(['ru', 'us', 'eu', 'asia'].flatMap(m => (d[m] || []).map(r => [r.ticker, r.name])).filter(([t]) => t !== 'ADI'));
  document.querySelectorAll('#quality_body td.ticker').forEach(td => {
    const t = td.querySelector('.q-tk')?.textContent;
    if (!ru.has(t)) return;
    td.style.cursor = 'pointer';
    td.title = td.title || 'Price chart';
    td.addEventListener('click', ev => { if (!ev.target.closest('button, input, a')) mpOpenPriceDialog(t, ru.get(t) || t); });
  });
  // the × beside a name: out of the selection; "bring back": in again
  document.querySelectorAll('#quality_body [data-qx], #quality_body [data-qx-back]').forEach(b => b.addEventListener('click', ev => {
    ev.stopPropagation();
    if (b.dataset.qx) qsExcluded.add(b.dataset.qx); else qsExcluded.delete(b.dataset.qxBack);
    qsExSave();
    qDraw();
  }));
  // so does a stock's slice of the selections' rings (a sector's slice is no ticker: nothing)
  document.querySelectorAll('#quality_body .qs-slice').forEach(el => {
    const t = el.dataset.k;
    if (!ru.has(t)) return;
    el.style.cursor = 'pointer';
    el.addEventListener('click', () => { const tip = document.getElementById('qs_tip'); if (tip) tip.style.display = 'none'; mpOpenPriceDialog(t, ru.get(t) || t); });
  });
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
  }
  // the buttons once -- apart from the loading: RU / US ERP's "Use the quality selection" loads the
  // rating first, and the tab then opened without them
  if (!document.querySelector('#quality_views .btn')) {
    // the selection apart from the rating's tabs: an experiment built on it, not one of its criteria
    document.getElementById('quality_views').innerHTML = Q_VIEWS.map(([k, t]) => `<button class="btn" type="button" data-view="${k}">${t}</button>`).join('')
      + '<span class="qs-sep" aria-hidden="true"></span><button class="btn" type="button" data-view="selection">Foreign selection</button><button class="btn" type="button" data-view="ru_selection">Russian selection</button>';
    document.querySelectorAll('#quality_views .btn').forEach(b => b.addEventListener('click', () => { qualityView = b.dataset.view; qDraw(); }));
    const views = document.getElementById('quality_views');
    views.insertAdjacentHTML('beforeend', `<label style="margin-left:12px" title="A hired CEO 8+ years at the helm with a ROCE / ROE score 8+ (yellow), or one who rebuilt the company and runs it like an owner (green: Gref at Sber, Nadella at Microsoft…), instead of red for who runs it. Off: the lecture's rule as it is."><input type="checkbox" id="quality_long_ceo"${qualityLongCeo ? ' checked' : ''}> count long-serving CEOs with results</label>`);
    views.insertAdjacentHTML('beforeend', `<label style="margin-left:12px" title="Russia: the end of the war and of the sanctions, 35% of the total. Off: Russia's weights as before it (ROCE 35, moat 25, management 20, debt 20)."><input type="checkbox" id="quality_politics"${qualityPolitics ? ' checked' : ''}> count politics (Russia)</label>`);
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
  await qsLoadHeld();
  await qrLoadBase();
  qDraw();
}
