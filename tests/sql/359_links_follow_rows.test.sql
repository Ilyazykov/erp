-- migration ...359: tickets, hotels, trips by hand, rides, people follow a bank row whose key changes
\i tests/sql/359_setup.sql
\set u '''00000000-0000-0000-0000-000000000001'''
-- merged before the migration: the ticket left at the receipt's key
insert into receipts (user_id, source, receipt_key, tx_source, tx_external_id) values (:u, 'receipt_csv', 'old', 'sber_csv:1', 'sber-old');
insert into travel_leg_payments values (:u, 1, 'receipt_csv', 'old');
\i supabase/migrations/20250101000359_links_follow_rows.sql
\i supabase/migrations/20250101000359_links_follow_rows.sql
select pg_temp.check((select count(*) = 1 from regexp_matches(pg_get_functiondef('reattach_moved_rows(uuid)'::regprocedure), 'move_tx_links', 'g')), 'run again: nothing patched twice');
select pg_temp.check((select tx_source = 'sber_csv:1' and tx_external_id = 'sber-old' from travel_leg_payments where leg_id = 1), 'a ticket left behind goes over');

-- a receipt's row takes over the statement row's key
insert into bank_transactions (user_id, external_source, external_id, amount) values (:u, 'receipt_csv', 'train', -5866.3), (:u, 'x', 'back', 100);
update bank_transactions set refund_of = 'receipt_csv|train' where external_id = 'back';
insert into travel_leg_payments values (:u, 2, 'receipt_csv', 'train'), (:u, 3, 'receipt_csv', 'other');
insert into trip_expense_moves values (:u, 'receipt_csv', 'train', 9);
insert into travel_leg_payments values ('00000000-0000-0000-0000-000000000002', 4, 'receipt_csv', 'train');
update bank_transactions set external_source = 'sber_csv:1', external_id = 'sber' where external_id = 'train';
select pg_temp.check((select tx_source = 'sber_csv:1' and tx_external_id = 'sber' from travel_leg_payments where leg_id = 2), 'its ticket goes with it');
select pg_temp.check((select external_id = 'sber' from trip_expense_moves), 'its trip by hand goes with it');
select pg_temp.check((select refund_of = 'sber_csv:1|sber' from bank_transactions where external_id = 'back'), 'its refund goes with it');
select pg_temp.check((select count(*) = 2 from travel_leg_payments where tx_source = 'receipt_csv'), 'another ticket and another user stay');

-- a pending payment booked; the booked key put in a trip already: that one stays, no error
insert into travel_leg_payments values (:u, 5, 'openbanking_revolut', 'pending:p');
insert into trip_expense_moves values (:u, 'openbanking_revolut', 'pending:p', 7), (:u, 'openbanking_revolut', 'p', 8);
insert into bank_transactions (user_id, external_source, external_id) values (:u, 'openbanking_revolut', 'p');
select pg_temp.check((select tx_external_id = 'p' from travel_leg_payments where leg_id = 5), 'a pending payment booked: its ticket goes with it');
select pg_temp.check((select trip_id = 8 from trip_expense_moves where external_id = 'p'), 'the booked key keeps its own trip');

-- the bank API's row gone, the statement's in
insert into travel_leg_payments values (:u, 6, 'openbanking_revolut', 'api');
insert into hotel_stay_payments values (:u, 1, 'openbanking_revolut', 'api');
select pg_temp.check(tx_key_referenced(:u, 'openbanking_revolut', 'api') and not tx_key_referenced(:u, 'openbanking_revolut', 'none'), 'a row with a ticket is pointed at');
insert into manual_categories (user_id, external_source, external_id, account, tx_day, tx_at, amount, currency, description, authorized_approx) values
  (:u, 'openbanking_revolut', 'api', 'Revolut', '2026-12-20', '2026-12-20 00:00+00', -99, 'GBP', 'easyJet', false);
insert into bank_transactions (user_id, account, tx_date, description, amount, currency, external_source, external_id) values
  (:u, 'Revolut', '2026-12-20 03:25+00', 'EASYJET', -99, 'GBP', 'revolut_csv', 'csv');
select reattach_moved_rows(:u);
select pg_temp.check((select tx_external_id = 'csv' from travel_leg_payments where leg_id = 6) and (select tx_external_id = 'csv' from hotel_stay_payments), 'a ticket and a hotel go over to the statement''s row');
