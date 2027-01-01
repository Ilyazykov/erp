// Node 22.18+ can run the Edge Function's TypeScript parser directly.
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('annual Revolut CSV uses each account’s currency and the original purchase value', {
  skip: !process.features.typescript && 'requires Node with TypeScript support',
}, async () => {
  const { parseRevolutReport } = await import('../supabase/functions/_shared/revolut_report.ts');
  const report = parseRevolutReport(`"Current Accounts Summaries",,,,
"Personal Account (USD)"
"Average balance Q2 2026",€10,$11,"Closing balance",€18,$20
"Flexible Cash Funds Summaries"
"Flexible Cash Funds  (GBP)"
"Fund ISIN",IE0002RUHW32
"Average balance Q2 2026",£10,€12,"Closing balance",£15,€18
"Commodity Transaction Statements"
"on Purchase date","Description & symbol","Units purchased","Unit price","Unit price","Purchase value","Purchase value"
2026-01-02T12:00:00Z,XAU,0.1,-€3000,,-€300,
2026-01-03T12:00:00Z,XAU,0.1,-$3500,-€3100,-$350,-€310`);
  assert.equal(report.accounts[0].closing, 20);
  assert.equal(report.fundClosing[0].closing, 15);
  assert.deepEqual(report.metals.map(m => [m.value, m.currency]), [[-300, 'EUR'], [-350, 'USD']]);
});
