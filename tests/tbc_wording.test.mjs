// TBC's card rows, worded one way before 18.12.2026 and another since: the merchant the tables show
// (js/app/expenses-data.js: mpShortDesc) and the day a payment was made (import-bank-csv: madeOn).
// Run: node tests/tbc_wording.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const pick = (src, re) => { const m = src.match(re); if (!m) throw new Error(`${re} not found`); return m[0]; };
const page = read('js/app/expenses-data.js'), fn = read('supabase/functions/import-bank-csv/index.ts');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(`${pick(page, /^function mpShortDesc\([^]*?\n}\n/m)}
${pick(fn, /^const TBC_MADE_RE = [^]*?\nfunction madeOn\([^]*?\n}\n/m).replace(/^function madeOn\(.*$/m, 'function madeOn(bank, description, date) {')}
Object.assign(globalThis, { mpShortDesc, madeOn });`, ctx);

const OLD = 'POS wallet - SPAR, 28.41 GEL, Dec 13 2026 12:00AM,  სასურსათო მაღაზიები, MCC: 5411, VISA, 431571******0000';
const NEW = 'გადახდა - SPAR, ბარათი VISA Wallet, ტრანზაქციის თანხა 14.19 GEL, 2026-12-15 00:00:00, , MCC: 5411, 431571******0000';
const ATM = 'განაღდება - ATM TBC-1 (VERA 2), ბარათი VISA Wallet, ტრანზაქციის თანხა 400.00 USD, 2026-12-17 00:00:00, 431571******0000';
const FEE = 'ATM CASH wallet (Cardless withdrawal commision) - ATM TBC-1 (VERA 2), Dec 17 2026 12:00AM, VISA, 431571******0000';
assert.deepEqual([OLD, NEW, ATM].map(ctx.mpShortDesc), ['SPAR', 'SPAR', 'ATM TBC-1 (VERA 2)']);
// paid in pounds: the bank adds its conversion after the date
const GBP = 'გადახდა - TFL TRAVEL CHARGE, ბარათი VISA Wallet, ტრანზაქციის თანხა 4.90 GBP, 2026-12-17 00:00:00, კონვერტაცია,, MCC: 4111, 431571******0000';
assert.equal(ctx.mpShortDesc(GBP), 'TFL TRAVEL CHARGE');
assert.equal(ctx.madeOn('TBC Bank', GBP, '2026-12-21'), '2026-12-17');
assert.equal(ctx.mpShortDesc('Transfer between your accounts'), 'Transfer between your accounts');
assert.equal(ctx.madeOn('TBC Bank', OLD, '2026-12-16'), '2026-12-13');
assert.equal(ctx.madeOn('TBC Bank', NEW, '2026-12-18'), '2026-12-15');
assert.equal(ctx.madeOn('TBC Bank', ATM, '2026-12-18'), '2026-12-17');
assert.equal(ctx.madeOn('TBC Bank', FEE, '2026-12-18'), '2026-12-17');
assert.equal(ctx.madeOn('TBC Bank', NEW, '2026-12-15'), null);
assert.equal(ctx.madeOn('Sber', NEW, '2026-12-18'), null);
console.log('ok   TBC wordings');
