// Checks the city of a place's address from OpenStreetMap (mpCityName).
// Run: node tests/place_city.test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = readFileSync(new URL('../js/app/expenses-data.js', import.meta.url), 'utf8');
const ctx = {};
vm.runInNewContext(`${src.match(/^function mpCityName\([^]*?\n}\n/m)[0]}\nthis.mpCityName = mpCityName;`, ctx);
const city = (name, country_code = 'gb') => ctx.mpCityName({ city: name, country_code });

for (const part of ['City of Westminster', 'City of London', 'Greater London', 'London Borough of Camden']) assert.equal(city(part), 'London', part);
assert.equal(city('Windsor'), 'Windsor');
assert.equal(city('Greater London', 'ca'), 'Greater London');
assert.equal(ctx.mpCityName({ town: 'Watford', country_code: 'gb' }), 'Watford');
assert.equal(ctx.mpCityName({}), '');
console.log('ok   London is one city, the others as they come');
