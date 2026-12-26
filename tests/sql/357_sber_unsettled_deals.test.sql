-- migration ...357: a Sber deal's money leaves with it, before the report of its settlement day is in
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create table trades (id uuid primary key default gen_random_uuid(), user_id uuid, ticker text, side text, quantity numeric, price numeric,
  trade_date date, settle_date date, currency text, fee_tax numeric, nkd numeric, external_source text, external_id text);
create table bank_transactions (id uuid primary key default gen_random_uuid(), user_id uuid, tx_date timestamptz, description text,
  amount numeric, currency text, synthetic_kind text, note text, external_source text);
\set u '''00000000-0000-0000-0000-000000000001'''
insert into trades (user_id, ticker, side, quantity, price, trade_date, currency, fee_tax, nkd, external_source, external_id) values
  (:u, 'SU26238RMFS4', 'buy', 3, 50.779, '2026-11-30', 'RUB', 1.04, 5, 'sber_broker_html', 'S:deal:1'),
  (:u, 'SBMM', 'buy', 17, 20.143, '2026-12-24', 'RUB', 0.06, null, 'sber_broker_html', 'A:deal:2'),
  (:u, 'SBCN', 'buy', 10, 1.086, '2026-12-24', 'CNY', 0, null, 'sber_broker_html', 'A:deal:3'),
  (:u, 'SU26238RMFS4', 'sell', 2, 50, '2026-12-24', 'RUB', 1, 5, 'sber_broker_html', 'S:deal:4'),
  (:u, 'SBER', 'buy', 1, 300, '2026-12-01', 'RUB', 0, null, 'sber_broker_html', 'A:deal:5'),
  (:u, 'SBER', 'dividend', 9, 9, '2026-12-24', 'RUB', null, null, 'sber_broker_html', 'A:income:x');
insert into bank_transactions (user_id, tx_date, description, amount, currency, synthetic_kind, note, external_source) values
  (:u, '2026-12-01', 'Сделка от 30.11.2026', -1528.37, 'RUB', null, null, 'sber_broker_html:S'),
  (:u, '2026-12-01', 'Сделка от 01.12.2026', -100, 'RUB', null, null, 'sber_broker_html:A'),
  (:u, '2026-12-02', 'Сделка от 01.12.2026', -200, 'RUB', null, null, 'sber_broker_html:A'),
  (:u, '2026-12-24 23:59:59+00', 'end', 0, 'RUB', 'balance_snapshot', 'period 2026-12-24..2026-12-24', 'sber_broker_html:S'),
  (:u, '2026-12-24 23:59:59+00', 'end', 0, 'RUB', 'balance_snapshot', 'period 2026-12-24..2026-12-24', 'sber_broker_html:A');
\i supabase/migrations/20250101000357_sber_unsettled_deals.sql

select pg_temp.check((select settle_date = '2026-12-01' from trades where external_id = 'S:deal:1'), 'a settled deal: on the day its money moved');
select pg_temp.check((select settle_date is null from trades where external_id = 'A:deal:5'), 'money on two days: left on the deal''s day');
select pg_temp.check((select count(*) = 3 and min(settles) = '2026-12-25' and max(settles) = '2026-12-25' from sber_unsettled_deals(:u)), 'three deals not settled yet');
select pg_temp.check((select amount = -342.49 from sber_unsettled_deals(:u) where deal_id = 'A:deal:2'), 'a buy takes its money and fee');
select pg_temp.check((select amount = -10.86 and currency = 'CNY' from sber_unsettled_deals(:u) where deal_id = 'A:deal:3'), 'in its currency');
select pg_temp.check((select amount = 1004 from sber_unsettled_deals(:u) where deal_id = 'S:deal:4'), 'a bond''s sale brings its price, the interest less the fee');

-- the holidays: the report's own settlement day over the guess
update trades set settle_plan = '2026-12-28' where external_id = 'S:deal:4';
-- a later report of one agreement: its deals only, even with the settlement day's own report skipped
insert into bank_transactions (user_id, tx_date, description, amount, currency, synthetic_kind, note, external_source) values
  (:u, '2026-12-25', 'Сделка от 24.12.2026', -342.43, 'RUB', null, null, 'sber_broker_html:A'),
  (:u, '2026-12-25 23:59:59+00', 'end', 0, 'RUB', 'balance_snapshot', 'period 2026-12-25..2026-12-25', 'sber_broker_html:A'),
  (:u, '2026-12-25 23:59:59+00', 'end', 0, 'RUB', 'balance_snapshot', 'period 2026-12-25..2026-12-25', 'sber_broker_html:S');
update trades set settle_plan = '2026-12-25' where external_id = 'A:deal:3';
select pg_temp.check((select array_agg(deal_id) = array['S:deal:4'] from sber_unsettled_deals(:u)), 'the settled ones go, one due later stays');
select pg_temp.check((select count(*) = 2 from trades where settle_date = '2026-12-25'), 'and have their settlement day');
select pg_temp.check((select settle_date is null from trades where external_id = 'S:deal:4'), 'the other has none');
insert into bank_transactions (user_id, tx_date, description, amount, currency, synthetic_kind, note, external_source) values
  (:u, '2026-12-31 23:59:59+00', 'end', 0, 'RUB', 'balance_snapshot', 'period 2026-12-01..2026-12-31', 'sber_broker_html:S');
select pg_temp.check((select count(*) = 0 from sber_unsettled_deals(:u)), 'the month''s report: none left');
