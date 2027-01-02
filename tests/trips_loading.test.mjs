import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = file => readFileSync(new URL('../js/app/' + file, import.meta.url), 'utf8');
let timer, button, stalled = true, draws = 0;
const message = { parentNode: {}, setAttribute() {}, append(btn) { button = btn; }, remove() {} };
const panel = { querySelector: () => message, replaceChildren() { this.innerHTML = ''; } };
const trip = { id: 1, country: 'GB', title: 'London', start_day: '2026-12-01', end_day: '2026-12-10', found: false };
const ctx = vm.createContext({
  AbortController, Intl, setTimeout(fn) { timer = fn; }, clearTimeout() {},
  document: { getElementById: () => panel, createElement: () => ({}) },
  sb: { from(table) {
    const q = new Proxy({}, { get(_, key) {
      if (key === 'then') return resolve => {
        if (table === 'ground_routes' && stalled) return;
        resolve({ data: table === 'trips' ? [trip] : [] });
      };
      if (['insert', 'update', 'delete'].includes(key)) throw Error('unexpected write');
      return () => q;
    } });
    return q;
  } },
  mpEscapeHtml: String, mpRidesByRow: () => new Map(), draw: () => draws++,
});
vm.runInContext(src('common.js') + '\n' + src('trips.js') + '\nmpDrawTrips = draw;', ctx);
const signal = new AbortController().signal;
for (const length of [0, 999, 1000, 2500, 4000, 11710]) {
  const data = Array.from({length}, (_, i) => i);
  const result = await ctx.mpTripExpensePages(() => ({
    range(a,b) { return { abortSignal: async () => ({ data: data.slice(a,b+1) }) }; },
  }), signal);
  assert.deepEqual([...result], data);
}
const extra = ctx.mpTripExtras([
  { category: 'Hotels', counted: true, extrapolated: true, description: 'No statements' },
  { category: 'Visas', counted: false, description: 'Unidentified cash spending' },
  { category: 'Visas', counted: true, extrapolated: false },
  { category: 'Bought for others', counted: false },
  { category: 'Paid by employer' },
]);
for (const part of Object.values(extra)) assert.equal(part.length, 1);
const first = ctx.mpRenderTrips();
assert.equal(ctx.mpRenderTrips(), first);
await new Promise(resolve => setImmediate(resolve));
assert.match(panel.innerHTML, /London/);
assert.equal(draws, 0);
timer();
await first;
assert.equal(button.textContent, 'Retry');
stalled = false;
button.onclick();
await ctx.mpRenderTrips();
assert.equal(draws, 1, message.textContent);
ctx.mpCancelTripLoad();
assert.equal(panel.innerHTML, '');
console.log('ok   trip pages, expense filters, saved list, timeout, retry and sign-out');
