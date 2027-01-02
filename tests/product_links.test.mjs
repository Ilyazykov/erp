import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = file => readFileSync(new URL('../js/app/' + file, import.meta.url), 'utf8');
const edit = read('expenses-edit.js');
const boot = read('boot.js');
const location = new URL('https://example.org/erp/?product=472&view=group&ccy=USD&code=private#auth');
const opened = [];
const ctx = {
  URL, URLSearchParams, location, window: { location },
  BASE_STEP: { ru: {}, us: {} }, baseApply() {}, mpUpdateAuthUi() {},
  showTab(tab) { opened.push(tab); },
  mpOpenProductView(id, link) { opened.push([id, link.view, link.ccy]); },
};
vm.runInNewContext(edit.slice(edit.indexOf('function mpProductLink('), edit.indexOf('async function mpOpenProductView('))
  + boot.slice(boot.indexOf('let mpAuthUserId;'), boot.indexOf('sb.auth.getSession()')), ctx);
ctx.mpOnAuth(null);
assert.deepEqual(opened, ['products']);
const session = { user: { id: 'test' } };
ctx.mpOnAuth(session);
ctx.mpOnAuth(session);
assert.deepEqual(opened, ['products', [472, 'group', 'USD']]);
assert.equal(ctx.mpProductUrl(472, 'pack', 'RUB').href, 'https://example.org/erp/?product=472&view=pack&ccy=RUB');
for (const id of ['', '-1', '0', '1e5', '2.5', '9007199254740992']) {
  assert.equal(ctx.mpProductLink('?product=' + id), null);
}
console.log('ok   product links wait for login, open once and omit auth parameters');
