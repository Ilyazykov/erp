-- migration ...286: a Revolut payment written twice under two names of its merchant (the account exports of
-- 06.10 and 20.11.2026) left as one row -- the first, under the newest name, with what was set by hand on either,
-- and what pointed at the later one pointing at it; real payments at the same second and other sources untouched
create table bank_transactions (id uuid primary key default gen_random_uuid(), user_id uuid, account text, external_source text, external_id text,
  tx_date timestamptz, currency text, amount numeric, balance_after numeric, description text, created_at timestamptz,
  expense_category text, expense_manual boolean not null default false, income_category text, income_manual boolean not null default false,
  expense_note text, place_id bigint, delivery_place_id bigint, authorized_at timestamptz, authorized_approx boolean not null default false, refund_of text);
create table manual_categories (user_id uuid, external_source text, external_id text, expense_note text, primary key (user_id, external_source, external_id));
create table expense_chains (user_id uuid, external_source text, external_id text, chain text, primary key (user_id, external_source, external_id));
create table holding_exclusions (user_id uuid, external_source text, external_id text, primary key (user_id, external_source, external_id));
create table person_transactions (user_id uuid, person_id bigint, external_source text, external_id text, primary key (user_id, external_source, external_id, person_id));
create table exchange_market_losses (user_id uuid, out_source text, out_id text, primary key (user_id, out_source, out_id));
create table card_crypto_purchases (id bigint generated always as identity primary key, user_id uuid, bank_source text, bank_id text, unique (user_id, bank_source, bank_id));
create table reimbursements (id bigint generated always as identity primary key, user_id uuid, out_source text, out_id text, in_source text, in_id text, unique (user_id, out_source, out_id));
create table receipts (id bigint generated always as identity primary key, user_id uuid, tx_source text, tx_external_id text);
create table internal_transfers (id bigint generated always as identity primary key, user_id uuid, out_source text, out_id text, in_source text, in_id text, unique (user_id, in_source, in_id));

\set u '''00000000-0000-0000-0000-000000000001'''
insert into bank_transactions (user_id, account, external_source, external_id, tx_date, currency, amount, balance_after, description, created_at,
  expense_category, expense_manual, expense_note) values
 (:u,'Revolut','revolut_csv','a1','2026-10-03 03:27:03Z','EUR',-11.25,416.52,'Food Park City','2026-10-06','Travel restaurants',true,null),
 (:u,'Revolut','revolut_csv','a2','2026-10-03 03:27:03Z','EUR',-11.25,416.52,'Food Village','2026-11-20','Restaurants & cafés',false,null),
 (:u,'Revolut','revolut_csv','b1','2026-10-04 10:59:19Z','EUR',-21.5,519.77,'Ripon Mohammad','2026-10-06','Travel restaurants',false,'Кафе (Афины)'),
 (:u,'Revolut','revolut_csv','b2','2026-10-04 10:59:19Z','EUR',-21.5,519.77,'Symposio Sto Psyrri','2026-11-20','Other',true,null),
 (:u,'Revolut','revolut_csv','c1','2026-10-05 10:00:00Z','EUR',-5,100,'Bolt','2026-10-06',null,false,null),
 (:u,'Revolut','revolut_csv','c2','2026-10-05 10:00:00Z','EUR',-5,95,'Bolt','2026-10-06',null,false,null),
 (:u,'Revolut','openbanking_revolut','d1','2026-10-03 03:27:03Z','EUR',-11.25,416.52,'Food X','2026-10-06',null,false,null),
 (:u,'Revolut','openbanking_revolut','d2','2026-10-03 03:27:03Z','EUR',-11.25,416.52,'Food Y','2026-11-20',null,false,null),
 (:u,'Revolut','revolut_csv','r1','2026-10-10 10:00:00Z','EUR',11.25,500,'Refund','2026-11-20',null,false,null);
update bank_transactions set refund_of = 'revolut_csv|a2' where external_id = 'r1';
insert into manual_categories values (:u,'revolut_csv','a1','own'),(:u,'revolut_csv','a2','later'),(:u,'revolut_csv','b2','only later');
insert into receipts (user_id, tx_source, tx_external_id) values (:u,'revolut_csv','b2');
insert into person_transactions values (:u,7,'revolut_csv','b2');
insert into reimbursements (user_id, out_source, out_id) values (:u,'revolut_csv','a2');
insert into internal_transfers (user_id, out_source, out_id, in_source, in_id) values (:u,'x','y','revolut_csv','b2');

\i supabase/migrations/20250101000286_revolut_renamed_merchant_duplicates.sql

select pg_temp.check((select count(*) from bank_transactions where external_id in ('a2','b2')) = 0, 'the later rows gone');
select pg_temp.check((select description from bank_transactions where external_id = 'a1') = 'Food Village', 'the first row under the newest name');
select pg_temp.check((select expense_category || '/' || expense_manual from bank_transactions where external_id = 'a1') = 'Travel restaurants/true',
  'the first row''s hand-set category stays');
select pg_temp.check((select expense_category || '/' || expense_manual || '/' || expense_note from bank_transactions where external_id = 'b1')
  = 'Other/true/Кафе (Афины)', 'a later row''s hand-set category where the first had none, the first''s note kept');
select pg_temp.check((select count(*) from bank_transactions where external_id in ('c1','c2')) = 2, 'two payments at one second, different balances: both stay');
select pg_temp.check((select count(*) from bank_transactions where external_source = 'openbanking_revolut') = 2, 'another source untouched');
select pg_temp.check((select refund_of from bank_transactions where external_id = 'r1') = 'revolut_csv|a1', 'a refund points at the first row');
select pg_temp.check((select string_agg(external_id || ':' || expense_note, ',' order by external_id) from manual_categories) = 'a1:own,b1:only later',
  'hand-set fields: the first''s own kept, a later one''s moved over');
select pg_temp.check((select tx_external_id from receipts) = 'b1', 'a receipt points at the first row');
select pg_temp.check((select external_id from person_transactions) = 'b1', 'a person points at the first row');
select pg_temp.check((select out_id from reimbursements) = 'a1', 'a reimbursement points at the first row');
select pg_temp.check((select in_id from internal_transfers) = 'b1', 'a pair points at the first row');
select pg_temp.check((select count(*) from capital_refresh_queue) = 1, 'the refresh requested');

\i supabase/migrations/20250101000286_revolut_renamed_merchant_duplicates.sql
select pg_temp.check((select count(*) from bank_transactions) = 7, 'run again: nothing more');
