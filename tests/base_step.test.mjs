// The month base's step toward the selection's base (valuation.js, baseStep).
// Run: node tests/base_step.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = readFileSync(new URL('../js/app/valuation.js', import.meta.url), 'utf8');
const pick = n => src.match(new RegExp(`^function ${n}\\([^]*?\\n}\\n`, 'm'))[0];
const line = n => src.match(new RegExp(`^const ${n} = .*$`, 'm'))[0];
const ctx = {};
vm.createContext(ctx);
vm.runInContext([line('BASE_STEP_PP'), line('zSig'), line('zRedMul'), line('zUnadjust'), line('baseNoBonus'), pick('baseStep'), pick('usTargetFromBase'),
  'this.step = baseStep; this.target = usTargetFromBase; this.noBonus = baseNoBonus;'].join('\n'), ctx);

let failed = 0;
const check = (name, f) => {
  try { f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); }
};
const obj = list => Object.fromEntries(list);
const sum = list => list.reduce((a, [, w]) => a + w, 0);

check('all gray: the start is the holdings, each moves 1 pp toward its goal', () => {
  const b = obj(ctx.step([['A', 30], ['B', 70]], { A: 50, B: 50 }, {}));
  assert.equal(b.A, 49); assert.equal(b.B, 51);
});
check('the bases sum to 100', () => {
  const r = ctx.step([['A', 26], ['B', 14], ['C', 60]], { A: 40, B: 14, C: 46 }, { A: 2.2, B: 1.9, C: -1.8 });
  assert.ok(Math.abs(sum(r) - 100) < 0.05, String(sum(r)));
});
check('green: never falls, even far above its goal', () => {
  const start = obj(ctx.step([['A', 26], ['B', 74]], { A: 40, B: 60 }, { A: 2.2 }));
  const again = obj(ctx.step([['A', 26], ['B', 74]], { A: 40, B: 60 }, { A: 2.2 }));
  assert.deepEqual(start, again);
  // its start is its share with the Z correction taken out; the step doesn't take any more off
  const tw = ctx.target(Object.entries(start), [{ ticker: 'A', date: '2026-12', z_score: 2.2 }]);
  assert.ok(Math.abs(tw.weights.find(r => r.ticker === 'A').target - 40) < 0.1);
});
check('green: rises as far as the others give (the gray one 1 pp)', () => {
  // A: 10% held, Z 2.2: start 10*S - 3*sqrt(0.7), B 90*S, S so they sum to 100 -> A 7.74, B 92.26
  const b = obj(ctx.step([['A', 30], ['B', 70]], { A: 10, B: 90 }, { A: 2.2, B: 0 }));
  assert.ok(Math.abs(b.A - 8.74) < 0.02 && Math.abs(b.B - 91.26) < 0.02, JSON.stringify(b));
  // two gray ones above their goals give 1 pp each: it takes both
  const c = obj(ctx.step([['A', 30], ['B', 35], ['C', 35]], { A: 10, B: 45, C: 45 }, { A: 2.2 }));
  assert.ok(Math.abs(c.A - 9.74) < 0.02, JSON.stringify(c));
});
check('red: rises 1 pp at most', () => {
  // A: 5% held, Z -2 (x0.2): start 25*S, B 95*S -> A 20.83; its goal is 40, it rises 1 pp
  const b = obj(ctx.step([['A', 40], ['B', 60]], { A: 5, B: 95 }, { A: -2 }));
  assert.ok(Math.abs(b.A - 21.83) < 0.02, JSON.stringify(b));
});
check('red: falls as far as the others take', () => {
  // A: 30% held, Z -2: start 150*S, B 70*S -> A 68.18; goal 10; B (gray) takes 1 pp, so A gives 1
  const b = obj(ctx.step([['A', 10], ['B', 90]], { A: 30, B: 70 }, { A: -2 }));
  assert.ok(Math.abs(b.A - 67.18) < 0.02, JSON.stringify(b));
  // a green one taking it all: A goes the whole way down
  const c = obj(ctx.step([['A', 10], ['B', 90]], { A: 30, B: 70 }, { A: -2, B: 3 }));
  assert.ok(Math.abs(c.A - 10) < 0.02, JSON.stringify(c));
});
check('a held stock outside the goal steps down, kept at 0.1% at least', () => {
  const b = obj(ctx.step([['A', 100]], { A: 99.5, X: 0.5 }, {}));
  assert.equal(b.X, 0.1);
});
check('nothing held: the goal as it is', () => {
  const g = [['A', 60], ['B', 40]];
  assert.deepEqual(ctx.step(g, {}, {}), g);
});
check('failed the quality filter and not held: no bonus for being cheap; held: the bonus stays', () => {
  const failedOnes = [{ t: 'BAD', held: false }, { t: 'MINE', held: true }];
  const no = ctx.noBonus({ held: { MINE: 5 }, failed: failedOnes });
  assert.deepEqual([...no], ['BAD']);
  assert.deepEqual([...ctx.noBonus({ held: null, failed: failedOnes })], ['BAD']);
  assert.deepEqual([...ctx.noBonus({ held: { BAD: 1 }, failed: failedOnes })], ['MINE']);
  assert.equal(ctx.noBonus({ held: {} }).size, 0);
  const z = ['BAD', 'MINE'].map(ticker => ({ ticker, date: '2026-12', z_score: 3.2 }));
  const w = ctx.target([['BAD', 0.01], ['MINE', 5], ['A', 94.99]], z, no).weights, of = t => w.find(r => r.ticker === t);
  assert.ok(of('BAD').target < 0.02 && of('BAD').signal === 'neutral' && of('BAD').z === 3.2 && of('BAD').zBuy === 1.5);
  assert.ok(of('MINE').target > 8 && of('MINE').signal === 'buy');
});

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
