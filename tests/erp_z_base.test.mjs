// Portfolio Z / ERP Z by the current base and the stocks share from it (valuation.js: erpZByBase, allocSplit).
// Run: node tests/erp_z_base.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const src = read('js/app/valuation.js');
const pick = n => src.match(new RegExp(`^function ${n}\\([^]*?\\n}\\n`, 'm'))[0];
const ctx = { val: v => (v === '' || v == null ? null : Number(v)) };
vm.createContext(ctx);
vm.runInContext(`${pick('byBaseMonthly')}${pick('erpByBase')}${pick('erpZByBase')}${pick('allocSplit')}this.erp = erpByBase; this.z = erpZByBase; this.split = allocSplit;`, ctx);
const near = (a, b, what, eps = 1e-3) => { assert.ok(Math.abs(a - b) < eps, `${what}: ${a}, not ${b}`); console.log('ok  ', what); };

// weights, a fund without a Z, a company from ru_zscore.csv, a month without OFZ filled in between
const rows = [
  { date: '2026-01', A_z: '1', B_z: '', ofz_z: '0' },
  { date: '2026-02', A_z: '1', B_z: '3', ofz_z: '' },
  { date: '2026-03', A_z: '1', B_z: '3', ofz_z: '0.5' }];
const r = ctx.z([['A', 60], ['B', 20], ['FUND', 10], ['C', 10]], rows, [], [{ ticker: 'C', date: '2026-03', z_score: '-2' }]);
near(r.portZ[0], 1, 'a month with one Z');
near(r.portZ[2], (60 + 60 - 20) / 90, 'weighted by the base, the fund left out');
near(r.erpZ[1], (1 + (100 / 90 - 0.5)) / 2, 'a gap filled evenly');

// by composite_valuation.py's own weights on the real data: its own numbers
const csv = p => { const [h, ...l] = read(p).trim().split(/\r?\n/).map(x => x.split(',')); return l.map(c => Object.fromEntries(h.map((k, i) => [k, c[i]]))); };
const py = [...read('erp_valuation/composite_valuation.py').match(/^WEIGHTS = \{([^}]*)\}/m)[1].matchAll(/'(\w+)': ([\d.]+)/g)].map(m => [m[1], Number(m[2])]);
const real = csv('data/composite_valuation.csv'), all = ctx.z(py, real, [], []);
// (the first months, with a third of the weights at most: none here, a value there)
const thin = (x, v) => v == null && x.date < '2020-01';
const worst = (mine, key) => Math.max(...real.map((x, i) => (x[key] === '' ? (mine[i] == null ? 0 : 9) : thin(x, mine[i]) ? 0 : mine[i] == null ? 9 : Math.abs(mine[i] - Number(x[key])))));
console.log('    left out:', real.filter((x, i) => x.portfolio_z !== '' && all.portZ[i] == null).map(x => x.date).join(' ') || 'none');
near(worst(all.portZ, 'portfolio_z'), 0, 'every month as composite_valuation.py: Portfolio Z', 2e-3);
near(worst(all.erpZ, 'composite_erp_z'), 0, 'every month as composite_valuation.py: ERP Z', 2e-3);

const ey = ctx.erp(py, real, [], []);
near(worst(ey.portYield, 'portfolio_yield'), 0, 'every month as composite_valuation.py: Portfolio EY', 2e-3);
near(worst(ey.erp, 'erp'), 0, 'every month as composite_valuation.py: ERP', 2e-3);
const one = [{ date: '2026-03', A_yield: '10', ofz10y: '15' }];
near(ctx.erp([['A', 50], ['R', 25], ['E', 25]], one, [], [{ ticker: 'R', date: '2026-03', metric: 'Revenue', yield_pct: '300' },
  { ticker: 'E', date: '2026-03', metric: 'EY', yield_pct: '40' }]).erp[0], 5, 'a revenue yield is not an earnings yield');
near(ctx.erp([['R', 50], ['P', 50]], one, [], [{ ticker: 'R', date: '2026-03', metric: 'Revenue', yield_pct: '300', ey_pct: '20' },
  { ticker: 'P', date: '2026-03', metric: 'EY', yield_pct: '107', ey_pct: '16' }]).erp[0], 3, "ey_pct first: the whole company's");

const few = [{ date: '2019-01', S_yield: '42', L_yield: '', ofz10y: '8' }, { date: '2019-03', S_yield: '30', L_yield: '12', ofz10y: '8' }];
assert.equal(ctx.erp([['S', 2], ['L', 98]], few, [], []).portYield[0], null); console.log('ok   a month with 2% of the base only: none');

// zscore_weights.py's allocation_split
near(ctx.split(18.9513, 1.9053), 21.0310, 'the split past the threshold');
near(ctx.split(18.9513, 1.5), 18.9513, 'none within it');
near(ctx.split(2, -9), 0, 'never below 0');
console.log('ALL PASSED');
