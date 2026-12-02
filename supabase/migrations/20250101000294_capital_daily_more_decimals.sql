-- capital_daily's dollars were rounded to the cent, and back in the account's own currency that's off by up to half a
-- unit of a cheap one: Ziraat's 100 028.37 TRY deposit showed 100 029 on 26.11.2026 and 100 028 on 27.11 (1 973.88 USD
-- at 0.0197332 = 100 028.54). Six decimals now: a lira stays the same lira.

do $mig$
declare
  def text := pg_get_functiondef('public.refresh_capital_daily(uuid,date,date)'::regprocedure);
  a text := 'round(sum(v)::numeric, 2)';
begin
  if position('migration ...294' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 then
    raise exception 'refresh_capital_daily: the rounding not found exactly once';
  end if;
  execute replace(def, a, 'round(sum(v)::numeric, 6) /* not to the cent: migration ...294 */');
end
$mig$;

-- the history rebuilt with it
select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.capital_refresh_queue) q;
