// Checks the page's reading of TBC Bank's statement as a PDF (js/app/portfolio-import.js: mpIsTbcPdf,
// mpTbcPdfParse, mpTbcPdfCsvs) on made-up rows shaped like the real ones': downloaded with the bank's
// site in English (22.11.2026) and in Georgian (14.12.2026); the descriptions come out as the bank's
// CSV has them (a stored row is found by its description), the balances and totals are checked, and
// the currencies' accounts, which share one IBAN, are told apart.
// Run: node tests/tbc_pdf.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

let failed = 0;
const check = async (name, f) => {
  try { await f(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n', e.message); }
};
const src = readFileSync(new URL('../js/app/portfolio-import.js', import.meta.url), 'utf8');
const pick = re => { const m = src.match(re); if (!m) throw new Error(`${re} not in portfolio-import.js`); return m[0]; };
const fn = n => pick(new RegExp(`^(async )?function ${n}\\([^]*?\\n}\\n`, 'm'));
const IBAN = 'GE00TB0000000000000001';
const ctx = { File: class { constructor(p, name) { this.text = p.join(''); this.name = name; } }, sb: null, mpFetchAll: async () => ctx.stored, tbcMatchAccount: async () => null, stored: [] };
vm.createContext(ctx);
vm.runInContext(`${pick(/^const MP_TBC_PDF_WORDS = [^]*?\n\];\n/m)}${pick(/^const MP_TBC_CATEGORIES = [^]*?\n};\n/m)}
const TBC_ACCOUNTS = { 1: { currency: 'GEL', product: 'current_account', iban: '${IBAN}' }, 2: { currency: 'USD', product: 'current_account', iban: '${IBAN}' } };
${['mpIsTbcPdf', 'mpTbcDescription', 'mpTbcPdfParse', 'mpTbcPdfCsvs', 'tbcKindOf'].map(fn).join('\n')}
Object.assign(globalThis, { mpIsTbcPdf, mpTbcPdfParse, mpTbcPdfCsvs });`, ctx);
const plain = v => JSON.parse(JSON.stringify(v));

// pdf.js's rows: each line its pieces as "x:text", " | " between them
const rows = lines => lines.map(l => ({ cells: l.split(' | ').map(p => { const [, x, s] = p.match(/^(\d+):(.*)$/); return { x: Number(x), s }; }) }));
const GE_COLS = ['60:თარიღი | 204:დანიშნულება | 451:დამატებითი ინფორმაცია | 656:გასული | 709:შემოსული | 768:ბალანსი', '660:თანხა | 719:თანხა'];
const georgian = ({ cur = 'GEL', open, close, out, inn }, body) => rows([
  `58:ამონაწერი ანგარიშიდან: | 236:${IBAN} | 441:14/09/2026 | 495:- | 507:14/12/2026 | 617:14/12/2026 13:11:22`,
  '58:ანგარიშის მფლობელი: | 234:ვიღაც',
  `58:საწყისი ნაშთი | 281:${open} | 306:${cur}`,
  '461:ამონაწერი შესაძლოა შეიცავდეს ბანკის მიერ დაუავტორიზებელი',
  `58:საბოლოო ნაშთი | 271:${close} | 306:${cur}`,
  `58:სულ გასული თანხა | 261:${out} | 306:${cur}`,
  `58:სულ შემოსული თანხა | 261:${inn} | 306:${cur}`,
  ...GE_COLS, ...body]);
const LARI = georgian({ open: '0.00', close: '740.48', out: '1259.52', inn: '2000.00' }, [
  '54:28/10/2026 | 107:Currency exchange (კროს-კურსი: 1 EUR = 2.8560 GEL) | 367:ვიღაც, TBCBGE22 | 704:2000.00 | 766:2000.00',
  '54:28/10/2026 | 107:დეპოზიტზე თანხის ჩარიცხვა (ხელშ. #000000001- | 367:ვიღაც, TBCBGE22 | 649:1000.00 | 766:1000.00',
  '107:000000002)',
  '409:1 - 2',
  ...GE_COLS,
  '54:08/12/2026 | 107:POS wallet - some cafe llc, 39.78 GEL, Dec 6 2026 | 367:თიბისი ბანკის VISA ბარათებით | 649:39.78 | 766:960.22',
  '107:12:00AM, რესტორანი, კაფე, ბარი, MCC: 5812, VISA, | 367:ბანკის ტერმინალებ, TBCBGE22,',
  '107:431571******0000',
  '54:11/12/2026 | 107:POS - rs.ge1, 219.74 GEL, Dec 10 2026 9:46PM, სხვადასხვა | 367:TBCBank_ის VISA ბარათებით | 649:219.74 | 766:740.48',
  '107:ხარჯები, MCC: 9311, VISA, 431571******0000 | 367:მერჩანტებში შესრულებულ',
  '409:2 - 2',
]);
const DESC = [
  'Currency exchange (კროს-კურსი: 1 EUR = 2.8560 GEL)',
  'დეპოზიტზე თანხის ჩარიცხვა (ხელშ. #000000001-000000002)',
  'POS wallet - some cafe llc, 39.78 GEL, Dec  6 2026 12:00AM,  რესტორანი, კაფე, ბარი, MCC: 5812, VISA, 431571******0000',
  'POS - rs.ge1, 219.74 GEL, Dec 10 2026  9:46PM,  სხვადასხვა ხარჯები, MCC: 9311, VISA, 431571******0000',
];

await check('a Georgian statement: two pages, wrapped lines, the descriptions as in the CSV', () => {
  assert.equal(ctx.mpIsTbcPdf(LARI), true);
  const p = plain(ctx.mpTbcPdfParse({ rows: LARI }));
  assert.equal(p.error, undefined);
  assert.deepEqual([p.iban, p.currency, p.from, p.to, p.closing], [IBAN, 'GEL', '2026-09-14', '2026-12-14', 740.48]);
  assert.deepEqual(p.txs.map(t => t.amount), [2000, -1000, -39.78, -219.74]);
  assert.deepEqual(p.txs.map(t => t.description), DESC);
});

await check('an English statement: Latin-letter categories put back into Georgian', () => {
  const r = rows([
    `58:Account Statement: | 236:${IBAN} | 442:01/11/2026 | 495:- | 507:22/11/2026 | 616:22/11/2026 00:16:29`,
    '58:Opening Balance | 271:100.00 | 306:GEL', '58:Closing Balance | 271:137.35 | 306:GEL',
    '58:Total Paid out | 266:62.65 | 306:GEL', '58:Total Paid in | 266:100.00 | 306:GEL',
    '66:Date | 226:Description | 500:Additional Information | 703:Paid | 740:Paid | 772:Balance', '704:Out | 746:In',
    '54:02/11/2026 | 106:POS - SOMEWHERE, 62.65 GEL, Nov 1 2026 12:00AM, restorani, kape, | 400:tibisi bankis | 696:62.65 | 771:37.35',
    '106:bari, MCC: 5812, VISA, 431571******0000 | 400:terminaleb',
    '54:02/11/2026 | 106:Transfer between your accounts | 400:i/m vighats | 735:100.00 | 771:137.35',
  ]);
  assert.equal(ctx.mpIsTbcPdf(r), true);
  const p = plain(ctx.mpTbcPdfParse({ rows: r }));
  assert.deepEqual(p.txs.map(t => [t.description, t.amount]), [
    ['POS - SOMEWHERE, 62.65 GEL, Nov  1 2026 12:00AM,  რესტორანი, კაფე, ბარი, MCC: 5812, VISA, 431571******0000', -62.65],
    ['Transfer between your accounts', 100]]);
});

await check('the dollar account (the same IBAN): its own number; a cash-in, a balance below zero', async () => {
  const r = georgian({ cur: 'USD', open: '0.00', close: '61.00', out: '100.00', inn: '161.00' }, [
    '54:30/10/2026 | 107:,30/10/2026,ანგარიშზე თანხის შეტანა,USD, შემომტანი: ვიღაც | 367:JSC TBC BANK | 704:61.00 | 766:61.00',
    '54:27/11/2026 | 107:კონვერტაცია (კროს-კურსი: 1 USD = 2.5795 GEL) | 367:ვიღაც | 649:100.00 | 766:-39.00',
    '54:29/11/2026 | 107:Transfer between your accounts | 367:ვიღაც | 704:100.00 | 766:61.00',
  ]);
  const [o] = await ctx.mpTbcPdfCsvs([{ name: 'a.pdf', rows: r }]);
  const lines = o.file.text.trim().split('\n');
  assert.equal(lines.length, 4);
  assert.ok(lines.slice(1).every(l => l.startsWith('TBC Bank,2,current_account,USD,')), o.file.text);
  assert.match(lines[1], /"ანგარიშზე თანხის შეტანა,USD, შემომტანი: ვიღაც",61,61\.00/);
});

await check('rows already stored are found by their description', async () => {
  ctx.stored = plain([...DESC.keys()].map(i => ({ external_id: `1:${['2026-10-28', '2026-10-28', '2026-12-08', '2026-12-11'][i]}::${DESC[i]}:${[2000, -1000, -39.78, -219.74][i]}` })));
  const [o] = await ctx.mpTbcPdfCsvs([{ name: 'a.pdf', rows: LARI }]);
  assert.match(o.text, /: 4 transaction\(s\), balance 740\.48\./);
});

await check("a statement whose rows don't add up isn't loaded", () => {
  const r = plain(LARI);
  r.find(x => x.cells.some(c => c.s === '960.22')).cells.find(c => c.s === '960.22').s = '960.23';
  assert.match(ctx.mpTbcPdfParse({ rows: r }).error, /balance after a row of 2026-12-08/);
});

process.exit(failed ? 1 : 0);
