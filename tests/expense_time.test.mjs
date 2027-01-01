import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const clock = {value:'utc'};
const refs = {
  periods: [{start_day:'2026-10-19',place:'Georgia'}],
  tripInputs: { trips:[{id:1,country:'GB',start_day:'2026-12-17',end_day:'2026-12-30'}] },
  timedFlights: [{out:Date.parse('2026-12-17T16:40Z'),end:Date.parse('2026-12-17T22:05Z'),from:'Asia/Tbilisi',to:'Europe/London',country:'GB'}],
  revolutTime:new Map([['a',Date.parse('2026-12-07T02:06:29Z')],['b',Date.parse('2026-12-06T22:10Z')]]),
};
const ctx = vm.createContext({mpExpCache:{refs}, mpTimeHtml:r=>r.at || '', mpTripPlaceCountry:p=>p==='Georgia'?'GE':null,
  document:{getElementById:()=>clock}});
vm.runInContext(readFileSync('js/app/expense-time.js','utf8'),ctx);
const a = {src:'revolut_csv',xid:'a',day:'2026-12-07',at:'05:06'};
const b = {...a,xid:'b'};
for (clock.value of ['utc','local']) {
  assert.deepEqual([b,a].sort(ctx.mpExpenseNewest),[a,b]);
  assert.match(ctx.mpExpenseWhen(a),clock.value==='utc'?/02:06/:/06:06/);
  assert.match(ctx.mpExpenseWhen(b),clock.value==='utc'?/2026-12-06 .*22:10/:/2026-12-07 .*02:10/);
}
assert.equal(ctx.mpExpenseLocation(Date.parse('2026-12-17T12:00Z'),refs),'Asia/Tbilisi');
assert.equal(ctx.mpExpenseLocation(Date.parse('2026-12-17T18:00Z'),refs),null);
assert.equal(ctx.mpExpenseLocation(Date.parse('2026-12-17T23:00Z'),refs),'Europe/London');
assert.equal(ctx.mpExpenseLocalInstant(Date.parse('2026-12-07T06:06Z'),refs),Date.parse('2026-12-07T02:06Z'));
assert.equal(ctx.mpExpenseInstant({src:'t_bank_csv:1',day:'2026-12-07',at:'00:30'}),Date.parse('2026-12-06T21:30Z'));
assert.match(ctx.mpExpenseWhen({day:a.day,src:'unknown',at:'11:30'}),/source/);
assert.equal(ctx.mpExpenseWhen({day:a.day,src:'unknown'}),a.day);
const london = {periods:[{start_day:'2026-01-01',place:'London'}]};
for (const day of ['2026-10-25','2026-03-29']) assert.equal(ctx.mpExpenseLocalInstant(Date.parse(day+'T01:30Z'),london),undefined);
const ru = {tripInputs:{trips:[{id:2,country:'RU',start_day:'2025-12-29',end_day:'2026-01-11'}],
  cities:[{trip_id:2,city:'Saint Petersburg',start_day:'2025-12-29',end_day:'2025-12-30'},
    {trip_id:2,city:'Nizhny Novgorod',start_day:'2025-12-31',end_day:'2026-01-05'}]}};
for (const day of ['2025-12-30','2026-01-03']) assert.equal(ctx.mpExpenseLocation(Date.parse(day),ru),'Europe/Moscow');
refs.revolutTime.set('flight', Date.parse('2026-12-17T18:00Z'));
Object.assign(refs.timedFlights[0], {origin:'TBS',destination:'LTN'});
const airborne = {...a,xid:'flight'};
clock.value='local';
assert.match(ctx.mpExpenseWhen(airborne), /22:00.*TBS.*18:00.*LTN/);
clock.value='utc';
assert.doesNotMatch(ctx.mpExpenseWhen(airborne), /TBS|LTN/);
