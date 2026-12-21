-- migration ...349: hotel_stays and their payments
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
insert into auth.users values (auth.uid());
create table trips (id bigint primary key);
insert into trips values (1);
\i supabase/migrations/20250101000349_hotel_stays.sql

insert into hotel_stays (source, source_id, name, country, check_in, check_out, price, currency, trip_id) values ('booking', '1', 'Hotel', 'FR', '2026-10-06', '2026-10-11', 708, 'EUR', 1);
insert into hotel_stay_payments (stay_id, tx_source, tx_external_id) select id, 'revolut_csv', 'x' from hotel_stays;
create function pg_temp.refused(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
select pg_temp.check(pg_temp.refused($$insert into hotel_stays (source, source_id, name, check_in, check_out) values ('booking', '1', 'Again', '2026-10-06', '2026-10-07')$$), 'a booking is kept once');
select pg_temp.check(pg_temp.refused($$insert into hotel_stays (source, source_id, name, check_in, check_out) values ('booking', '2', 'No night', '2026-10-06', '2026-10-06')$$), 'a stay has a night at least');
select pg_temp.check(pg_temp.refused($$insert into hotel_stays (source, source_id, name, check_in, check_out, price) values ('booking', '3', 'No money', '2026-10-06', '2026-10-07', 5)$$), 'a price has its currency');
delete from trips;
select pg_temp.check((select trip_id is null from hotel_stays), 'a trip gone: the stay is kept');
delete from hotel_stays;
select pg_temp.check((select count(*) = 0 from hotel_stay_payments), 'a stay gone: its payments'' links too');
