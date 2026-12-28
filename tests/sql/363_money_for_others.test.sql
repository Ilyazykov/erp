-- migration ...363: someone else's money is off the capital on its days, not off the investments' result. The two
-- functions here are only the parts the migration changes.
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create or replace function auth.uid() returns uuid language sql as 'select null::uuid';
create table bank_transactions (user_id uuid, account text, external_id text);
create table fx_history (currency text, day date, usd_per_unit numeric);
create table held_rows (day date, account text, ticker text, usd numeric);
create table capital_daily (user_id uuid, day date, account text, ticker text, instrument_type text, currency text, value_usd numeric);
create table investment_daily (day date, value_usd numeric);
create table marks (day date);
create or replace function request_capital_refresh(p_user uuid) returns void language sql as 'select';
create function capital_dirty_trigger() returns trigger language plpgsql as $f$
begin
  if TG_OP <> 'DELETE' then execute format('insert into marks select %s from (select to_jsonb(r) as j from new_rows r) x', TG_ARGV[0]); end if;
  return null;
end $f$;
create function refresh_capital_daily(p_user uuid, p_from date, p_to date) returns integer language plpgsql as $f$
begin
  delete from capital_daily;
  insert into capital_daily
  with days as (select generate_series(p_from, p_to, interval '1 day')::date as day),
  fx as (select f.currency, d.day, f.usd_per_unit as rate from fx_history f cross join days d),
  re_values as (select 'flat'::text as name, day, 'USD'::text as currency, 5 as value from days)
  select p_user, day, account, ticker, max(instrument_type), max(currency), sum(v)
  from (
    select day, account, ticker, 'liquid' as instrument_type, 'EUR' as currency, usd as v from held_rows
    union all
    select r.day, 'real estate', 'REAL_ESTATE:' || r.name, 'real_estate', r.currency, r.value * 1
    from re_values r
  ) x
  where v is not null
  group by day, account, ticker;
  return 0;
end $f$;
create function refresh_investment_daily(p_user uuid) returns void language plpgsql as $f$
begin
  delete from investment_daily;
  insert into investment_daily
    select c.day, sum(c.value_usd) as value
    from capital_daily c
    where c.user_id = p_user and c.instrument_type = 'liquid'
    group by c.day;
end $f$;
\set u '''00000000-0000-0000-0000-000000000001'''
insert into auth.users values (:u);
insert into capital_refresh_queue (user_id) values (:u);
insert into fx_history values ('EUR', '2025-11-01', 1.2);
insert into bank_transactions values (:u, 'Revolut', '2025-11-29 10:29:01:Istyle Computers Llc Du:-4699:AED');
insert into held_rows select d::date, 'Revolut', 'IE000AZVL3K0', 2000 from generate_series(date '2025-11-25', '2025-11-29', interval '1 day') d;
\i supabase/migrations/20250101000363_money_for_others.sql
-- twice: the second time changes nothing
\i supabase/migrations/20250101000363_money_for_others.sql
select pg_temp.check((select count(*) from money_for_others) = 1, 'one row for the iPhone money');
select pg_temp.check((select min(day) = '2025-11-26' from marks), 'the recount starts from its first day');
select refresh_capital_daily(:u, '2025-11-25', '2025-11-29');
select refresh_investment_daily(:u);
select pg_temp.check((select array_agg(value_usd order by day) from capital_daily where account = 'Revolut') = array[2000, 666.8, 666.8, 666.8, 2000], 'off the fund on its three days only');
select pg_temp.check((select count(*) from capital_daily where account = 'real estate' and value_usd = 5) = 5, 'the rest as it was');
select pg_temp.check((select array_agg(value_usd order by day) from investment_daily) = array[2000, 2000, 2000, 2000, 2000]::numeric[], 'the investments: no loss');
