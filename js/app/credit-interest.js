// The Credit interest tab: interest earned on credit-card money while it sat on savings
// (credit_interest_* functions, migration 307). Charts start in November 2025: before it no card
// money was on savings; the totals count from 01.08.2025 all the same.

const CI_FROM = '2025-11-01';
// banks' brand colors; Yandex violet, as its red can't be told from Alfa's. A bank's deposit and
// savings account ("Alfa, вклад") share its color.
const CI_BRAND = { 'T-Bank': '#FFDD2D', 'Ozon Bank': '#005BFF', 'Finuslugi': '#00A3A3', 'Alfa': '#EF3124', 'Yandex Bank': '#8A3FFC', 'Sber': '#21A038' };
// stack order, bottom up
const CI_BANKS = ['T-Bank', 'Alfa, вклад', 'Alfa, накопительный', 'Ozon Bank', 'Finuslugi', 'Yandex Bank', 'Sber'];
const ciColor = b => CI_BRAND[b.split(',')[0]] ?? '#8b949e';
const ciRub = v => `${Math.round(v).toLocaleString('ru-RU')} ₽`;

let mpCiData = null;
async function mpRenderCreditInterest() {
  const status = document.getElementById('ci_status');
  if (!mpCiData) {
    status.textContent = 'Считаю…';
    const [daily, byBank, transfers, fees, savings, rates] = await Promise.all([
      ...['credit_interest_daily', 'credit_interest_by_bank', 'credit_interest_transfers', 'credit_interest_fees', 'credit_interest_savings'].map(f => sb.rpc(f)),
      sb.from('savings_rates').select('ticker, rate, valid_from')]);
    const error = daily.error || byBank.error || transfers.error || fees.error || savings.error || rates.error;
    if (error) { status.textContent = error.message; return; }
    const num = (r, keys) => { for (const k of keys) r[k] = r[k] == null ? null : Number(r[k]); return r; };
    mpCiData = {
      daily: daily.data.map(r => num(r, ['debt_rub', 'sav_rub', 'placed_rub', 'int_all', 'int_credit', 'paid_credit'])),
      byBank: byBank.data.map(r => num(r, ['int_all', 'int_credit', 'rate_pct'])),
      transfers: transfers.data.map(r => num(r, ['amount'])),
      // the T-Bank Pro subscription, taken off the earnings (migration 308)
      fees: fees.data.map(r => num(r, ['amount'])),
      savings: savings.data.map(r => num(r, ['signed'])),
      // the rates the banks set, where known (savings_rates): they come before rates worked out
      rates: rates.data.filter(r => r.rate != null).map(r => num(r, ['rate'])),
    };
  }
  if (!mpCiData.daily.length) { status.textContent = 'Нет данных.'; return; }
  status.textContent = '';
  const comp = ciCompound(mpCiData.daily, mpCiData.fees);
  ciTiles(mpCiData.daily, comp);
  await ciBalances(mpCiData.daily, comp);
  await ciCumulative(comp);
  await ciMonthly(mpCiData.byBank, mpCiData.fees);
  ciTransfers(mpCiData.transfers);
}

// c: interest on card money, running total, booked the day the bank paid it. k: c plus interest on
// it: what's paid earns that day's yield (all interest / savings balance) while it stays on savings.
// live: the earned interest still there. A day savings hold less than card money + live, the
// shortfall was spent: cut for good, it earns nothing later even when savings grow again. No yield
// under 1000 ₽ of savings, where spread-out payouts give nonsense rates. f: the Pro subscription
// paid by then (from the debit card: it leaves savings and their interest alone).
function ciCompound(daily, fees) {
  const feeOn = new Map();
  for (const x of fees) feeOn.set(x.day, (feeOn.get(x.day) ?? 0) + x.amount);
  let c = 0, ioi = 0, live = 0, f = 0;
  return daily.map(r => {
    const y = r.sav_rub >= 1000 ? r.int_all / r.sav_rub : 0;
    live = Math.min(live, Math.max(0, r.sav_rub - r.placed_rub));
    const gain = live * y;
    ioi += gain;
    live += gain + r.paid_credit;
    c += r.paid_credit;
    const fee = feeOn.get(r.day) ?? 0;
    f += fee;
    return { day: r.day, c, k: c + ioi, f, fee, paid: r.paid_credit };
  });
}

function ciTiles(daily, comp) {
  const on = daily.filter(r => r.placed_rub > 0);
  const peak = daily.reduce((a, r) => (r.placed_rub > a.placed_rub ? r : a), daily[0]);
  const avg = on.length ? on.reduce((s, r) => s + r.placed_rub, 0) / on.length : 0;
  const last = comp[comp.length - 1];
  const tiles = [
    ['Заработано на деньгах кредитки', ciRub(last.c - last.f), `с ноября 2025, за вычетом Pro ${ciRub(last.f)}`],
    ['С процентами на проценты', ciRub(last.k - last.f), 'если заработанное лежало на накопительных'],
    ['В среднем с кредитки на накопительных', ciRub(avg), 'за дни, когда они там были'],
    ['Больше всего с кредитки на накопительных', ciRub(peak.placed_rub), peak.day.split('-').reverse().join('.')],
  ];
  const wrap = document.getElementById('ci_tiles');
  wrap.replaceChildren(...tiles.map(([label, value, sub]) => {
    const d = document.createElement('div');
    d.className = 'ci-tile';
    for (const [cls, text] of [['ci-l', label], ['ci-v', value], ['ci-l', sub]]) {
      const e = document.createElement('div'); e.className = cls; e.textContent = text; d.append(e);
    }
    return d;
  }));
}

// the days the balances and the monthly bars cover, the same for both (one above the other):
// from the first month's start to the end of the last month with data
function ciRange() {
  const last = mpCiData.daily[mpCiData.daily.length - 1].day;
  const end = new Date(`${last.slice(0, 7)}-01T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1);
  return [`${CI_FROM.slice(0, 7)}-01`, end.toISOString().slice(0, 10)];
}

function ciLayout(extra = {}) {
  return Object.assign({}, LAYOUT_BASE, {
    xaxis: Object.assign({}, LAYOUT_BASE.xaxis, { type: 'date', tickformat: '%m.%Y', dtick: 'M1' }),
    yaxis: Object.assign({}, LAYOUT_BASE.yaxis, { tickformat: ',.0f', rangemode: 'tozero' }),
    legend: Object.assign({}, LAYOUT_BASE.legend, { orientation: 'h', y: -0.2 }),
    margin: { t: 20, r: 20, b: 40, l: 70 },
    separators: ', ',
  }, extra);
}

async function ciBalances(daily, comp) {
  const rows = daily.map((r, i) => ({ ...r, k: comp[i].k })).filter(r => r.day >= CI_FROM);
  const x = rows.map(r => r.day);
  const line = (name, y, color, extra = {}) => ({ x, y, name, type: 'scatter', mode: 'lines', line: { color, width: 2 },
    meta: name, hoverinfo: 'none', ...extra });
  // "По банкам": card money split over the banks (ciPlacedByBank), stacked; the layers add up to the
  // blue line
  const box = document.getElementById('ci_by_bank');
  if (box && !box.dataset.wired) {
    box.dataset.wired = '1';
    try { box.checked = localStorage.getItem('mp_ci_by_bank') === '1'; } catch { /* no storage */ }
    box.addEventListener('change', () => {
      try { localStorage.setItem('mp_ci_by_bank', box.checked ? '1' : '0'); } catch { /* no storage */ }
      ciBalances(mpCiData.daily, ciCompound(mpCiData.daily, mpCiData.fees));
    });
  }
  const split = box?.checked ? ciPlacedByBank(rows) : null;
  const placed = split ? split.traces : [line('с кредитки на накопительных', rows.map(r => r.placed_rub), '#58a6ff')];
  await Plotly.react('plot_ci_balances', [
    line('долг по кредиткам', rows.map(r => r.debt_rub), '#8b949e'),
    line('накопительные всего', rows.map(r => r.sav_rub), '#d29922'),
    line('плюс заработанное со сложным процентом', rows.map(r => r.placed_rub + r.k), '#3dd68c', { opacity: 0.5, line: { color: '#3dd68c', width: 1 } }),
    ...placed,
  ], ciLayout({ annotations: split?.notes ?? [], hovermode: false, xaxis: Object.assign({}, LAYOUT_BASE.xaxis, { type: 'date', tickformat: '%m.%Y', dtick: 'M1', range: ciRange() }) }), CONFIG);
  ciHoverOne(document.getElementById('plot_ci_balances'));
}

// One hover label, next to the cursor: the line under it (within 6 px), else the layer it is in,
// else the nearest line. Plotly's own hover is off: inside a filled layer it'd pick the nearest edge,
// often the neighbour's, and put the label at the layer's top. A trace's label title is its meta.
function ciHoverOne(gd) {
  if (!gd || gd.dataset.hoverOne) return;
  gd.dataset.hoverOne = '1';
  const tip = document.createElement('div');
  tip.style.cssText = 'position:fixed;display:none;pointer-events:none;z-index:1000;padding:4px 8px;background:#13191f;'
    + 'border:1px solid #30363d;border-radius:4px;color:#e6edf3;font-size:12px;line-height:1.4;white-space:nowrap';
  document.body.appendChild(tip);
  const hide = () => { tip.style.display = 'none'; };
  gd.addEventListener('mouseleave', hide);
  gd.addEventListener('mousemove', e => {
    const fl = gd._fullLayout;
    if (!fl || !gd.data?.length || !e.target.closest?.('.nsewdrag')) { hide(); return; }
    const xa = fl.xaxis, ya = fl.yaxis, box = gd.getBoundingClientRect();
    const px = e.clientX - box.left - xa._offset, py = e.clientY - box.top - ya._offset;
    const xs = gd.data[0].x;
    const t = xa.p2c(px);
    let i = 0;
    for (let j = 1; j < xs.length; j++) if (Math.abs(Date.parse(xs[j]) - t) < Math.abs(Date.parse(xs[i]) - t)) i = j;
    const lines = [], layers = [];
    gd.data.forEach((tr, n) => { if (tr.visible !== 'legendonly') (tr.stackgroup ? layers : lines).push(n); });
    const dist = n => Math.abs(ya.c2p(gd.data[n].y[i]) - py);
    const near = lines.reduce((a, n) => (a == null || dist(n) < dist(a) ? n : a), null);
    let pick = near != null && dist(near) <= 6 ? near : null;
    if (pick == null) {
      const v = ya.p2c(py);
      let acc = 0;
      for (const n of layers) {
        const h = gd.data[n].y[i] ?? 0;
        if (h > 0 && v >= acc && v < acc + h) { pick = n; break; }
        acc += h;
      }
    }
    if (pick == null) pick = near;
    if (pick == null) { hide(); return; }
    const tr = gd.data[pick];
    tip.textContent = '';
    tip.append(tr.meta ?? tr.name, document.createElement('br'),
      `${xs[i].split('-').reverse().join('.')}: ${ciRub(tr.y[i] ?? 0)}`);
    tip.style.display = 'block';
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${e.clientX + 14 + w > window.innerWidth ? e.clientX - 14 - w : e.clientX + 14}px`;
    tip.style.top = `${e.clientY + 14 + h > window.innerHeight ? e.clientY - 14 - h : e.clientY + 14}px`;
  });
}

// Card money on each savings account by day (from CI_FROM): deposits take it first, whole (a fixed
// sum, kept level); the rest is split over the savings accounts by their balances.
function ciCardByBank() {
  const moves = [...mpCiData.savings].sort((a, b) => (a.trade_date < b.trade_date ? -1 : 1));
  const bal = new Map();
  const byBank = new Map();
  let i = 0;
  for (const r of mpCiData.daily) {
    for (; i < moves.length && moves[i].trade_date <= r.day; i++) {
      const b = moves[i].label;
      bal.set(b, (bal.get(b) ?? 0) + moves[i].signed);
    }
    if (r.day < CI_FROM) continue;
    const pos = [...bal].map(([b, v]) => [b, Math.max(0, v)]);
    const dep = pos.filter(([b]) => b.endsWith(', вклад'));
    const depSum = dep.reduce((a, [, v]) => a + v, 0);
    const depShare = depSum > 0 ? Math.min(1, r.placed_rub / depSum) : 0;
    const restSum = pos.reduce((a, [, v]) => a + v, 0) - depSum;
    const restShare = restSum > 0 ? Math.max(0, r.placed_rub - depSum * depShare) / restSum : 0;
    for (const [b, v] of pos) {
      if (!byBank.has(b)) byBank.set(b, new Map());
      byBank.get(b).set(r.day, v * (b.endsWith(', вклад') ? depShare : restShare));
    }
  }
  return byBank;
}

function ciPlacedByBank(rows) {
  const byBank = ciCardByBank();
  const banks = [...byBank.keys()].filter(b => [...byBank.get(b).values()].some(v => v >= 1))
    .sort((a, b) => (CI_BANKS.indexOf(a) + 1 || 99) - (CI_BANKS.indexOf(b) + 1 || 99));
  // a bank's deposit shares its savings account's color; a dark edge parts the layers, as in the bars.
  // Each layer is cut into its rate's stretches, the rate written inside.
  const x = rows.map(r => r.day);
  const traces = [], notes = [];
  const below = x.map(() => 0);
  const span = (Date.parse(ciRange()[1]) - Date.parse(ciRange()[0])) / 86400000;
  const width = (document.getElementById('plot_ci_balances')?.offsetWidth || 1000) - 90;
  const half = Math.max(1, Math.ceil(25 / (width / span)));
  for (const b of banks) {
    const v = x.map(d => Math.round(byBank.get(b).get(d) ?? 0));
    const zones = ciRateZones(b, x);
    zones.forEach((z, k) => {
      traces.push({
        x, y: v.map((y, i) => (i >= z.from && i <= z.to ? y : 0)), name: b, legendgroup: b, showlegend: k === 0,
        type: 'scatter', mode: 'lines', stackgroup: 'placed', line: { color: '#0d1117', width: 1 }, fillcolor: `${ciColor(b)}99`,
        meta: `с кредитки: ${b}${z.rate != null ? `, ${ciPct(z.rate)}` : ''}`, hoverinfo: 'none',
      });
      if (z.rate == null) return;
      // the label where the layer is thickest across the label's whole width (about 50 px, in days
      // from the chart's width), at the middle of that band; none where it's under 15 000 ₽ thick
      // (of the days within 10% of the thickest, the middle of their longest run)
      const fit = [];
      for (let i = z.from + half; i <= z.to - half; i++) {
        let lo = -Infinity, hi = Infinity;
        for (let j = i - half; j <= i + half; j++) { lo = Math.max(lo, below[j]); hi = Math.min(hi, below[j] + v[j]); }
        fit.push({ i, gap: hi - lo, y: (lo + hi) / 2 });
      }
      const top = Math.max(0, ...fit.map(f => f.gap));
      let run = [], cur = [];
      for (const f of fit) {
        if (f.gap >= top * 0.9) cur.push(f); else cur = [];
        if (cur.length > run.length) run = [...cur];
      }
      const best = run[Math.floor((run.length - 1) / 2)];
      if (best && best.gap >= 15000) {
        notes.push({ x: x[best.i], y: best.y, text: ciPct(z.rate), showarrow: false, font: { color: '#e6edf3', size: 11 } });
      }
    });
    v.forEach((y, i) => { below[i] += y; });
  }
  return { traces, notes };
}

// A layer's rate by day. A rate set in savings_rates for the layer's account comes first, from its
// valid_from on. Otherwise, banks paying interest every day, on the day before's balance: the rate read
// off each payment (amount × 365 / that balance) and set on that day before. The rest (monthly
// payouts, deposits): the month's rate from credit_interest_by_bank. A stretch keeps its rate until
// a day's rate differs by 0.2 points or more; days with no rate keep the last one. [from, to] index
// the days x.
const CI_DAILY_RATE = ['Ozon Bank', 'Yandex Bank'];
const ciPct = r => `${r.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`;
function ciRateZones(label, x) {
  const rateOn = new Map();
  const tickers = new Set(mpCiData.savings.filter(m => m.label === label).map(m => m.ticker));
  const set = mpCiData.rates.filter(r => tickers.has(r.ticker)).sort((a, b) => (a.valid_from < b.valid_from ? -1 : 1));
  if (set.length) {
    for (const d of x) {
      const r = set.filter(o => o.valid_from <= d).pop();
      if (r) rateOn.set(d, r.rate);
    }
  } else if (CI_DAILY_RATE.includes(label)) {
    const t = mpCiData.savings.filter(m => m.label === label).sort((a, b) => (a.trade_date < b.trade_date ? -1 : 1));
    let bal = 0, j = 0;
    const days = [...new Set(t.filter(m => m.is_int).map(m => m.trade_date))].sort();
    for (const d of days) {
      for (; j < t.length && t[j].trade_date < d; j++) bal += t[j].signed;
      const paid = t.filter(m => m.is_int && m.trade_date === d).reduce((a, m) => a + m.signed, 0);
      const prev = new Date(`${d}T00:00:00Z`);
      prev.setUTCDate(prev.getUTCDate() - 1);
      if (bal >= 1000) rateOn.set(prev.toISOString().slice(0, 10), Math.round(paid * 365 / bal * 1000) / 10);
    }
  } else {
    const month = new Map(mpCiData.byBank.filter(r => r.bank === label && r.rate_pct != null).map(r => [r.month, r.rate_pct]));
    for (const d of x) if (month.has(d.slice(0, 7))) rateOn.set(d, month.get(d.slice(0, 7)));
  }
  const zones = [];
  let cur = null;
  x.forEach((d, i) => {
    const r = rateOn.get(d);
    if (r != null && (cur == null || cur.rate == null || Math.abs(r - cur.rate) >= 0.2)) {
      cur = { from: i, to: i, rate: r };
      zones.push(cur);
    } else if (cur == null) {
      cur = { from: i, to: i, rate: null };
      zones.push(cur);
    }
    cur.to = i;
  });
  return zones;
}

async function ciCumulative(comp) {
  const rows = comp.filter(r => r.day >= CI_FROM);
  const x = rows.map(r => r.day);
  await Plotly.react('plot_ci_cumulative', [
    { x, y: rows.map(r => r.k - r.f), name: 'с процентами на проценты', type: 'scatter', mode: 'lines', line: { color: '#8b949e', width: 2 },
      hovertemplate: '%{y:,.0f} ₽<extra>с процентами на проценты</extra>' },
    { x, y: rows.map(r => r.c - r.f), name: 'проценты с кредитки минус Pro', type: 'scatter', mode: 'lines', line: { color: '#58a6ff', width: 2 },
      customdata: rows.map(r => `выплачено в этот день ${r.paid.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₽${r.fee ? `, подписка Pro −${ciRub(r.fee)}` : ''}`),
      hovertemplate: '%{y:,.0f} ₽, %{customdata}<extra>проценты с кредитки</extra>' },
  ], ciLayout(), CONFIG);
}

async function ciMonthly(byBank, fees) {
  const rows = byBank.filter(r => r.month >= CI_FROM.slice(0, 7));
  const feeMonth = new Map();
  // each payment pays for the month from its day (05.05 -> 05.05-04.06): split over the months by days
  for (const f of fees) {
    if (f.day < CI_FROM) continue;
    const from = new Date(`${f.day}T00:00:00Z`), to = new Date(from);
    to.setUTCMonth(to.getUTCMonth() + 1);
    const n = Math.round((to - from) / 86400000);
    for (let i = 0; i < n; i++) {
      const mo = new Date(from.getTime() + i * 86400000).toISOString().slice(0, 7);
      feeMonth.set(mo, (feeMonth.get(mo) ?? 0) + f.amount / n);
    }
  }
  const months = [...new Set([...rows.filter(r => r.int_credit > 0).map(r => r.month), ...feeMonth.keys()])].sort();
  const present = [...new Set(rows.map(r => r.bank))];
  const banks = [...CI_BANKS.filter(b => present.includes(b)), ...present.filter(b => !CI_BANKS.includes(b))];
  const x = months.map(m => `${m}-15`);
  const cell = (m, b) => rows.find(r => r.month === m && r.bank === b);
  const pct = v => `${v.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`;
  // "Вычесть подписку": each month's fee taken off its banks' interest in proportion to it (a month
  // with no interest keeps its fee below zero); the box's state kept in the browser
  const box = document.getElementById('ci_fee_net');
  if (box && !box.dataset.wired) {
    box.dataset.wired = '1';
    try { box.checked = localStorage.getItem('mp_ci_fee_net') === '1'; } catch { /* no storage */ }
    box.addEventListener('change', () => {
      try { localStorage.setItem('mp_ci_fee_net', box.checked ? '1' : '0'); } catch { /* no storage */ }
      ciMonthly(mpCiData.byBank, mpCiData.fees);
    });
  }
  const net = !!box?.checked;
  const monthTotal = new Map(months.map(m => [m, rows.filter(r => r.month === m && r.int_credit > 0).reduce((a, r) => a + r.int_credit, 0)]));
  const keep = m => (net && monthTotal.get(m) > 0 ? 1 - (feeMonth.get(m) ?? 0) / monthTotal.get(m) : 1);
  // A bank's month cut by its rate stretches (ciRateZones), in date order: the month's interest split
  // over them by card money × rate, day by day. Only the split is worked out; the month's sum stays
  // the reported one. A month with no card money on the layer keeps one part, at the month's rate.
  const days = mpCiData.daily.filter(r => r.day >= CI_FROM).map(r => r.day);
  const card = ciCardByBank();
  const partsOf = new Map(banks.map(b => {
    const zones = ciRateZones(b, days);
    const by = new Map();
    for (const z of zones) {
      for (let i = z.from; i <= z.to; i++) {
        const m = days[i].slice(0, 7);
        if (!by.has(m)) by.set(m, []);
        const parts = by.get(m);
        let part = parts.find(p => p.zone === z);
        if (!part) { part = { zone: z, rate: z.rate, w: 0 }; parts.push(part); }
        part.w += (card.get(b)?.get(days[i]) ?? 0) * (z.rate ?? 1);
      }
    }
    return [b, by];
  }));
  const parts = (b, m) => {
    const c = cell(m, b);
    if (!(c?.int_credit > 0)) return [];
    const ps = (partsOf.get(b).get(m) ?? []).filter(p => p.w > 0);
    const w = ps.reduce((a, p) => a + p.w, 0);
    if (!w) return [{ v: c.int_credit, rate: c.rate_pct }];
    return ps.map(p => ({ v: c.int_credit * p.w / w, rate: p.rate ?? c.rate_pct }));
  };
  const traces = [];
  for (const b of banks) {
    const color = ciColor(b);
    const cut = months.map(m => parts(b, m));
    const n = Math.max(1, ...cut.map(c => c.length));
    for (let k = 0; k < n; k++) {
      const ps = cut.map(c => c[k]);
      traces.push({
        x, y: ps.map((p, i) => (p?.v ?? 0) * keep(months[i])), name: b, type: 'bar', marker: { color, line: { color: '#0d1117', width: 1 } },
        // the annual rate inside its part of the bar, where it fits
        text: ps.map(p => (p?.rate != null ? pct(p.rate) : '')),
        textposition: 'inside', insidetextanchor: 'middle',
        textfont: { color: d3Lightness(color) > 0.7 ? '#0d1117' : '#fff' },
        customdata: ps.map((p, i) => (p?.rate != null ? `, ${pct(p.rate)} годовых` : '')
          + (keep(months[i]) !== 1 && p?.v > 0 ? ` (до подписки ${Math.round(p.v).toLocaleString('ru-RU')} ₽)` : '')),
        hovertemplate: `%{y:,.0f} ₽%{customdata}<extra>${b}</extra>`,
        showlegend: k === 0 && (!b.includes(',') || b === banks.find(o => o.split(',')[0] === b.split(',')[0])),
        legendgroup: b.split(',')[0],
      });
    }
  }
  // one legend entry a bank: its first part named by the bank alone
  for (const t of traces) if (t.showlegend) t.name = t.name.split(',')[0];
  // the Pro subscription below zero
  if (feeMonth.size) {
    traces.push({ x, y: months.map(m => (keep(m) !== 1 ? 0 : -(feeMonth.get(m) ?? 0))), name: 'подписка T-Bank Pro', type: 'bar', showlegend: !net,
      marker: { color: '#6a7381', line: { color: '#0d1117', width: 1 } },
      hovertemplate: '%{y:,.0f} ₽<extra>подписка T-Bank Pro</extra>' });
  }
  await Plotly.react('plot_ci_monthly', traces, ciLayout({
    barmode: 'relative', uniformtext: { mode: 'hide', minsize: 10 },
    xaxis: Object.assign({}, LAYOUT_BASE.xaxis, { type: 'date', tickformat: '%m.%Y', dtick: 'M1', range: ciRange() }),
  }), CONFIG);
}

// relative lightness of a #rrggbb color, 0-1 (for the label's ink)
function d3Lightness(hex) {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

function ciTransfers(rows) {
  const body = document.getElementById('ci_transfers');
  // newest first
  body.replaceChildren(...[...rows].reverse().map(r => {
    const tr = document.createElement('tr');
    for (const v of [r.day.split('-').reverse().join('.'), ciRub(r.amount), r.destination]) {
      const td = document.createElement('td'); td.textContent = v; tr.append(td);
    }
    return tr;
  }));
}
