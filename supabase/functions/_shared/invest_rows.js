// Revolut's Invest statement comes two ways: its CSV has every row's time to the
// microsecond, its PDF (read on the page, mpRevolutInvestPdfParse) to the second. The
// rows are keyed by their time, so one deal out of both would be in twice. Plain JS:
// tests/revolut_invest_pdf.test.mjs runs it in node.

const split = id => {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?Z:(.*?)(?::dup\d+)?$/.exec(id);
  return m ? { at: Date.parse(`${m[1]}${(m[2] || '').slice(0, 4)}Z`), whole: !m[2], rest: m[3] } : null;
};

// incoming, existing: [{ external_id }] -> { keep: Map(incoming id -> existing id),
// rename: Map(existing id -> incoming id) }. The same row but for the part of a second:
// a PDF's row takes the key the CSV's has already; a CSV's takes over the PDF's row.
export function matchInvestRows(incoming, existing) {
  const keep = new Map(), rename = new Map();
  const have = new Set(existing.map(r => r.external_id));
  const incomingIds = new Set(incoming.map(r => r.external_id));
  const used = new Set();
  for (const { external_id: id } of incoming) {
    if (have.has(id)) continue;
    const a = split(id);
    if (!a) continue;
    const hit = existing.map(r => r.external_id).filter(x => !used.has(x) && !incomingIds.has(x)).map(x => ({ x, b: split(x) }))
      .filter(({ b }) => b && b.rest === a.rest && a.whole !== b.whole && Math.abs(a.at - b.at) < 1000)
      .sort((p, q) => Math.abs(p.b.at - a.at) - Math.abs(q.b.at - a.at))[0];
    if (!hit) continue;
    used.add(hit.x);
    if (a.whole) keep.set(id, hit.x); else rename.set(hit.x, id);
  }
  return { keep, rename };
}
