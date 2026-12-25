-- migration ...355: a ride's legs go over to the statement's row that replaced the bank API's
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create table bank_transactions (id uuid primary key default gen_random_uuid(), user_id uuid, account text, tx_date timestamptz,
  description text, amount numeric, currency text, synthetic boolean, external_source text, external_id text, authorized_on date,
  authorized_at timestamptz, authorized_approx boolean not null default false, expense_note text, expense_manual boolean, expense_category text,
  expense_spread_months integer, expense_spread_from date, income_manual boolean, income_category text, fx_rate numeric, place_id bigint,
  delivery_place_id bigint, refund_of text, refund_manual boolean, amount_approximate boolean);
create table manual_categories (user_id uuid, external_source text, external_id text, expense_category text, expense_manual boolean,
  expense_note text, expense_spread_months integer, expense_spread_from date, income_category text, income_manual boolean,
  saved_at timestamptz default now(), fx_rate numeric, place_id bigint, delivery_place_id bigint, authorized_at timestamptz,
  authorized_approx boolean, refund_of text, refund_manual boolean, amount_approximate boolean, account text, tx_day date,
  tx_at timestamptz, amount numeric, currency text, description text, primary key (user_id, external_source, external_id));
create table internal_transfers (user_id uuid, out_source text, out_id text, in_source text, in_id text, matched_by text);
create table receipts (user_id uuid, tx_source text, tx_external_id text, updated_at timestamptz);
create table person_transactions (user_id uuid, external_source text, external_id text);
create table expense_chains (user_id uuid, external_source text, external_id text);
create table holding_exclusions (user_id uuid, external_source text, external_id text);
create table ride_legs (user_id uuid, tx_source text, tx_external_id text, seq smallint, unique (user_id, tx_source, tx_external_id, seq));
-- the two functions as ...306 left them
\i tests/sql/355_before.sql
\i supabase/migrations/20250101000355_ride_legs_follow_rows.sql
\i supabase/migrations/20250101000355_ride_legs_follow_rows.sql
\set u '''00000000-0000-0000-0000-000000000001'''
select pg_temp.check((select count(*) = 2 from regexp_matches(pg_get_functiondef('reattach_moved_rows(uuid)'::regprocedure), 'ride_legs|migration ...355', 'g')), 'run again: nothing patched twice');
insert into ride_legs values (:u, 'openbanking_revolut', 'api', 1), (:u, 'openbanking_revolut', 'api', 2), (:u, 'openbanking_revolut', 'other', 1);
select pg_temp.check(tx_key_referenced(:u, 'openbanking_revolut', 'api') and not tx_key_referenced(:u, 'openbanking_revolut', 'none'), 'a row with a ride is pointed at');
-- the API's row gone, the statement's in: another name, the exact time
insert into manual_categories (user_id, external_source, external_id, account, tx_day, tx_at, amount, currency, description, authorized_approx) values
  (:u, 'openbanking_revolut', 'api', 'Revolut', '2026-12-20', '2026-12-20 00:00+00', -3.1, 'GBP', 'Tfl Travel Charge', false);
insert into bank_transactions (user_id, account, tx_date, description, amount, currency, external_source, external_id) values
  (:u, 'Revolut', '2026-12-20 03:25+00', 'Transport for London', -3.1, 'GBP', 'revolut_csv', 'csv');
select reattach_moved_rows(:u);
select pg_temp.check((select count(*) = 2 from ride_legs where tx_source = 'revolut_csv' and tx_external_id = 'csv'), 'both legs go over');
select pg_temp.check((select count(*) = 1 from ride_legs where tx_external_id = 'other'), 'another ride stays');
insert into ride_legs values (:u, 'openbanking_revolut', 'pending:p', 1);
insert into bank_transactions (user_id, account, tx_date, amount, currency, external_source, external_id) values
  (:u, 'Revolut', '2026-12-24 00:00+00', -6.2, 'GBP', 'openbanking_revolut', 'p');
select pg_temp.check((select count(*) = 1 from ride_legs where tx_external_id = 'p'), 'a pending payment booked: its ride goes with it');
