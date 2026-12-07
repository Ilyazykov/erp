-- One background refresh for a run of edits, not one per edit (08.12.2026: receipts
-- added one by one and lines resolved one by one queued a refresh each, 20-38 steps an
-- hour instead of 3; the database's CPU ran out and the site's requests hit their
-- 8-second timeout).
--
-- A new request now waits until no other has come for 90 seconds; a long run of edits
-- still gets its refresh 10 minutes after its first request (first_request_at). A
-- refresh already under way (next_from) and the expenses pass a finished capital run
-- asks for (expenses_at null, migration ...279) go on at once as before.

alter table public.capital_refresh_queue add column if not exists first_request_at timestamptz;

create or replace function public.request_capital_refresh(p_user uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if p_user is null then return; end if;
  perform 1 from capital_refresh_queue where user_id = p_user for update skip locked;
  if found then
    update capital_refresh_queue set requested_at = now(), first_request_at = coalesce(first_request_at, now())
    where user_id = p_user;
  elsif exists (select 1 from capital_refresh_queue where user_id = p_user) then
    -- a refresh running: its row is locked till it ends
    insert into capital_refresh_pending (user_id, requested_at) values (p_user, now());
  else
    insert into capital_refresh_queue (user_id, requested_at, first_request_at) values (p_user, now(), now())
    on conflict (user_id) do update set requested_at = now(),
      first_request_at = coalesce(capital_refresh_queue.first_request_at, now());
  end if;
end $$;

do $mig$
declare
  d text := pg_get_functiondef('public.run_capital_refresh_step()'::regprocedure);
  a1 text := $x$  m as (select user_id, max(requested_at) as req, min(dirty_from) as dirty from p group by user_id)
  update capital_refresh_queue c
  set requested_at = greatest(c.requested_at, m.req), dirty_from = least(c.dirty_from, m.dirty)
$x$;
  b1 text := $x$  m as (select user_id, max(requested_at) as req, min(requested_at) as first, min(dirty_from) as dirty from p group by user_id)
  update capital_refresh_queue c
  set requested_at = greatest(c.requested_at, m.req), dirty_from = least(c.dirty_from, m.dirty),
      first_request_at = coalesce(c.first_request_at, m.first)  -- migration ...303
$x$;
  a2 text := $x$    where next_from is not null or finished_at is null or finished_at < requested_at
       or expenses_at is null or expenses_at < requested_at  -- migration ...279
$x$;
  b2 text := $x$    where next_from is not null or finished_at is null or expenses_at is null
       -- a new request waits for 90 quiet seconds, so a run of edits makes one refresh; never
       -- longer than 10 minutes after the first of them (migration ...303)
       or ((finished_at < requested_at or expenses_at < requested_at)
           and (requested_at < now() - interval '90 seconds' or first_request_at < now() - interval '10 minutes'))
$x$;
  a3 text := $x$    if q.expenses_at is null or q.expenses_at < q.requested_at then
$x$;
  b3 text := $x$    if q.expenses_at is null or (q.expenses_at < q.requested_at
        and (q.requested_at < now() - interval '90 seconds' or q.first_request_at < now() - interval '10 minutes')) then
$x$;
  a4 text := $x$          finished_at = case when requested_at > started then started else now() end,
$x$;
  b4 text := $x$          finished_at = case when requested_at > started then started else now() end,
          first_request_at = case when requested_at > started then first_request_at end,  -- migration ...303
$x$;
begin
  if position('migration ...303' in d) > 0 then return; end if;
  if position(a1 in d) = 0 then raise exception 'run_capital_refresh_step: the pending merge not found'; end if;
  if position(a2 in d) = 0 then raise exception 'run_capital_refresh_step: the queue filter not found'; end if;
  if position(a3 in d) = 0 then raise exception 'run_capital_refresh_step: the expenses pass not found'; end if;
  if position(a4 in d) = 0 then raise exception 'run_capital_refresh_step: the finish not found'; end if;
  execute replace(replace(replace(replace(d, a1, b1), a2, b2), a3, b3), a4, b4);
end $mig$;
