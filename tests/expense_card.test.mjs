import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const source = readFileSync(new URL('../js/app/expenses-edit.js', import.meta.url), 'utf8')
  .match(/^function mpEditAccount\([^]*?^}/m)[0];

function open(account, cardProduct, src = 'receipt_csv') {
  const row = { account, cardProduct, accountOwn: true };
  const forms = [], writes = [];
  const ctx = {
    mpExpCache: { spent: [row, { account: 'Cash' }] }, mpExpRowsOf: () => [row],
    mpEscapeHtml: String, mpShortDesc: String, MP_FIELD: '',
    mpDialog(title, html) {
      const form = {
        html, account: { value: account, addEventListener() {} }, product: {},
        querySelector: () => ({}), closest: () => ({ close() {} }),
        addEventListener(_, handler) { this.submit = () => handler({ preventDefault() {} }); }
      };
      forms.push(form);
      return form;
    },
    sb: { from(table) { return {
      update(fields) { writes.push({ table, ...fields }); return this; },
      eq() { return this; }, select() { return this; }, single() { return this; }
    }; } },
    mpWriteRetry: run => run(), mpExpEdited() {}, mpRenderExpenses() {}
  };
  vm.runInNewContext(source, ctx);
  ctx.mpEditAccount(src, 'test');
  return { forms, writes, row };
}

for (const [bank, product] of [['Ozon Bank', 'current_account'], ['Ozon Bank', 'credit_card'],
  ['Sber', 'debit_card'], ['T-Bank', 'credit_card']]) {
  test(bank + ' ' + product, async () => {
    const { forms, writes, row } = open('<unknown>');
    forms[0].account.value = bank;
    await forms[0].submit();
    assert.deepEqual(writes, []);
    assert.match(forms[1].html, /required/);
    assert.doesNotMatch(forms[1].html, /checked/);
    assert.ok(forms[1].html.includes('value="' + product + '"'));
    forms[1].product.value = product;
    await forms[1].submit();
    assert.deepEqual(writes, [{ table: 'bank_transactions', account: bank, product }, { table: 'expenses', account: bank }]);
    assert.equal(row.cardProduct, product);
  });
}
test('keep existing choice for same bank, clear it for cash, protect statements', async () => {
  const { forms } = open('Ozon Bank', 'credit_card');
  await forms[0].submit();
  assert.match(forms[1].html, /value="credit_card" required checked/);
  const cash = open('Ozon Bank', 'credit_card');
  cash.forms[0].account.value = 'Cash';
  await cash.forms[0].submit();
  assert.equal(cash.writes[0].product, null);
  assert.equal(open('Sber', 'credit_card', 'sber_csv').forms.length, 0);
});
