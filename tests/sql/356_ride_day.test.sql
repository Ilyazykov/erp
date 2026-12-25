-- migration ...356: an expense with a ride stands on the ride's day
create table expenses (user_id uuid, day date, paid_day date, paid_at timestamptz, external_source text, external_id text);
create table ride_legs (user_id uuid, tx_source text, tx_external_id text, seq smallint, departs_at timestamptz);
-- the end of refresh_expenses, where the migration goes in
create function refresh_expenses(p_user uuid) returns integer language plpgsql as $$
declare n integer;
begin
  select count(*) into n from expenses where user_id = p_user;
  return n;
end $$;
\set u '''00000000-0000-0000-0000-000000000001'''
insert into ride_legs values (:u, 's', 'late', 1, '2026-12-17 22:55+00'), (:u, 's', 'late', 2, '2026-12-18 00:10+00'),
  (:u, 's', 'same', 1, '2026-12-17 17:16+00'), (:u, 's', 'untimed', 1, null), (:u, 's', 'spread', 1, '2026-12-01 10:00+00');
\i supabase/migrations/20250101000356_ride_day.sql
\i supabase/migrations/20250101000356_ride_day.sql
select pg_temp.check((select count(*) = 1 from regexp_matches(pg_get_functiondef('refresh_expenses(uuid)'::regprocedure), 'migration ...356', 'g')), 'run again: nothing patched twice');
select pg_temp.check((select count(*) = 1 from capital_refresh_queue), 'the expenses are asked for again');
insert into expenses values (:u, '2026-12-23', '2026-12-23', '2026-12-23 00:00+00', 's', 'late'), (:u, '2026-12-17', '2026-12-17', '2026-12-17 17:16+00', 's', 'same'),
  (:u, '2026-12-23', '2026-12-23', '2026-12-23 00:00+00', 's', 'untimed'), (:u, '2027-01-02', '2026-12-02', '2026-12-02 00:00+00', 's', 'spread');
select refresh_expenses(:u);
select pg_temp.check((select day = '2026-12-17' and paid_day = '2026-12-17' and paid_at = '2026-12-17 00:00+00' from expenses where external_id = 'late'), 'the first leg''s day');
select pg_temp.check((select paid_at = '2026-12-17 17:16+00' from expenses where external_id = 'same'), 'paid that very day: its time stays');
select pg_temp.check((select day = '2026-12-23' from expenses where external_id = 'untimed'), 'a ride without a time: the bank''s day');
select pg_temp.check((select day = '2027-01-02' from expenses where external_id = 'spread'), 'a part of a spread cost: its month');
