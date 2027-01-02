// Catalogue sections are display hints only. The saved category always wins.
const MP_CATALOG_SECTIONS = ['Groceries', 'Dining', 'Shopping', 'Games', 'Travel', 'Entertainment', 'Services & fees', 'Other'];
function mpCatalogSection(p, prices) {
  const cat = p.category || '';
  if (cat) {
    if (/groceries/i.test(cat)) return 'Groceries';
    if (/restaurant|food delivery/i.test(cat)) return 'Dining';
    if (/games/i.test(cat)) return 'Games';
    if (/entertainment|cinema/i.test(cat)) return 'Entertainment';
    if (/souvenir|household|personal care|shopping|gift|electronic|clothes/i.test(cat)) return 'Shopping';
    if (/travel|taxi|transport|train|flight|hotel|visa/i.test(cat)) return 'Travel';
    if (/fee|tax|subscription|phone|internet|utilities/i.test(cat)) return 'Services & fees';
    return 'Other';
  }
  const name = p.name_en;
  const at = re => prices.some(r => re.test(r.store || ''));
  if (at(/playstation|xbox|^steam$/i)) return 'Games';
  if (/^(tip|sales tax|service (fee|charge)|rounding|small order fee|[cs]gst)\b|\b(delivery and service fee|transfer fee)\b/i.test(name)) return 'Services & fees';
  if (/\b(razors?|detergent|sponge|deodorant|sheet mask|baubles|souvenir|t-shirt|magnet)\b/i.test(name)
      || /^(?:\w+ )?socks\b/i.test(name) || /shopping bags/i.test(p.group_name) || /\b(carrier bag|bag for life|shopping bag)\b/i.test(name)) return 'Shopping';
  if (/^billiards/i.test(name) || at(/Cineworld|Disney Tickets|Theatre|Punting/i)) return 'Entertainment';
  if (/^(stay:|accommodation\b)/i.test(name) || at(/hostel|hotel|travel|airlines|railways|otello|ryanair|easyjet|победа|ржд|vvppk|tallink|viking line|clickavia|blablacar|ecolines|eurolines|goeuro|onetwotrip|onnibus|polskibus|superkassa|tickets\.ru|trip\.ru|tripsta|uber boat|unitiki|wingie|hostal|хостел|alberg|la posada/i)) return 'Travel';
  if (at(/google store|kotsovolos|galeries lafayette|glorious britain|vlyubis|mini mall|gvirila/i)) return 'Shopping';
  if (at(/tax department|magticom|альфа-банк/i)) return 'Services & fees';
  if (prices.some(r => r.source === 'menu') || at(/^(Berezka|Bon Appetit|Cédric Grolet|Chez Francis|Chin Chin|Chipotle|Cocorico|CVI\.CHE 105|Das Kitchens|Draught Microbrewery|Duckit|Exceed|Fast Break|Fire Wok|Frankie & Benny's|Grabli|Hurma|İstanbul Döner|Jusai|McDonald's|Mu-Mu|Mugsy's|Paradosiaki|Paro|Pint Shop|Riverside Studios|Samurai|Shawarma Houzz|Sol|Sonder|Sushi Hut|Sushi Town Vera|Tam em|The Hide|Vkusno — i tochka|Wendy's|Zima|Кафе Азия|Теремок)$/i)) return 'Dining';
  if (at(/^(SPAR|FIX Dessert Chocolatier|Damascus Market|Iceland|Jubilee Food & Wine|Oscar Convenience Store|Sainsbury's|Walnut|WHSmith|Бахетле|ВинЛаб|Магнит|Магнолия|Пятёрочка)$/i)
      || /^(Sainsbury's|Taste the Difference) /i.test(name) || ['g','kg','ml','l'].includes(p.size_unit)) return 'Groceries';
  return 'Other';
}

function mpCatalogRows(products, prices) {
  const by = new Map();
  for (const r of prices) {
    if (!by.has(r.product_id)) by.set(r.product_id, []);
    by.get(r.product_id).push(r);
  }
  return products.map(p => {
    const history = by.get(p.id) || [];
    const section = mpCatalogSection(p, history);
    const search = [p.name_en, p.brand, p.note, p.group_name, p.category, section,
      ...history.flatMap(r => [r.store, r.city, r.country])].join(' ').toLowerCase();
    return { ...p, section, search, history };
  });
}

// History arrives ordered by day and item id, with purchases after tags on the same day.
function mpCatalogFilter(rows, filters) {
  const terms = filters.q.trim().toLowerCase().split(/\s+/);
  const result = [];
  for (const p of rows) {
    if (!terms.every(t => p.search.includes(t)) || (filters.group && p.group_name !== filters.group)) continue;
    const history = p.history.filter(r => (!filters.city || r.city === filters.city)
      && (!filters.shop || r.store === filters.shop) && (!filters.source || r.source === filters.source));
    if (!history.length && (filters.city || filters.shop || filters.source)) continue;
    const latest = history.at(-1);
    const values = history.map(r => r.unit_price_usd).filter(v => v != null).map(Number).filter(Number.isFinite);
    result.push({ ...p, latest, last: latest?.unit_price_usd == null ? null : Number(latest.unit_price_usd),
      min: values.length ? Math.min(...values) : null, max: values.length ? Math.max(...values) : null,
      day: latest?.day || '', purchases: history.filter(r => r.source === 'receipt').length,
      shops: [...new Set(history.map(r => r.store).filter(Boolean))], observations: history.length });
  }
  return result;
}

let mpCatalogRequest = 0;
function mpClearCatalog() {
  mpCatalogRequest++;
  const panel = document.getElementById('mp_products_panel');
  delete panel.catalogState;
  panel.replaceChildren();
}
async function mpRenderProductList() {
  const wrap = document.getElementById('mp_products_panel');
  if (!wrap || !mpIsSignedIn) return;
  const request = ++mpCatalogRequest;
  if (!wrap.children.length) wrap.textContent = 'Loading products…';
  let products, prices;
  try {
    [products, prices] = await Promise.all([
      mpFetchAll(() => sb.from('products').select('id, name_en, brand, size_value, size_unit, note, category, group_name').is('merged_into', null).order('name_en').order('id')),
      mpFetchAll(() => sb.from('product_price_history').select('product_id, day, item_id, store, city, country, unit_price_usd, source, is_from, unit').order('day').order('item_id')),
    ]);
  } catch {
    if (request === mpCatalogRequest && mpIsSignedIn) wrap.textContent = 'Could not load products. Reopen this tab to retry.';
    return;
  }
  if (request !== mpCatalogRequest || !mpIsSignedIn) return;
  const rows = mpCatalogRows(products, prices);
  const defaultSection = rows.some(p => p.section === 'Groceries') ? 'Groceries' : '';
  const state = wrap.catalogState ||= { section: defaultSection,
    q: '', city: '', shop: '', source: '', group: '', key: 'day', dir: -1 };
  const esc = mpEscapeHtml;
  const options = (key, label, values) => {
    const choices = [...new Set(values.filter(Boolean))].sort((a,b) => a.localeCompare(b));
    if (!choices.includes(state[key])) state[key] = '';
    return `<select name="${key}" aria-label="${label}"><option value="">${label}</option>${choices.map(v =>
      `<option${state[key] === v ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
  };
  wrap.innerHTML = `<div class="catalog-title"><strong>Products</strong><span aria-live="polite"></span></div>
    <div class="catalog-sections"></div>
    <div class="catalog-tools">
      <input type="search" name="q" placeholder="Search products, brands or shops" aria-label="Search products" value="${esc(state.q)}">
      ${options('group', 'All groups', rows.map(p => p.group_name))}
      ${options('city', 'All cities', prices.map(r => r.city))}
      ${options('shop', 'All shops', prices.map(r => r.store))}
      <select name="source" aria-label="Price source"><option value="">All sources</option><option value="receipt">Receipts</option><option value="shelf">Shelf prices</option><option value="menu">Menu prices</option></select>
      <button type="button" data-reset>Reset</button>
    </div>
    <div class="catalog-list"></div>
    <div class="note">Select a group to see its variants · USD at each day’s rate · Purchases count receipt lines only · Select a product for its full price history.</div>`;
  wrap.querySelector('[name=source]').value = state.source;
  const table = wrap.querySelector('.catalog-list');
  const sections = wrap.querySelector('.catalog-sections');
  const usd = v => v == null ? '—' : '$' + v.toFixed(2);
  const sub = text => text ? `<small>${esc(text)}</small>` : '';
  const row = p => {
    const r = p.latest;
    const basis = mpPerSize(1, r?.unit && r.unit !== 'pcs' ? r.unit : p.size_unit);
    const per = p.last == null ? null : mpPricePerSize(p.last, r.unit, p.size_value, p.size_unit);
    const source = { receipt: 'Receipt', menu: 'Menu', shelf: 'Shelf' }[r?.source] || '';
    const unit = r?.unit && r.unit !== 'pcs' ? '/' + esc(r.unit) : '';
    return `<tr data-id="${p.id}">
      <td><button type="button" data-open>${esc(p.name_en)}</button>${sub([!state.section && p.section, p.brand && !p.name_en.toLowerCase().includes(p.brand.toLowerCase()) && p.brand, p.note].filter(Boolean).join(' · '))}</td>
      <td>${p.group_name ? `<button type="button" data-group="${esc(p.group_name)}">${esc(p.group_name)}</button>` : '—'}</td>
      <td>${p.size_value == null ? '—' : Number(p.size_value) + ' ' + esc(p.size_unit)}</td>
      <td title="${esc(p.shops.join(', '))}">${esc(r?.store || '—')}${sub([r?.city, source].filter(Boolean).join(' · '))}</td>
      <td>${p.purchases}${sub(p.observations > p.purchases ? p.observations + (p.observations === 1 ? ' price' : ' prices') : '')}</td>
      <td>${r?.is_from ? 'from ' : ''}${usd(p.last)}${unit}${sub(per != null && basis ? usd(per) + ' / ' + basis.label : '')}</td>
      <td>${p.min === p.max ? '—' : usd(p.min) + ' – ' + usd(p.max)}</td><td>${p.day || '—'}</td></tr>`;
  };
  function draw() {
    const filtered = mpCatalogFilter(rows, state);
    const list = filtered.filter(p => !state.section || p.section === state.section);
    const { key, dir } = state;
    const missing = v => v == null || v === '';
    list.sort((a,b) => {
      const x = a[key], y = b[key];
      const byValue = missing(x) || missing(y) ? missing(x) - missing(y)
        : dir * (typeof x === 'number' ? x - y : x.localeCompare(y));
      return byValue || a.name_en.localeCompare(b.name_en);
    });
    wrap.querySelector('.catalog-title span').textContent = `${list.length} of ${rows.length} products · ${new Set(list.flatMap(p => p.shops)).size} shops`;
    sections.innerHTML = ['', ...MP_CATALOG_SECTIONS].map(s => {
      const n = s ? filtered.filter(p => p.section === s).length : filtered.length;
      return `<button type="button" data-section="${esc(s)}" aria-pressed="${s === state.section}">${esc(s || 'All')} <span>${n}</span></button>`;
    }).join('');
    const head = (k, title) => `<th aria-sort="${key !== k ? 'none' : dir > 0 ? 'ascending' : 'descending'}"><button type="button" data-sort="${k}">${title}${key === k ? dir > 0 ? ' ▲' : ' ▼' : ''}</button></th>`;
    table.innerHTML = list.length ? `<table class="data-table"><thead><tr>
      ${head('name_en','Product')}${head('group_name','Group')}<th>Size</th><th>Latest shop</th>
      ${head('purchases','Purchases')}${head('last','Last price')}<th>Low – high</th>${head('day','Last seen')}
      </tr></thead><tbody>${list.map(row).join('')}</tbody></table>` : '<div class="empty-note">No matching products. Try another section or reset filters.</div>';
    table.scrollTop = 0;
  }
  const tools = wrap.querySelector('.catalog-tools');
  tools.oninput = e => {
    state[e.target.name] = e.target.value;
    if (e.target.name === 'group' && state.group) state.section = '';
    draw();
  };
  tools.querySelector('[data-reset]').onclick = () => {
    state.section = defaultSection;
    state.key = 'day';
    state.dir = -1;
    for (const el of tools.querySelectorAll('[name]')) state[el.name] = el.value = '';
    draw();
  };
  sections.onclick = e => {
    const btn = e.target.closest('[data-section]');
    if (btn) { state.section = btn.dataset.section; draw(); }
  };
  table.onclick = e => {
    const { sort, group } = e.target.closest('button')?.dataset || {};
    if (sort) {
      state.dir = state.key === sort ? -state.dir : ['name_en','group_name'].includes(sort) ? 1 : -1;
      state.key = sort;
      draw();
    } else if (group) {
      state.section = '';
      state.group = tools.querySelector('[name=group]').value = group;
      state.q = tools.querySelector('[name=q]').value = '';
      draw();
    } else {
      const tr = e.target.closest('tr[data-id]');
      if (tr) mpOpenProductView(Number(tr.dataset.id));
    }
  };
  draw();
}
