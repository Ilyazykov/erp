-- Every hole, not the first alone: a real pause in trading (TEUR and TUSD from 29.08.2024: fetched
-- again, nothing came) hid the holes after it. update-capital-history marks such a pause in
-- price_sources.real_gap_from and goes on to the next hole.
create or replace function public.price_history_holes(tickers text[], min_gap int default 45)
returns table (ticker text, hole_from date)
language sql stable as $$
  select s.ticker, s.prev
  from (
    select p.ticker, p.day, lag(p.day) over (partition by p.ticker order by p.day) as prev
    from public.price_history p
    where p.ticker = any(tickers)
  ) s
  where s.day - s.prev > min_gap
  order by s.ticker, s.prev
$$;

alter table public.price_sources add column if not exists real_gap_from date[] not null default '{}';
