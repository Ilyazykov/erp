-- A term deposit is worth what's in it until the bank pays the interest (03.12.2026, the user's rule): Ziraat's
-- TRY deposit of 22.11.2026 at 34% pays it all on 07.01.2027, yet showed 100 867 TRY on 01.12 -- migration ...075
-- added the interest day by day. Now no interest until it's paid (a statement's or report's interest row);
-- a payout that's daily (Revolut's) is its own rows anyway.

do $mig$
declare
  def text := pg_get_functiondef('public.refresh_capital_daily(uuid,date,date)'::regprocedure);
  a text := 'h.qty + coalesce(acc.accrued, 0) as qty';
begin
  if position('migration ...293' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 then
    raise exception 'refresh_capital_daily: the deposit accrual not found exactly once';
  end if;
  execute replace(def, a, 'h.qty /* no accrued interest: migration ...293 */ as qty');
end
$mig$;

-- the history rebuilt with it
select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.capital_refresh_queue) q;
