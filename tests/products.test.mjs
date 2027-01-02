import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ctx = {};
vm.runInNewContext(readFileSync(new URL('../js/app/products.js', import.meta.url), 'utf8'), ctx);
const { mpCatalogSection, mpCatalogRows, mpCatalogFilter } = ctx;
const section = (name_en, store, category) => mpCatalogSection({ name_en, category }, [{ store }]);
assert.equal(section('A Plague Tale: Innocence', 'PlayStation'), 'Games');
assert.equal(section('Bakhetle carrier bag', 'Бахетле'), 'Shopping');
assert.equal(section('Stay: Hotel', 'Otello'), 'Travel');
assert.equal(section('Meal with collectible socks', "McDonald's"), 'Dining');
assert.equal(section('Gift', 'SPAR', 'Personal care'), 'Shopping');
assert.equal(section('Yogurt', 'Магнит'), 'Groceries');
assert.equal(section('Unknown', null), 'Other');

const rows = mpCatalogRows([
  { id: 1, name_en: 'Picnic 48 g', group_name: 'Picnic' },
  { id: 2, name_en: 'No history' },
], [
  { product_id: 1, store: 'SPAR', city: 'Tbilisi', source: 'receipt', unit_price_usd: '1.15' },
  { product_id: 1, store: 'Market', city: 'London', source: 'shelf', unit_price_usd: '1.60' },
  { product_id: 1, store: 'Market', city: 'London', source: 'receipt', unit_price_usd: null },
]);
const filter = options => mpCatalogFilter(rows, { q: '', ...options });
assert.equal(filter({}).length, 2);
assert.equal(filter({})[0].last, null);
assert.equal(filter({ q: 'PICNIC spar' })[0].purchases, 2);
assert.equal(filter({ city: 'London', shop: 'SPAR' }).length, 0);
const [tag] = filter({ group: 'Picnic', source: 'shelf' });
assert.equal(tag.purchases, 0);
assert.equal(tag.min, 1.6);
assert.equal(tag.last, 1.6);
assert.equal(filter({ city: 'Tbilisi' })[0].max, 1.15);
console.log('ok   catalogue sections, manual categories and filtered price history');
