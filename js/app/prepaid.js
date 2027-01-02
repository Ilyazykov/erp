// All-time balances, independent of the selected spending period.
function mpMobileDataHtml(events, cardId) {
  if (events === null) return '<div class="muted">Mobile data unavailable</div>';
  const rows = events.filter(r => r.card_id === cardId);
  if (!rows.length) return '';
  const esc = mpEscapeHtml;
  const report = rows.find(r => r.kind === 'statement'); // newest first
  const volume = r => esc(Number(r.volume) + ' ' + r.unit);
  const utc = document.getElementById('exp_clock')?.value === 'utc';
  const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: utc ? 'UTC' : 'Europe/Moscow',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const labels = { package: 'Data plan', messengers: 'Unlimited messaging', renewal: 'Plan renewal' };
  const details = rows.filter(r => r.kind !== 'statement');
  return `<details>
    <summary style="cursor:pointer">Mobile data${report ? ' · ' + volume(report) + ' · ' + esc(report.period_start) + ' – ' + esc(report.period_end) : ''}</summary>
    ${report ? `<div class="muted">Carrier total as of ${clock.format(new Date(report.occurred_at))} ${utc ? 'UTC' : 'MSK'}. Individual entries may be rounded.</div>` : ''}
    <div style="max-height:320px;overflow:auto"><table class="data-table">
    <thead><tr><th>Date · ${utc ? 'UTC' : 'MSK'}</th><th>Service</th><th>Data</th></tr></thead>
    <tbody>${details.map(r => `<tr><td>${clock.format(new Date(r.occurred_at))}</td>
      <td style="text-align:left">${labels[r.kind]}</td><td>${r.kind === 'renewal' ? '+' : ''}${volume(r)}</td></tr>`).join('')}</tbody>
    </table></div></details>`;
}
function mpPrepaidHistory(entries, rideOf) {
  const c = entries.at(-1);
  const mobile = c.kind === 'mobile';
  const esc = mpEscapeHtml;
  const money = n => esc(mpExpAmount(Number(n), c.currency));
  return `<div style="overflow:auto;max-height:340px"><table class="data-table">
    <thead><tr><th>Date</th><th style="text-align:left">${mobile ? 'Service' : 'Journey'} / top-up</th><th>Amount</th><th>Balance</th></tr></thead>
    <tbody><tr><td>${esc(c.opening_day || '')}</td><td style="text-align:left">Opening balance</td><td></td><td>${money(c.opening_balance)}</td></tr>
    ${entries.filter(t => t.id != null).map(t => {
      const legs = !mobile && rideOf.get('transit_card|' + t.id);
      return `<tr data-day="${t.day}"><td>${t.day}</td><td style="text-align:left">${legs ? mpRideHtml(legs, 'transit_card', String(t.id)) : esc(t.description)}</td><td>${money(t.amount)}</td><td>${money(t.balance)}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

async function mpPrepaidDetails(cell, entries) {
  const card = entries.at(-1);
  const mobile = card.kind === 'mobile';
  const rides = new Map();
  cell.innerHTML = mpPrepaidHistory(entries, rides);
  try {
    if (mobile) {
      const data = await mpFetchAll(() => sb.from('mobile_data_events')
        .select('card_id,occurred_at,kind,volume,unit,period_start,period_end,occurrence')
        .eq('card_id', card.card_id).order('occurred_at', { ascending: false })
        .order('kind').order('unit').order('volume').order('occurrence'));
      cell.insertAdjacentHTML('beforeend', mpMobileDataHtml(data, card.card_id));
    } else {
      const rows = await mpFetchAll(() => sb.from('ride_legs')
        .select('tx_source,tx_external_id,seq,mode,line,stops,path,departs_at,departs_approx,arrives_at,arrives_approx')
        .eq('tx_source', 'transit_card').order('id'));
      const rideOf = mpRidesByRow(rows);
      cell.innerHTML = mpPrepaidHistory(entries, rideOf);
      cell.onclick = e => {
        const link = e.target.closest('.exp-ride');
        if (!link) return;
        e.preventDefault();
        const legs = rideOf.get('transit_card|' + link.dataset.xid);
        if (legs) mpOpenRide(legs, link.closest('tr').dataset.day, Number(e.target.closest('[data-journey]')?.dataset.journey || 0));
      };
    }
  } catch {
    cell.insertAdjacentHTML('beforeend', `<div class="muted">${mobile ? 'Mobile data' : 'Routes'} unavailable</div>`);
  }
}

function mpPrepaidTable(cards) {
  if (!cards.size) return '';
  return `<div class="section-title">Prepaid balances</div>
    <p class="note">Excluded from portfolio totals. Select an account to see its history.</p>
    <table class="data-table"><thead><tr><th style="text-align:left">Account</th><th>Balance</th></tr></thead>
    <tbody>${[...cards.values()].map(entries => {
      const c = entries.at(-1);
      return `<tr data-prepaid="${c.card_id}" style="cursor:pointer">
        <td style="text-align:left"><button type="button" aria-expanded="false" aria-controls="prepaid_${c.card_id}" style="background:none;border:0;color:inherit;font:inherit;padding:0;cursor:pointer"><span aria-hidden="true">▸</span> ${c.kind === 'mobile' ? '📱' : '🚇'} ${mpEscapeHtml(c.name)}</button></td>
        <td>${mpEscapeHtml(mpExpAmount(Number(c.balance), c.currency))}</td></tr>
        <tr id="prepaid_${c.card_id}" hidden><td colspan="2" style="text-align:left"></td></tr>`;
    }).join('')}</tbody></table>`;
}

// Keep prepaid money out of portfolio valuation and independent of Expenses.
let mpPrepaidRequest = 0;
async function mpLoadPrepaidBalances(signedIn) {
  const request = ++mpPrepaidRequest;
  const box = document.getElementById('mp_prepaid');
  box.replaceChildren();
  box.onclick = null;
  if (!signedIn) return;
  try {
    const ledger = await mpFetchAll(() => sb.from('transit_card_ledger')
      .select('card_id,name,kind,currency,opening_day,opening_balance,id,day,seq,description,amount,balance')
      .order('card_id').order('day').order('seq'));
    if (request !== mpPrepaidRequest) return;
    const cards = new Map();
    for (const entry of ledger) {
      const id = String(entry.card_id);
      if (!cards.has(id)) cards.set(id, []);
      cards.get(id).push(entry);
    }
    box.innerHTML = mpPrepaidTable(cards);
    box.onclick = e => {
      const row = e.target.closest('tr[data-prepaid]');
      if (!row) return;
      const detail = row.nextElementSibling;
      detail.hidden = !detail.hidden;
      const button = row.querySelector('button');
      button.setAttribute('aria-expanded', String(!detail.hidden));
      button.querySelector('span').textContent = detail.hidden ? '▸' : '▾';
      if (!detail.hidden && !detail.cells[0].firstChild) mpPrepaidDetails(detail.cells[0], cards.get(row.dataset.prepaid));
    };
  } catch {
    if (request === mpPrepaidRequest) box.textContent = 'Prepaid balances unavailable';
  }
}
