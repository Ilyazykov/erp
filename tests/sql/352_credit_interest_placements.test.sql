-- migration ...352: the credit card transfers' first place and path, and the share of card money taken from there.
-- credit_interest_share here is only the part the migration changes.
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create table bank_transactions (id int, user_id uuid, account text, product text, category text, description text, amount numeric, tx_date timestamptz);
create table trades (user_id uuid, account text, ticker text, side text, quantity numeric, trade_date date);
create function credit_interest_share() returns table (d date, a numeric) language sql stable as $$ select null::date, null::numeric where false $$;
create function credit_interest_transfers() returns table (n bigint, day date, amount numeric, destination text, placed boolean)
  language sql stable as $$ select null::bigint, null::date, null::numeric, null::text, null::boolean where false $$;
create or replace function credit_interest_share() returns table (d date, a numeric) language sql stable as
  $$ select day as dd, amount as amt from credit_interest_transfers() where placed $$;
set timezone = 'UTC';
\set u '''00000000-0000-0000-0000-000000000001'''
\i supabase/migrations/20250101000352_credit_interest_placements.sql
-- twice: the second time changes nothing
\i supabase/migrations/20250101000352_credit_interest_placements.sql
insert into bank_transactions
select i, :u, a, p, c, x, m, t::timestamptz from (values
  -- to Ozon Bank in 5 minutes, on to Sber a week later, back to T-Bank and the card paid off
  (1, 'T-Bank', 'credit_card', 'internal_transfer', 'out', -50000, '2026-11-01 10:00'), (2, 'Ozon Bank', null, null, 'in', 50000, '2026-11-01 10:05'),
  (3, 'Ozon Bank', null, null, 'out', -50200, '2026-11-08 10:00'), (4, 'Sber', null, null, 'in', 50200, '2026-11-08 10:01'),
  (5, 'Sber', null, null, 'out', -50200, '2026-11-20 10:00'), (6, 'T-Bank', 'debit_card', null, 'in', 50200, '2026-11-20 10:01'),
  (7, 'T-Bank', 'credit_card', 'internal_transfer', 'repaid', 50000, '2026-11-20 10:30'),
  -- T-Bank's own savings account
  (8, 'T-Bank', 'credit_card', 'internal_transfer', 'out', -1000, '2026-11-25 10:00'),
  (9, 'T-Bank', 'debit_card', null, 'Internal transfer to contract 1', -1000, '2026-11-25 10:10'),
  -- back on the card at once
  (10, 'T-Bank', 'credit_card', 'internal_transfer', 'out', -3000, '2026-11-26 10:00'), (11, 'T-Bank', 'credit_card', 'internal_transfer', 'in', 3000, '2026-11-26 10:01'),
  -- nowhere to be seen
  (12, 'T-Bank', 'credit_card', 'internal_transfer', 'out', -7000, '2026-11-28 10:00')
) v(i, a, p, c, x, m, t);
select pg_temp.check((select destination = 'Ozon Bank → Sber → T-Bank → погашение кредитки' and placed from credit_interest_transfers() where n = 1), 'the whole path');
select pg_temp.check((select destination = 'T-Bank, накопительный' and placed from credit_interest_transfers() where n = 2), 'T-Bank''s savings account');
select pg_temp.check((select destination = 'вернулось на кредитку' and not placed from credit_interest_transfers() where n = 3), 'back on the card: not placed');
select pg_temp.check((select destination = 'не прослежено' and not placed from credit_interest_transfers() where n = 4), 'not traced');
select pg_temp.check((select sum(a) from credit_interest_share()) = 51000, 'the share: the placed ones only');
select pg_temp.check(pg_get_functiondef('credit_interest_share()'::regprocedure) like '%credit_interest_placements()%', 'the share without the paths');
