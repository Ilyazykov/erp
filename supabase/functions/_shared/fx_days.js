// Yahoo's daily bars of a currency pair (<CCY>USD=X) start at midnight in London, and their
// "close" is the rate at that midnight, not the day's last one (checked 12.12.2026 on 22 days
// of hourly rates, and on the ECB's since 2017). So a day's closing rate is the next
// trading day's bar; the last day's is the latest rate there is. Plain JS: tests/fx_days.test.mjs.

const LONDON = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const london = ts => {
  const p = Object.fromEntries(LONDON.formatToParts(new Date(ts * 1000)).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, midnight: p.hour === '00' && p.minute === '00' };
};
const weekday = day => new Date(`${day}T00:00:00Z`).getUTCDay();

// bars: [[unix seconds, close]] oldest first; last: [unix seconds, rate] or null -> [[day, rate at its end]]
export function fxClosingDays(bars, last) {
  // the last bar may be the current moment's, not a day's
  const days = bars.map(([ts, v]) => ({ ...london(ts), v })).filter(b => b.midnight && weekday(b.day) % 6 !== 0);
  const out = new Map();
  for (let i = 0; i + 1 < days.length; i++) out.set(days[i].day, days[i + 1].v);
  if (last && last[1] > 0) {
    // a weekend's rate is Friday's
    let day = london(last[0]).day;
    while (weekday(day) % 6 === 0) day = new Date(Date.parse(`${day}T00:00:00Z`) - 86400_000).toISOString().slice(0, 10);
    const end = days[days.length - 1]?.day;
    if (end && day >= end) out.set(end, last[1]);
    if (!end || day > end) out.set(day, last[1]);
  }
  return [...out].sort((a, b) => a[0].localeCompare(b[0]));
}
