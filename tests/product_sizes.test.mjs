// Checks the prices per 100 g / per litre of a product group (mpPerSize, mpPricePerSize)
// and the order of its shops in the comparison (mpCompareRows).
// Run: node tests/product_sizes.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = readFileSync(new URL('../js/app/expenses-edit.js', import.meta.url), 'utf8');
const code = ['mpPerSize', 'mpPricePerSize', 'mpCompareRows', 'mpUnitComparisons', 'mpPriceSource', 'mpPriceLocation'].map(n => src.match(new RegExp(`^function ${n}\\([^]*?\\n}\\n`, 'm'))[0]).join('\n');
const ctx = {};
vm.runInNewContext(`${code}\nthis.mpPerSize = mpPerSize; this.mpPricePerSize = mpPricePerSize; this.mpCompareRows = mpCompareRows;`, ctx);
const { mpPerSize, mpPricePerSize, mpCompareRows } = ctx;

let failed = 0;
const check = (name, f) => { try { f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); } };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

check('advertised prices show their source and unit without a purchase quantity', () => {
  assert.equal(ctx.mpPriceSource({ source: 'menu', unit: 'pcs', is_from: true }), 'Menu · from');
  assert.equal(ctx.mpPriceSource({ source: 'shelf', unit: 'kg' }), 'Shelf / kg');
  assert.equal(ctx.mpPriceSource({ source: 'receipt', qty: 2, unit: 'pcs' }), '2 pcs');
});

check('airport prices have a separate label in the same city', () => {
  const city = { city: 'Istanbul', country: 'TR' };
  assert.equal(ctx.mpPriceLocation(city), 'Istanbul');
  assert.equal(ctx.mpPriceLocation({ ...city, airport_iata: 'SAW' }), 'Istanbul · ✈ SAW');
  assert.notEqual(ctx.mpPriceLocation({ ...city, airport_iata: 'IST' }), ctx.mpPriceLocation({ ...city, airport_iata: 'SAW' }));
});
check('a pack in grams: the price per 100 g (Cheetos 6 x 13 g for 1.92 $)', () => near(mpPricePerSize(1.92, 'pcs', 78, 'g'), 1.92 / 0.78));
check('kg and g come to the same unit', () => near(mpPricePerSize(3, 'pcs', 1, 'kg'), mpPricePerSize(0.3, 'pcs', 100, 'g')));
check('liquids per litre: 330 ml for 0.85', () => near(mpPricePerSize(0.85, 'pcs', 330, 'ml'), 0.85 / 0.33));
check('a line sold by weight is already per kg', () => near(mpPricePerSize(12, 'kg', 500, 'g'), 1.2));
check('no size or pieces: nothing to compare', () => {
  assert.equal(mpPricePerSize(2, 'pcs', null, null), null);
  assert.equal(mpPricePerSize(2, 'pcs', 6, 'pcs'), null);
  assert.equal(mpPerSize(0, 'g'), null);
});
check('billiards compares sessions per hour', () => {
  near(mpPricePerSize(1.75, 'pcs', 15, 'min'), 7);
  near(mpPricePerSize(7, 'pcs', 60, 'min'), 7);
});
check('shop comparisons use normalized prices and skip missing sizes', () => {
  const sizes = new Map([[1, { size_value: 400, size_unit: 'ml' }]]);
  const row = { product_id: 1, unit: 'pcs', source: 'receipt', day: '2026-12-01', item_id: 1, unit_price_usd: 2 };
  const result = ctx.mpUnitComparisons([row, { ...row, product_id: 2 },
    { ...row, day: '2026-12-02', source: 'shelf', unit: 'l', unit_price_usd: 3 }], sizes);
  assert.equal(result.length, 1);
  assert.equal(result[0].purchases, 1);
  near(result[0].last_usd, 3);
  near(result[0].max_usd, 5);
});
check('weight and volume are different kinds', () => assert.notEqual(mpPerSize(1, 'g').kind, mpPerSize(1, 'l').kind));
check('a group without sizes: its shops together, the cheapest first', () => {
  const own = [{ store: 'Zima', last_usd: '19.79' }], group = [{ store: 'Hurma', last_usd: '10.81' }, { store: 'Mu-Mu', last_usd: '3.98' }];
  assert.equal(mpCompareRows(own, group).map(r => r.store).join(), 'Mu-Mu,Hurma,Zima');
  assert.equal(mpCompareRows(own).length, 1);
});

if (failed) { console.log(`${failed} failed`); process.exit(1); }
