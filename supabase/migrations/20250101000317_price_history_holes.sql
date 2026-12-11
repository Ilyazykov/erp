-- The first hole in a ticker's stored closes: the day before a gap of more than min_gap days.
-- update-capital-history fetched a history that stopped part way (a MOEX page that failed): the
-- days update-market-prices wrote after it made the next run go on from today, and the years in
-- between were never fetched (ELFV, NMTP, CHMF, ...: 2023 or 2022, then 03.12.2026 on).
create or replace function public.price_history_holes(tickers text[], min_gap int default 45)
returns table (ticker text, hole_from date)
language sql stable as $$
  select s.ticker, min(s.prev)
  from (
    select p.ticker, p.day, lag(p.day) over (partition by p.ticker order by p.day) as prev
    from public.price_history p
    where p.ticker = any(tickers)
  ) s
  where s.day - s.prev > min_gap
  group by s.ticker
$$;
