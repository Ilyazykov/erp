import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({ Intl });
for (const name of ['expense-time', 'rides', 'trips']) {
  vm.runInContext(readFileSync(new URL('../js/app/' + name + '.js', import.meta.url), 'utf8'), ctx);
}
const data = {
  timeRefs: {
    timeOf: new Map(), revolutTime: new Map([['bolt', Date.parse('2025-12-22T23:12:29Z')]]),
    tripInputs: {trips: [{id:1,country:'RU',start_day:'2025-12-29',end_day:'2026-01-11'}]},
    periods: [{place:'Cyprus',start_day:'2025-10-01'}],
  },
  rideOf: new Map([
    ['t_bank_csv:1|taxi', [{departs_at:'2026-01-06T21:25:00Z'}]],
    ['revolut_csv|bolt', [{departs_at:'2025-12-23T01:16:00Z'}]],
  ]),
};
const taxi = {external_source:'t_bank_csv:1', external_id:'taxi', day:'2026-01-06', paid_at:'2026-01-06T22:26:00Z'};
const bolt = {external_source:'revolut_csv', external_id:'bolt', day:'2025-12-23', paid_at:'2025-12-23T00:12:29Z'};
const payment = {...taxi, external_id:'other', paid_at:'2026-01-06T21:45:00Z'};
for (const mode of ['local','utc']) {
  const time = r => ctx.mpTripRowTime(r, data, mode);
  const display = r => time(r).html.replace(/<[^>]+>/g,'');
  assert.equal(display(taxi), mode === 'local' ? '2026-01-06 21:25' : '2026-01-06 18:25');
  assert.equal(display(bolt), mode === 'local' ? '2025-12-23 01:16' : '2025-12-22 23:16');
  assert.equal(display(payment), mode === 'local' ? '2026-01-06 21:45' : '2026-01-06 18:45');
  assert.equal(display({...payment,paid_at:null}), payment.day);
  assert.equal(time(taxi).order, Date.parse('2026-01-06T18:25Z'));
  assert.ok(time(payment).order > time(taxi).order);
}
console.log('ok   Trips pickup, payment, UTC ordering and local midnight');
