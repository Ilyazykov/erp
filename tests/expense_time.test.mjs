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
const ctx = vm.createContext({mpExpCache:{refs}, mpTimeHtml:r=>r.at || '', mpTripPlaceCountry:p=>({Georgia:'GE',Belgrade:'RS'})[p],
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

// Source clocks are independent of the browser and the traveller's location.
const instant = (src, day, at, more = {}) => ctx.mpExpenseInstant({src, day, at, ...more});
for (const src of ['tbank_api:1','atomyze_xlsx:1','finuslugi_csv:1','yoomoney_csv','yoomoney_email:1','qiwi_csv:1','wise_csv:1']) {
  assert.equal(instant(src,'2026-01-01','01:15'), Date.parse('2025-12-31T22:15Z'),src);
}
for (const src of ['freedom24_xlsx','revolut_invest_csv','remotepass_csv:usd','mobile_balance']) {
  assert.equal(instant(src,'2026-06-01','13:30'),Date.parse('2026-06-01T13:30Z'),src);
}
assert.equal(instant('credo_bank_csv:1','2026-06-01','13:30'),Date.parse('2026-06-01T09:30Z'));
assert.equal(instant('ibkr_csv','2026-06-01','09:30'),Date.parse('2026-06-01T13:30Z'));
assert.equal(instant('ibkr_csv','2026-12-01','09:30'),Date.parse('2026-12-01T14:30Z'));
assert.equal(instant('ibkr_csv','2026-11-01','01:30'),undefined);
assert.equal(instant('ibkr_csv','2026-03-08','02:30'),undefined);
const ride = {src:'wheely_csv:company',description:'Wheely ride (Moscow)',day:'2026-12-07',at:'20:54'};
assert.equal(ctx.mpExpenseInstant(ride),Date.parse('2026-12-07T17:54Z'));
clock.value='local';
assert.match(ctx.mpExpenseWhen(ride),/Moscow.*20:54/);
for (const src of ['estimate_transfer:1','estimate_broker','estimate_fee:1','cash_csv:extrapolated']) {
  assert.equal(ctx.mpExpenseWhen({day:a.day,src,at:'12:00'}),a.day);
}
refs.timedFlights = [{out:Date.parse('2026-12-30T21:45Z'),end:Date.parse('2026-12-31T02:00Z'),from:'Europe/Istanbul',to:'Europe/Moscow'}];
const receipt = {src:'receipt_csv',day:'2026-12-31',at:'05:36',ts:'2026-12-31T05:36:00Z',handTime:true};
const trade = {src:'ibkr_csv',day:'2026-12-30',at:'21:35'};
for (clock.value of ['utc','local']) {
  assert.match(ctx.mpExpenseWhen(receipt),clock.value==='utc'?/02:36/:/05:36/);
  assert.deepEqual([trade,receipt].sort(ctx.mpExpenseNewest),[receipt,trade]);
}

refs.receiptOf = new Map([['boc_csv|r', {
  source:'receipt_csv', purchasedAt:'2025-08-17T12:31:00Z', country:'CY', city:'Limassol',
}]]);
const dateOnly = {src:'boc_csv',xid:'r',day:'2025-08-19',at:''};
clock.value='utc';
assert.match(ctx.mpExpenseWhen(dateOnly),/2025-08-17.*время из чека.*09:31/);
assert.equal(dateOnly.day,'2025-08-19');
assert.equal(ctx.mpExpenseInstant({...dateOnly,src:'sber_csv:1',at:'19:35'}), Date.parse('2025-08-19T16:35Z'));
assert.equal(ctx.mpExpenseLocation(Date.parse('2022-08-06T09:01Z'), {
  tripInputs:{trips:[{id:1,country:'PS',start_day:'2022-08-06',end_day:'2022-08-06'}],
    cities:[{trip_id:1,city:'Bethlehem',start_day:'2022-08-06',end_day:'2022-08-06'}]},
}), 'Asia/Hebron');
assert.equal(ctx.mpExpenseLocation(Date.parse('2024-08-05T08:23Z'), {
  periods:[{start_day:'2024-08-05',place:'Belgrade, Turkey'}],
  timedFlights:[{out:Date.parse('2024-08-07T12:35Z'),from:'Europe/Belgrade'}],
}), 'Europe/Belgrade');
assert.equal(ctx.mpExpenseMerchantZone({description:'R LENTOASEMA WESTWING VANTAA FIN'}),'Europe/Helsinki');
assert.equal(ctx.mpExpenseMerchantZone({description:'Online booking in London'}),undefined);
