-- check(ok, what): a notice "ok   what", or the test stops with "FAIL what"
set client_min_messages = notice;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL %', what; end if;
  raise notice 'ok   %', what;
end $$;
-- the database's own function every migration here ends with
create table if not exists capital_refresh_queue (user_id uuid primary key);
create or replace function request_capital_refresh(p_user uuid) returns void language sql as
  $x$ insert into capital_refresh_queue values (p_user) on conflict do nothing $x$;
