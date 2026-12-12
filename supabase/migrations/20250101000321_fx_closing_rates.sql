-- fx_history's Yahoo rates were the rate at the start of a London day, taken for its closing one
-- (_shared/fx_days.js, 13.12.2026). A bar's day was kept in UTC: in winter that put a day's start on the
-- day itself, in summer (midnight in London is 23:00 UTC the day before) on the day before -- right by
-- luck, but for Fridays, which got none. Each bar goes to the trading day before it, whose close it is.
-- The central banks' own rates (RUB, GEL, MKD) and ALL, AMD (currency-api) are left as they are.
with bars as (
  select currency, usd_per_unit as v,
         ((day + time '23:30') at time zone 'UTC' at time zone 'Europe/London')::date as bar
  from public.fx_history
  where currency not in ('USD', 'RUB', 'GEL', 'MKD', 'ALL', 'AMD')
), closes as (
  -- a weekend's row is no bar: the rate at the moment it was taken
  select currency, v, bar, lag(bar) over (partition by currency order by bar) as day
  from bars where extract(isodow from bar) <= 5
)
insert into public.fx_history (currency, day, usd_per_unit)
select currency, day, v from closes where day is not null and bar - day <= 7
on conflict (currency, day) do update set usd_per_unit = excluded.usd_per_unit
where fx_history.usd_per_unit is distinct from excluded.usd_per_unit;

-- The dollar prices of securities quoted in those currencies were made at the old rates:
-- update-capital-history takes their own-currency prices again from this day, once.
alter table public.price_sources add column if not exists refetch_from date;
update public.price_sources s
set refetch_from = h.first,
    -- no longer traded: their source was dropped, asked once more
    source = case when s.source <> 'none' then s.source when s.ticker ~ '^RU000' then 'moex_bonds' else 'moex_shares' end
from (select ticker, min(day) as first from public.price_history group by ticker) h
where h.ticker = s.ticker and s.symbol is not null
  and (s.currency not in ('USD', 'RUB')
       or (s.currency is null and s.source = 'yahoo' and s.symbol ~ '\.(PA|DE|MC|MI|AS|L|SW|T|KS|HK|CO)$'));
