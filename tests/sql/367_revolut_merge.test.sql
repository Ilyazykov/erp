-- The same key-change triggers as in the travel payment tests.
\i tests/sql/359_setup.sql
\i supabase/migrations/20250101000359_links_follow_rows.sql
do $$ begin
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
alter table bank_transactions add column booked_at timestamptz, add column balance_after numeric,
  add column note text, add column category text, add unique(user_id,external_source,external_id);
\i supabase/migrations/20250101000367_revolut_merge.sql

do $$
declare
  u uuid := auth.uid();
  summary jsonb := '[
    {"external_id":"one","tx_date":"2026-12-09","amount":-5,"currency":"USD","description":"Shop","balance_after":10},
    {"external_id":"two","tx_date":"2026-12-09","amount":-5,"currency":"USD","description":"Shop","balance_after":5},
    {"external_id":"extra","tx_date":"2026-12-08","amount":2,"currency":"GBP","description":"Other","balance_after":2}
  ]';
  precise jsonb := '[{"external_id":"payment","tx_date":"2026-12-05 12:10:01+00","booked_at":"2026-12-09 15:00+00",
    "amount":-5,"currency":"USD","description":"Shop","balance_after":5}]';
  original uuid;
  first_pass jsonb;
  second_pass jsonb;
begin
  perform merge_revolut_cash(u,'openbanking_revolut_report',summary);
  update bank_transactions set expense_note='keep me', expense_manual=true, expense_category='Travel'
    where external_id='two' returning id into original;
  insert into travel_leg_payments values(u,101,'openbanking_revolut_report','two');
  insert into receipts(user_id,tx_source,tx_external_id) values(u,'openbanking_revolut_report','two');
  perform merge_revolut_cash(u,'revolut_csv',precise);
  perform merge_revolut_cash(u,'openbanking_revolut_report',summary);
  perform pg_temp.check((select external_id='payment' and expense_note='keep me' and expense_category='Travel'
    and tx_date='2026-12-05 12:10:01+00' from bank_transactions where id=original),'enriched the right occurrence and kept edits');
  perform pg_temp.check((select tx_source='revolut_csv' and tx_external_id='payment' from travel_leg_payments where leg_id=101),
    'ticket kept after four-day settlement delay');
  perform pg_temp.check(exists(select from receipts where tx_external_id='payment'),'receipt follows the row');
  select jsonb_agg(jsonb_build_array(external_id,tx_date,booked_at,amount,balance_after) order by external_id)
    into first_pass from bank_transactions where account='Revolut';
  perform pg_temp.check(jsonb_array_length(first_pass)=3,'partial upload keeps the other currency and repeated charge');
  delete from bank_transactions where account='Revolut';
  perform merge_revolut_cash(u,'revolut_csv',precise);
  perform merge_revolut_cash(u,'openbanking_revolut_report',summary);
  perform merge_revolut_cash(u,'revolut_csv',precise);
  select jsonb_agg(jsonb_build_array(external_id,tx_date,booked_at,amount,balance_after) order by external_id)
    into second_pass from bank_transactions where account='Revolut';
  perform pg_temp.check(first_pass=second_pass,'reverse order and repeated imports give the same payments');
end $$;

-- A partial account export must not erase unrelated Open Banking rows.
insert into bank_transactions(user_id,account,external_source,external_id,tx_date,currency,amount,description,expense_note)
values(auth.uid(),'Revolut','openbanking_revolut','unrelated','2026-11-01','EUR',-12,'Cafe','lunch'),
      (auth.uid(),'Revolut','openbanking_revolut','air','2026-11-02','EUR',-90,'Airline','keep');
insert into travel_leg_payments values(auth.uid(),201,'openbanking_revolut','air');
select merge_revolut_cash(auth.uid(),'revolut_csv',
  '[{"external_id":"ticket","tx_date":"2026-11-02 13:11:00+00","booked_at":"2026-11-07","description":"Airline","currency":"EUR","amount":-90,"balance_after":45}]');
select pg_temp.check(exists(select from bank_transactions where external_id='unrelated' and expense_note='lunch'),'unmatched API data survives');
select pg_temp.check(exists(select from travel_leg_payments t join bank_transactions b on b.external_id=t.tx_external_id
  and t.tx_source=b.external_source where leg_id=201 and b.expense_note='keep' and b.external_id='ticket'),'API ticket and note preserved');

-- A different running balance after a reorder within a day, and a card
-- payment settled under a different merchant label the next day.
insert into bank_transactions(user_id,account,external_source,external_id,tx_date,booked_at,currency,amount,description,balance_after,authorized_at)
values(auth.uid(),'Revolut','revolut_csv','existing','2026-09-22 13:00+00','2026-09-23 14:00+00','EUR',-17,'Shop',40,null),
      (auth.uid(),'Revolut','openbanking_revolut','card','2026-09-25','2026-09-25','GBP',-12,'Card label',-12,'2026-09-25 23:20+00');
select merge_revolut_cash(auth.uid(),'openbanking_revolut_report',
  '[{"external_id":"report1","tx_date":"2026-09-23","currency":"EUR","amount":-17,"description":"Shop","balance_after":52},
    {"external_id":"report2","tx_date":"2026-09-26","currency":"GBP","amount":-12,"description":"Merchant","balance_after":2}]');
select merge_revolut_cash(auth.uid(),'revolut_csv',
  '[{"external_id":"newcard","tx_date":"2026-09-26 02:20+00","booked_at":"2026-09-26 18:00+00","currency":"GBP","amount":-12,"description":"Merchant","balance_after":2}]');
select pg_temp.check((select count(*)=2 from bank_transactions where tx_date < '2026-10-01'),'two existing payments stay two');
select pg_temp.check(exists(select from bank_transactions where external_id='existing' and balance_after=40 and tx_date='2026-09-22 13:00+00'),'summary preserves precise statement fields');
select pg_temp.check(exists(select from bank_transactions where external_id='newcard' and authorized_at='2026-09-25 23:20+00'
  and tx_date='2026-09-26 02:20+00'),'manual time survives alongside statement time');
