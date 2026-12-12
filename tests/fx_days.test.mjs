// Checks a currency's closing rates out of Yahoo's daily bars (supabase/functions/_shared/fx_days.js).
// Run: node tests/fx_days.test.mjs
import assert from 'node:assert/strict';
import { fxClosingDays } from '../supabase/functions/_shared/fx_days.js';
const t = s => Date.parse(s) / 1000;
const same = (name, got, want) => { assert.deepEqual(got, want, name); console.log('ok  ', name); };

same("winter: a day's close is the next bar, Friday's is Monday's, the last day's the latest rate",
  fxClosingDays([[t('2026-12-03T00:00Z'), 1], [t('2026-12-04T00:00Z'), 2], [t('2026-12-07T00:00Z'), 3]], [t('2026-12-07T22:00Z'), 4]),
  [['2026-12-03', 2], ['2026-12-04', 3], ['2026-12-07', 4]]);
same('summer: London midnight is 23:00 UTC the day before',
  fxClosingDays([[t('2026-07-01T23:00Z'), 1], [t('2026-07-02T23:00Z'), 2], [t('2026-07-05T23:00Z'), 3]], null),
  [['2026-07-02', 2], ['2026-07-03', 3]]);
same("a weekend's current rate is Friday's, its bar no day of its own",
  fxClosingDays([[t('2026-12-10T00:00Z'), 1], [t('2026-12-11T00:00Z'), 2], [t('2026-12-12T19:59Z'), 3]], [t('2026-12-12T19:59Z'), 3]),
  [['2026-12-10', 2], ['2026-12-11', 3]]);
same("a day whose bar isn't there yet",
  fxClosingDays([[t('2026-12-10T00:00Z'), 1], [t('2026-12-11T09:30Z'), 2]], [t('2026-12-11T10:00Z'), 3]),
  [['2026-12-10', 3], ['2026-12-11', 3]]);
same('no latest rate: the last day is left out', fxClosingDays([[t('2026-12-10T00:00Z'), 1], [t('2026-12-11T00:00Z'), 2]], null), [['2026-12-10', 2]]);
console.log('\nall passed');
