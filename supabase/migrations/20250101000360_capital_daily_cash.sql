-- The cash and the liquid assets of each day by account, for the emergency fund and the daily spending on
-- the Capital tab's chart by asset type (28.12.2026): one row a day with [account, type, currency, ticker,
-- usd] lists -- a few thousand rows to load rather than 45 000.
create or replace view public.capital_daily_cash
with (security_invoker = true) as
select user_id, day,
       jsonb_agg(jsonb_build_array(account, instrument_type, currency, ticker, round(value_usd, 2)) order by account, ticker) as rows
from public.capital_daily
where instrument_type in ('cash', 'liquid') and value_usd > 0.005
group by user_id, day;
