-- migration ...362: a day's totals follow capital_daily, and the views give what they gave when they added it up.
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key);
create or replace function auth.uid() returns uuid language sql as 'select null::uuid';
create table market_prices (ticker text primary key, instrument_type text, infra_region text);
create table price_sources (ticker text primary key, source text);
create table capital_daily (user_id uuid, day date, account text, ticker text, instrument_type text, currency text, value_usd numeric, primary key (user_id, day, account, ticker));
\set u '''00000000-0000-0000-0000-000000000001'''
insert into auth.users values (:u);
insert into market_prices values ('SBER', 'stock', 'ru'), ('BTC', 'crypto', null);
insert into price_sources values ('RU1', 'moex_bonds');
-- there before the migration: carried over by it
insert into capital_daily values (:u, '2026-01-01', 'Sber', 'SBER', 'stock', 'RUB', 100.004);
\i supabase/migrations/20250101000362_capital_days.sql
-- twice: the second time changes nothing
\i supabase/migrations/20250101000362_capital_days.sql
select pg_temp.check((select capital_usd = 100.004 from capital_daily_total where day = '2026-01-01'), 'the history before the migration is there');
insert into capital_daily values
  (:u, '2026-01-02', 'Sber', 'SBER', 'stock', 'RUB', 200), (:u, '2026-01-02', 'Sber', 'RU1', 'stock', 'RUB', 50),
  (:u, '2026-01-02', 'Sber', 'CASH:RUB:credit_card', 'credit', 'RUB', -30), (:u, '2026-01-02', 'Wise', 'CASH:EUR:', 'cash', 'EUR', 10.006),
  (:u, '2026-01-02', 'IBKR', 'TUSD', 'stock', 'USD', 40), (:u, '2026-01-02', 'real estate', 'REAL_ESTATE:x', 'real_estate', 'RUB', 1000);
select pg_temp.check((select capital_usd = 270.006 and real_estate_usd = 1000 from capital_daily_total where day = '2026-01-02'), 'the total without real estate');
select pg_temp.check((select accounts = '{"Sber": 220, "Wise": 10.01, "IBKR": 40}' and real_estate = 1000 from capital_daily_by_account where day = '2026-01-02'), 'by account, the card debt inside');
select pg_temp.check((select ru_stock = 200 and ru_bond = 50 and ru_credit = -30 and fx_cash = 10.01 and fx_stock = 10 and fx_bond = 10 and fx_gold = 10 and fx_liquid = 10
  and real_estate = 1000 from capital_daily_by_type where day = '2026-01-02'), 'by type, the four-in-one fund in quarters');
select pg_temp.check((select rows = '[["Wise", "cash", "EUR", "CASH:EUR:", 10.01]]' from capital_daily_cash where day = '2026-01-02'), 'the cash');
select pg_temp.check((select count(*) from capital_daily_cash) = 1, 'a day with no cash is not in the cash view');
update capital_daily set value_usd = 300 where day = '2026-01-02' and ticker = 'SBER';
select pg_temp.check((select ru_stock = 300 from capital_daily_by_type where day = '2026-01-02'), 'an updated row is counted anew');
-- a recount's delete and insert of its days: the other days stay
delete from capital_daily where day = '2026-01-02';
select pg_temp.check((select count(*) = 1 and min(day) = '2026-01-01' from capital_daily_total), 'a day deleted is gone, the other stays');
insert into capital_daily values (:u, '2026-01-02', 'Wise', 'BTC', 'crypto', null, 5);
select pg_temp.check((select fx_crypto = 5 from capital_daily_by_type where day = '2026-01-02'), 'and back with the new rows');
