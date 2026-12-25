-- migration ...354: cash paid into an account stands there at once, and the bank's row takes its place
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create table bank_transactions (id uuid primary key default gen_random_uuid(), user_id uuid, account text, tx_date timestamptz,
  description text, amount numeric, currency text, balance_after numeric, synthetic boolean not null default false,
  amount_approximate boolean not null default false, note text, external_source text, external_id text, authorized_on date,
  authorized_at timestamptz, authorized_approx boolean not null default false, unique (user_id, external_source, external_id));
create table internal_transfers (id bigserial primary key, user_id uuid, out_source text, out_id text, in_source text, in_id text,
  amount numeric, currency text, out_at timestamptz, in_at timestamptz, matched_by text, kind text not null default 'transfer',
  unique (user_id, in_source, in_id));
create unique index on internal_transfers (user_id, out_source, out_id) where kind <> 'returned' and matched_by <> 'manual';
create function run_capital_refresh_step() returns integer language plpgsql as $$
declare q record;
begin
  for q in select * from capital_refresh_queue loop
      perform refresh_cash_withdrawal_estimates(q.user_id);  -- migration ...281
  end loop;
  return 0;
end $$;
\i supabase/migrations/20250101000354_cash_deposit_estimates.sql
\set u '''00000000-0000-0000-0000-000000000001'''
select pg_temp.check(position('refresh_cash_deposit_estimates' in pg_get_functiondef('run_capital_refresh_step()'::regprocedure)) > 0, 'the refresh runs it');

insert into bank_transactions (user_id, account, tx_date, description, amount, currency, external_source, external_id, authorized_at, authorized_approx) values
  (:u, 'cash', '2026-12-24 00:00+00', 'Cash deposited to Revolut', -20, 'GBP', 'cash_csv:on_hand', 'c1', '2026-12-24 22:00+00', true),
  (:u, 'Revolut', '2026-12-24 00:00:00.08+00', 'PENDING: Tfl', -6.2, 'GBP', 'openbanking_revolut', 'tfl', null, false),
  (:u, 'Revolut', '2026-12-24 00:00:00.08+00', 'From Flexible Cash Funds', 20, 'GBP', 'openbanking_revolut', 'fund', null, false);
select refresh_cash_deposit_estimates(:u); select refresh_cash_deposit_estimates(:u);
select pg_temp.check((select count(*) = 1 and sum(amount) = 20 and max(balance_after) = 20 and max(tx_date) = '2026-12-24 22:00+00' from bank_transactions where external_source = 'estimate_cash:deposits'), 'no row of it at the bank yet: one stand-in, at the guessed time; the fund''s 20 is not it');
select pg_temp.check((select count(*) = 1 and max(in_source) = 'estimate_cash:deposits' from internal_transfers), 'paired with the cash');

insert into bank_transactions (user_id, account, tx_date, description, amount, currency, external_source, external_id) values
  (:u, 'Revolut', '2026-12-25 00:00:00.05+00', 'Cash deposit', 20, 'GBP', 'openbanking_revolut', 'api');
select refresh_cash_deposit_estimates(:u);
select pg_temp.check((select count(*) = 0 from bank_transactions where external_source = 'estimate_cash:deposits'), 'the API has it: the stand-in goes');
select pg_temp.check((select count(*) = 1 and max(in_id) = 'api' from internal_transfers), 'the pair moves to the API''s row');
select pg_temp.check((select authorized_approx and authorized_at = '2026-12-24 22:00+00' from bank_transactions where external_id = 'c1'), 'a day with no time: the guess stays');

delete from bank_transactions where external_id = 'api';
insert into bank_transactions (user_id, account, tx_date, description, amount, currency, external_source, external_id) values
  (:u, 'Revolut', '2026-12-24 21:47:13+00', 'Cash deposit', 20, 'GBP', 'revolut_csv', 'csv');
select refresh_cash_deposit_estimates(:u);
select pg_temp.check((select count(*) = 1 and max(in_id) = 'csv' from internal_transfers), 'the statement: the pair moves to its row');
select pg_temp.check((select not authorized_approx and authorized_at = '2026-12-24 21:47:13+00' and authorized_on is null from bank_transactions where external_id = 'c1'), 'the exact time from the statement');
select pg_temp.check((select sum(amount) = 20 from bank_transactions where account = 'Revolut' and external_id not in ('tfl', 'fund')), 'nothing twice');
