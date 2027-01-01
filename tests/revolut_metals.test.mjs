import assert from 'node:assert/strict';
import { planMetalImport } from '../supabase/functions/_shared/revolut_metals.js';

const trade = time => ({
  external_id: `report:2026-12-23T${time}.000Z:XAU:0.05`,
  ticker: 'XAU', trade_date: '2026-12-23', quantity: 0.05, price: 3800, currency: 'USD',
});
const day = trade('00:00:00'), timed = trade('14:26:54'), second = trade('16:00:00');
const unchanged = { insert: [], upgrade: [] };
assert.deepEqual(planMetalImport([timed], [day]), { insert: [], upgrade: [{ old: day, row: timed }] });
assert.deepEqual(planMetalImport([day], [timed]), unchanged);
assert.deepEqual(planMetalImport([timed], [timed]), unchanged);
assert.deepEqual(planMetalImport([second, timed], [timed]), { insert: [second], upgrade: [] });
assert.deepEqual(planMetalImport([timed, second], [day]), { insert: [second], upgrade: [{ old: day, row: timed }] });
for (const patch of [{currency:'EUR'}, {quantity:0.06}, {ticker:'XAG'}, {price:3801}, {trade_date:'2026-12-22'}]) {
  assert.deepEqual(planMetalImport([timed], [{...day, ...patch}]), {insert:[timed], upgrade:[]});
}
