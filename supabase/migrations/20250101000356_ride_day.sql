-- An expense with a ride (ride_legs, ...348) stands on the day of the ride (25.12.2026): TfL charges a day's
-- journeys the night after, or days later. The bank's row keeps its own day: the money left then, and each sync
-- writes the row anew. The time is not shown for a moved row: it's the charge's.
do $mig$
declare
  d text := pg_get_functiondef('public.refresh_expenses(uuid)'::regprocedure);
  a text := $t$  select count(*) into n from expenses where user_id = p_user;
$t$;
begin
  if position('migration ...356' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'refresh_expenses: the count at its end not found once'; end if;
  execute replace(d, a, $t$  -- a ride's own day, not its charge's (migration ...356); a cost spread over months stays
  update expenses e set day = l.day, paid_day = l.day, paid_at = l.day::timestamp at time zone 'UTC'
  from (select tx_source, tx_external_id, (min(departs_at) at time zone 'UTC')::date as day
        from ride_legs where user_id = p_user and departs_at is not null group by 1, 2) l
  where e.user_id = p_user and e.external_source = l.tx_source and e.external_id = l.tx_external_id
    and e.day = e.paid_day and e.day <> l.day;

$t$ || a);
end $mig$;

select public.request_capital_refresh(u.user_id) from (select distinct user_id from public.ride_legs) u;
