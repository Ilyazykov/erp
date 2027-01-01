// The metal account PDF supplies midnight where the combined report
// supplies the trade time. Reserve exact matches before assigning a day-only
// row, so two real purchases with different times stay separate.
export function planMetalImport(incoming, stored) {
  const midnight = r => r.external_id.includes('T00:00:00.000Z:');
  const exact = new Set(stored.map(r => r.external_id));
  const requested = new Set(incoming.map(r => r.external_id));
  const available = stored.filter(r => !requested.has(r.external_id));
  const insert = [], upgrade = [];
  for (const row of incoming) {
    if (exact.has(row.external_id)) continue;
    const i = available.findIndex(old => old.trade_date === row.trade_date &&
      old.ticker === row.ticker && old.currency === row.currency &&
      Number(old.quantity) === row.quantity && Number(old.price) === row.price &&
      midnight(old) !== midnight(row));
    if (i < 0) insert.push(row);
    else {
      const [old] = available.splice(i, 1);
      if (midnight(old)) upgrade.push({ old, row });
    }
  }
  return { insert, upgrade };
}
