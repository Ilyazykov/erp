-- migration ...347: a new row takes its merchant's one place, a city transport ride doesn't
create table bank_transactions (id int, user_id uuid, description text, place_id bigint);
\i supabase/migrations/20250101000183_place_from_merchant.sql
\i supabase/migrations/20250101000347_no_place_for_transit.sql
\set u '''00000000-0000-0000-0000-000000000001'''
insert into bank_transactions values (1, :u, 'POS - TBCTPMTR, 1.00 GEL, MCC: 4111, 0', 5), (2, :u, 'POS - berezka, 9.00 GEL, MCC: 5812, 0', 6);
insert into bank_transactions values (3, :u, 'POS - TBCTPMTR, 1.00 GEL, MCC: 4111, 0', null), (4, :u, 'POS - berezka, 7.00 GEL, MCC: 5812, 0', null);
select pg_temp.check((select place_id from bank_transactions where id = 3) is null, 'the next ride: no place');
select pg_temp.check((select place_id from bank_transactions where id = 4) = 6, 'the next meal: the place as before');
