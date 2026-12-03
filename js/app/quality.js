// The Quality tab: the lecture's criteria of a high-quality company (ROCE > 20%,
// no big debts, management that thinks like an owner, a strong moat), each scored
// 0..10, and the total (0..100). Everything is computed by
// erp_valuation/quality_rating.py into data/quality_rating.json -- how each score is
// counted is in that script's docstring; this file only draws the tables.

let qualityData = null;
let qualityView = 'total';

const Q_VIEWS = [['total', 'Total'], ['mgmt', 'Management'], ['roce', 'ROCE'], ['debt', 'Debt'], ['moat', 'Moat']];

// slide-like colours: 8..10 blue, 6..8 green, 4..6 yellow, 2..4 orange, 0..2 red
const qScoreClass = s => s >= 8 ? 'q-B' : s >= 6 ? 'q-G' : s >= 4 ? 'q-Y' : s >= 2 ? 'q-O' : 'q-R';
const qRoceClass = r => r == null ? 'q-R' : r === 'inf' || r >= 30 ? 'q-B' : r >= 20 ? 'q-G' : r >= 15 ? 'q-Y' : r >= 10 ? 'q-O' : 'q-R';
const qDebtClass = x => x == null ? '' : x <= 0 ? 'q-B' : x < 1 ? 'q-G' : x < 2 ? 'q-Y' : x < 3 ? 'q-O' : 'q-R';
const qNum = (x, d = 1) => x == null ? '—' : Number(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const qPct = r => r == null ? '—' : r === 'inf' ? 'capital ≤ 0' : `${Math.round(r)}%`;
const qName = r => `<td class="ticker">${r.name} <span class="q-tk">${r.ticker}</span>${r.mgmt_src === 'own' ? ' <span class="q-own" title="Not on the lecture\'s slide: graded by the same questions">own grade</span>' : ''}</td>`;
const qScore = s => `<td class="q-c ${qScoreClass(s)}">${qNum(s)}</td>`;
const qMarket = m => m === 'ru' ? 'Russia' : 'US';

function qTable(head, rows) {
  return `<div style="overflow-x:auto"><table class="data-table q-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

function qTotal(d) {
  return ['ru', 'us'].map(m => {
    const w = d.weights[m], p = k => `<br><span class="q-sub">${Math.round(w[k] * 100)}%</span>`;
    return `<div class="section-title">${qMarket(m)}</div>` + qTable(
      ['Company', 'ROCE' + p('roce'), 'Debt' + p('debt'), 'Management' + p('mgmt'), 'Moat' + p('moat'), 'Total'],
      d[m].map(r => `<tr>${qName(r)}${qScore(r.scores.roce)}${qScore(r.scores.debt)}${qScore(r.scores.mgmt)}${qScore(r.scores.moat)}<td><b>${Math.round(r.total)}</b></td></tr>`));
  }).join('');
}

function qMgmt(d) {
  const head = ['Company', 'How the shares appeared<br><span class="q-sub">15%</span>', 'Who runs it<br><span class="q-sub">35%</span>',
    'Major shareholder<br><span class="q-sub">35%</span>', 'Founder today<br><span class="q-sub">15%</span>', 'Score'];
  const table = rows => qTable(head, rows.sort((a, b) => b.mgmt - a.mgmt).map(r =>
    `<tr>${qName(r)}${r.mgmt_cells.map(([c, t]) => `<td class="q-cell q-${c}">${t}</td>`).join('')}<td><b>${qNum(r.mgmt)}</b></td></tr>`));
  const withCells = m => d[m].filter(r => r.mgmt_cells).map(r => ({ ...r, mgmt: r.scores.mgmt }));
  return `<p class="note">The lecture's table; the US answered by the same questions. Cell colour: blue 1, dark green 0.8, green 0.6, yellow 0.4, orange and purple 0.2, red 0; columns weighted 15 / 35 / 35 / 15.</p>`
    + `<div class="section-title">Russia</div>` + table([...withCells('ru'), ...d.ru_slide_only])
    + `<div class="section-title">US</div>` + table(withCells('us'));
}

function qRoce(d) {
  return ['ru', 'us'].map(m => {
    const ccy = m === 'ru' ? 'bn ₽' : 'bn $';
    const cap = m === 'ru' ? 'equity + debt' : 'assets − current liabilities';
    const roce = d[m].filter(r => r.kind === 'ROCE').sort((a, b) => b.scores.roce - a.scores.roce);
    const roe = d[m].filter(r => r.kind !== 'ROCE').sort((a, b) => b.scores.roce - a.scores.roce);
    return `<div class="section-title">${qMarket(m)}</div>` + qTable(
      ['Company', `EBIT, ${ccy}`, `Capital employed<br><span class="q-sub">${cap}</span>`, 'ROCE', 'Capital without cash', 'ROCE without cash', 'Report', 'Score'],
      roce.map(r => `<tr>${qName(r)}<td>${qNum(r.ebit)}</td><td>${qNum(r.cap)}</td><td class="q-c ${qRoceClass(r.roce)}">${qPct(r.roce)}</td>`
        + `<td>${qNum(r.cap_nocash)}</td><td class="q-c ${qRoceClass(r.roce_nocash)}">${qPct(r.roce_nocash)}</td><td>${r.year}</td>`
        + `<td title="${r.basis}"><b>${qNum(r.scores.roce)}</b><br><span class="q-sub">${r.basis}</span></td></tr>`))
      + (roe.length ? `<p class="note">Banks and exchanges: ROE instead of ROCE.</p>` + qTable(['Company', 'ROE', 'Report', 'Score'],
        roe.map(r => `<tr>${qName(r)}<td class="q-c ${qRoceClass(r.ret)}">${qPct(r.ret)}</td><td>${r.year || '—'}</td><td><b>${qNum(r.scores.roce)}</b></td></tr>`)) : '');
  }).join('');
}

function qDebt(d) {
  return ['ru', 'us'].map(m => {
    const ccy = m === 'ru' ? 'bn ₽' : 'bn $';
    const rows = d[m].filter(r => !r.capital && !r.scores.debt_by_hand).sort((a, b) => (a.nd_ebitda ?? 99) - (b.nd_ebitda ?? 99));
    const banks = d[m].filter(r => r.capital).sort((a, b) => b.scores.debt - a.scores.debt);
    const hand = d[m].filter(r => r.scores.debt_by_hand);
    const head = r => r.capital.ratio - r.capital.min;
    return `<div class="section-title">${qMarket(m)}</div>` + qTable(
      ['Company', `Debt, ${ccy}`, 'Cash', 'Net debt', 'EBITDA', 'Net debt / EBITDA', 'Report', 'Score'],
      rows.map(r => `<tr>${qName(r)}<td${r.debt_note ? ` title="${r.debt_note}"` : ''}>${qNum(r.debt)}${r.debt_note ? '*' : ''}</td><td>${qNum(r.cash)}</td>`
        + `<td>${qNum(r.net_debt)}</td><td>${qNum(r.ebitda)}</td><td class="q-c ${r.debt_regulated ? '' : qDebtClass(r.nd_ebitda)}">${qNum(r.nd_ebitda)}${r.debt_regulated ? '<br><span class="q-sub">REIT / utility</span>' : ''}</td><td>${r.year}</td>`
        + `<td><b>${qNum(r.scores.debt)}</b></td></tr>`))
      + (banks.length ? `<p class="note">Banks: debt is their raw material. Instead: capital adequacy over its minimum with buffers.</p>` + qTable(
        ['Bank', 'Capital adequacy', 'Minimum', 'Headroom, pp', 'Ratio', 'As of', 'Score'],
        banks.map(r => `<tr>${qName(r)}<td>${qNum(r.capital.ratio)}%</td><td>${qNum(r.capital.min)}%</td>`
          + `<td class="q-c ${qScoreClass(r.scores.debt)}">${qNum(head(r))}</td><td class="q-text">${r.capital.what}</td>`
          + `<td><a href="${r.capital.source}" target="_blank" rel="noopener">${r.capital.date}</a></td><td><b>${qNum(r.scores.debt)}</b></td></tr>`)) : '')
      + (hand.length ? `<p class="note">No numbers in the reports: scored by hand.</p>` + qTable(['Company', 'Why', 'Score'],
        hand.map(r => `<tr>${qName(r)}<td class="q-text">${r.debt_hand_note || ''}</td><td><b>${qNum(r.scores.debt)}</b></td></tr>`)) : '');
  }).join('') + `<p class="note">REITs and utilities: income regulated or in long leases, so the score's centre is 5.5× EBITDA, not 2×. * see the cell's tooltip.</p>`;
}

function qMoat(d) {
  const head = ['Company', 'What it is', 'Source of the edge<br><span class="q-sub">30%</span>', 'How long it holds<br><span class="q-sub">25%</span>',
    'Competitors<br><span class="q-sub">20%</span>', 'Pricing power<br><span class="q-sub">25%</span>', 'Score'];
  return `<p class="note">By hand: reports have no moat. Four questions, a colour each (blue 1, dark green 0.8, green 0.6, yellow 0.4, orange 0.2, red 0), weighted 30 / 25 / 20 / 25.</p>`
    + ['ru', 'us'].map(m => `<div class="section-title">${qMarket(m)}</div>` + qTable(head,
      [...d[m]].sort((a, b) => b.scores.moat - a.scores.moat || a.name.localeCompare(b.name)).map(r =>
        `<tr>${qName(r)}<td class="q-text"><b>${r.moat[0]}</b>: ${r.moat[1]}</td>`
        + (r.moat_cells || []).map(([c, t]) => `<td class="q-cell q-${c}">${t}</td>`).join('')
        + `<td><b>${qNum(r.scores.moat)}</b></td></tr>`))).join('');
}

function qDraw() {
  const d = qualityData;
  document.querySelectorAll('#quality_views .btn').forEach(b => b.classList.toggle('primary', b.dataset.view === qualityView));
  const body = { total: qTotal, mgmt: qMgmt, roce: qRoce, debt: qDebt, moat: qMoat }[qualityView](d);
  document.getElementById('quality_body').innerHTML = body;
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
    status.textContent = `Reports as of ${qualityData.updated}.`;
  }
  qDraw();
}
