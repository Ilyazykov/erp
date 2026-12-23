-- migration ...350: a day's closing balance when its last rows share one minute. refresh_capital_daily here is
-- only the part the migration changes, writing the closings down; its variable n is the real one's.
create table bank_transactions (id int, user_id uuid, account text, currency text, external_source text, product text,
  booked_at timestamptz, tx_date timestamptz, amount numeric, balance_after numeric);
create table closings (account text, day date, balance numeric);
alter table capital_refresh_queue add column if not exists full_at timestamptz, add column if not exists requested_at timestamptz;
create or replace function request_capital_refresh(p_user uuid) returns void language sql as
  'update capital_refresh_queue set requested_at = now() where user_id = p_user';
create function refresh_capital_daily(p_user uuid, p_from date, p_to date) returns integer language plpgsql as $f$
declare n integer;
begin
  delete from closings;
  insert into closings
    select account, day, balance_after
    from (
      select account, upper(currency) as currency, external_source, product,
             coalesce(booked_at, tx_date)::date as day, balance_after,
             row_number() over (partition by account, currency, external_source, coalesce(booked_at, tx_date)::date
                                order by coalesce(booked_at, tx_date) desc, tx_date desc) as rn
      from bank_transactions
      where user_id = p_user and balance_after is not null and coalesce(booked_at, tx_date)::date <= p_to
        and upper(currency) not in ('XAU', 'XAG', 'XPT', 'XPD')
    ) r where rn = 1;
  get diagnostics n = row_count;
  return n;
end $f$;
set timezone = 'UTC';
\set u '''00000000-0000-0000-0000-000000000001'''
insert into capital_refresh_queue (user_id, full_at) values (:u, now());
\i supabase/migrations/20250101000350_day_balance_same_minute.sql
-- twice: the second time changes nothing
\i supabase/migrations/20250101000350_day_balance_same_minute.sql
insert into bank_transactions
select i, :u, a, 'RUB', a, 'credit_card', null, t::timestamptz, amt, bal from (values
  -- T-Bank's credit card, 12.12.2026: repaid and taken again twice, two rows a minute; the right row has the lower id
  (1, 'card', '2026-12-09 22:49', -35735.3, -90000), (5, 'card', '2026-12-12 13:12', 50000, -40000),
  (2, 'card', '2026-12-12 13:12', -50000, -90000), (4, 'card', '2026-12-12 13:13', 40000, -50000),
  (3, 'card', '2026-12-12 13:13', -40000, -90000), (6, 'card', '2026-12-15 16:13', 4054.8, -85945.2),
  -- in and out in one minute, back to 0
  (10, 'debit', '2026-11-11 10:00', -5, 0), (12, 'debit', '2026-11-12 00:54', 50000, 50000), (11, 'debit', '2026-11-12 00:54', -50000, 0),
  -- balances that don't add up: the latest id
  (20, 'gap', '2026-01-01 10:00', 1, 100), (22, 'gap', '2026-01-02 10:00', 5, 888), (21, 'gap', '2026-01-02 10:00', 5, 777)
) v(i, a, t, amt, bal);
select refresh_capital_daily(:u, '2026-01-01', '2026-12-31');
select pg_temp.check((select balance from closings where account = 'card' and day = '2026-12-12') = -90000, 'the card: 90 000 of debt that day');
select pg_temp.check((select balance from closings where account = 'card' and day = '2026-12-15') = -85945.2, 'a row alone in its minute: as it was');
select pg_temp.check((select balance from closings where account = 'debit' and day = '2026-11-12') = 0, 'in and out in one minute: 0');
select pg_temp.check((select balance from closings where account = 'gap' and day = '2026-01-02') = 888, 'balances that do not add up: the latest id');
select pg_temp.check((select full_at is null and requested_at is not null from capital_refresh_queue), 'the whole history asked for');
