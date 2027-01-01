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
create table receipts (user_id uuid, source text, receipt_key text, tx_source text, tx_external_id text, updated_at timestamptz);
create table person_transactions (user_id uuid, external_source text, external_id text);
create table expense_chains (user_id uuid, external_source text, external_id text);
create table holding_exclusions (user_id uuid, external_source text, external_id text);
create table ride_legs (user_id uuid, tx_source text, tx_external_id text, seq smallint, unique (user_id, tx_source, tx_external_id, seq));
create table travel_leg_payments (user_id uuid, leg_id bigint, tx_source text, tx_external_id text, unique (leg_id, tx_source, tx_external_id));
create table hotel_stay_payments (user_id uuid, stay_id bigint, tx_source text, tx_external_id text, unique (stay_id, tx_source, tx_external_id));
create table trip_expense_moves (user_id uuid, external_source text, external_id text, trip_id bigint, primary key (user_id, external_source, external_id));
-- the two functions as ...306 left them
\i tests/sql/355_before.sql
\i supabase/migrations/20250101000355_ride_legs_follow_rows.sql
