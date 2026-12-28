-- The capital of each day ready to read (the user, 28.12.2026: "ты каждый раз чтоли расчёт делаешь?! пусть в бд будет
-- предрасчитанная"): the tabs' views added up all of capital_daily (170 000 rows) on every load -- by account, by
-- type, the cash, the total. capital_days keeps one row a day with all four, worked out when capital_daily is
-- written (its triggers, so any writer), and the views read it: the same columns, the site as it was.
-- A changed asset type (market_prices) reaches the past with the next whole recount (once in 20 hours).
create table if not exists public.capital_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  capital_usd numeric,
  real_estate_usd numeric not null,
  accounts jsonb,
  accounts_real_estate numeric not null,
  cash_rows jsonb,
  ru_cash numeric not null,
  ru_liquid numeric not null,
  ru_deposit numeric not null,
  ru_gold numeric not null,
  ru_bond numeric not null,
  ru_stock numeric not null,
  ru_crypto numeric not null,
  ru_credit numeric not null,
  fx_cash numeric not null,
  fx_liquid numeric not null,
  fx_deposit numeric not null,
  fx_gold numeric not null,
  fx_bond numeric not null,
  fx_stock numeric not null,
  fx_crypto numeric not null,
  fx_credit numeric not null,
  types_real_estate numeric not null,
  primary key (user_id, day)
);
alter table public.capital_days enable row level security;
drop policy if exists "own capital days" on public.capital_days;
create policy "own capital days" on public.capital_days for select using (auth.uid() = user_id);

create or replace function public.refresh_capital_days(p_user uuid, p_from date, p_to date) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from capital_days where user_id = p_user and day between p_from and p_to;
  insert into capital_days (user_id, day, capital_usd, real_estate_usd, accounts, accounts_real_estate, cash_rows,
    ru_cash, ru_liquid, ru_deposit, ru_gold, ru_bond, ru_stock, ru_crypto, ru_credit,
    fx_cash, fx_liquid, fx_deposit, fx_gold, fx_bond, fx_stock, fx_crypto, fx_credit, types_real_estate)
  with c as materialized (
    select d.day, d.account, d.ticker, d.instrument_type, d.currency, d.value_usd
    from capital_daily d where d.user_id = p_user and d.day between p_from and p_to
  ), total as (
    select day, sum(value_usd) filter (where account <> 'real estate') as capital_usd,
      coalesce(sum(value_usd) filter (where account = 'real estate'), 0) as real_estate_usd
    from c group by day
  ), acc as (
    select day, jsonb_object_agg(account, v) filter (where account <> 'real estate') as accounts,
      coalesce(sum(v) filter (where account = 'real estate'), 0) as accounts_real_estate
    from (select day, account, round(sum(value_usd), 2) as v from c group by day, account) a group by day
  ), money as (
    select day, jsonb_agg(jsonb_build_array(account, instrument_type, currency, ticker, round(value_usd, 2)) order by account, ticker) as cash_rows
    from c where instrument_type in ('cash', 'liquid') and value_usd > 0.005 group by day
  ), typed0 as (  -- the types as in migration ...047
    select c.day, c.ticker, c.value_usd,
      (c.account in ('Sber', 'T-Bank', 'Alfa', 'Ozon Bank', 'Yandex Bank', 'Finuslugi') or (c.account = '(unspecified)' and mp.infra_region = 'ru')) as ru,
      case when c.account = 'real estate' then 'real_estate'
           when c.instrument_type = 'credit' then 'credit'
           when mp.ticker is null and ps.source = 'moex_bonds' then 'bond'
           when c.ticker = 'FXGD' then 'gold'
           when c.ticker = 'FXTB' then 'liquid'
           when coalesce(mp.instrument_type, c.instrument_type) in ('cash', 'liquid', 'deposit', 'gold', 'bond', 'stock', 'crypto') then coalesce(mp.instrument_type, c.instrument_type)
           else 'stock' end as t
    from c left join market_prices mp on mp.ticker = c.ticker left join price_sources ps on ps.ticker = c.ticker
  ), typed as (
    select day, value_usd, ru, t from typed0 where ticker not in ('TUSD', 'TEUR', 'RU000A1011S9', 'RU000A1011T7')
    union all
    select day, value_usd * 0.25, ru, w.t from typed0 cross join (values ('stock'), ('bond'), ('gold'), ('liquid')) w(t)
    where ticker in ('TUSD', 'TEUR', 'RU000A1011S9', 'RU000A1011T7')
  ), types as (
    select day,
      round(coalesce(sum(value_usd) filter (where ru and t = 'cash'), 0), 2) as ru_cash,
      round(coalesce(sum(value_usd) filter (where ru and t = 'liquid'), 0), 2) as ru_liquid,
      round(coalesce(sum(value_usd) filter (where ru and t = 'deposit'), 0), 2) as ru_deposit,
      round(coalesce(sum(value_usd) filter (where ru and t = 'gold'), 0), 2) as ru_gold,
      round(coalesce(sum(value_usd) filter (where ru and t = 'bond'), 0), 2) as ru_bond,
      round(coalesce(sum(value_usd) filter (where ru and t = 'stock'), 0), 2) as ru_stock,
      round(coalesce(sum(value_usd) filter (where ru and t = 'crypto'), 0), 2) as ru_crypto,
      round(coalesce(sum(value_usd) filter (where ru and t = 'credit'), 0), 2) as ru_credit,
      round(coalesce(sum(value_usd) filter (where not ru and t = 'cash'), 0), 2) as fx_cash,
      round(coalesce(sum(value_usd) filter (where not ru and t = 'liquid'), 0), 2) as fx_liquid,
      round(coalesce(sum(value_usd) filter (where not ru and t = 'deposit'), 0), 2) as fx_deposit,
      round(coalesce(sum(value_usd) filter (where not ru and t = 'gold'), 0), 2) as fx_gold,
      round(coalesce(sum(value_usd) filter (where not ru and t = 'bond'), 0), 2) as fx_bond,
      round(coalesce(sum(value_usd) filter (where not ru and t = 'stock'), 0), 2) as fx_stock,
      round(coalesce(sum(value_usd) filter (where not ru and t = 'crypto'), 0), 2) as fx_crypto,
      round(coalesce(sum(value_usd) filter (where not ru and t = 'credit'), 0), 2) as fx_credit,
      round(coalesce(sum(value_usd) filter (where t = 'real_estate'), 0), 2) as types_real_estate
    from typed group by day
  )
  select p_user, total.day, capital_usd, real_estate_usd, accounts, accounts_real_estate, cash_rows,
    ru_cash, ru_liquid, ru_deposit, ru_gold, ru_bond, ru_stock, ru_crypto, ru_credit,
    fx_cash, fx_liquid, fx_deposit, fx_gold, fx_bond, fx_stock, fx_crypto, fx_credit, types_real_estate
  from total join acc using (day) join types using (day) left join money using (day);
end $$;
revoke all on function public.refresh_capital_days(uuid, date, date) from public, anon, authenticated;

create or replace function public.capital_days_follow() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select user_id, min(day) as a, max(day) as b from changed group by user_id loop
    perform refresh_capital_days(r.user_id, r.a, r.b);
  end loop;
  return null;
end $$;
revoke all on function public.capital_days_follow() from public, anon, authenticated;
-- (a statement's rows, once: a trigger with them takes one event)
drop trigger if exists capital_days_insert on public.capital_daily;
create trigger capital_days_insert after insert on public.capital_daily referencing new table as changed for each statement execute function public.capital_days_follow();
drop trigger if exists capital_days_delete on public.capital_daily;
create trigger capital_days_delete after delete on public.capital_daily referencing old table as changed for each statement execute function public.capital_days_follow();
drop trigger if exists capital_days_update on public.capital_daily;
create trigger capital_days_update after update on public.capital_daily referencing new table as changed for each statement execute function public.capital_days_follow();

-- the history there is
do $$ declare r record; begin
  for r in select user_id, min(day) as a, max(day) as b from public.capital_daily group by user_id loop
    perform public.refresh_capital_days(r.user_id, r.a, r.b);
  end loop;
end $$;

create or replace view public.capital_daily_total with (security_invoker = true) as
select user_id, day, capital_usd, real_estate_usd from public.capital_days;
create or replace view public.capital_daily_by_account with (security_invoker = true) as
select user_id, day, accounts, accounts_real_estate as real_estate from public.capital_days;
create or replace view public.capital_daily_cash with (security_invoker = true) as
select user_id, day, cash_rows as rows from public.capital_days where cash_rows is not null;
create or replace view public.capital_daily_by_type with (security_invoker = true) as
select user_id, day, ru_cash, ru_liquid, ru_deposit, ru_gold, ru_bond, ru_stock, ru_crypto, ru_credit,
  fx_cash, fx_liquid, fx_deposit, fx_gold, fx_bond, fx_stock, fx_crypto, fx_credit, types_real_estate as real_estate
from public.capital_days;
