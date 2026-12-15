-- Russian deposits' and savings accounts' estimated interest in the income tab (15.12.2026): the tab
-- took a deposit's interest only from the bank statement (not estimated), so it stopped at the
-- statement's last day (Ozon Bank: 09.12.2026) while sync-estimates' daily interest of the days
-- after it (trades 'estimate_deposit', _shared/estimates.ts) counted in the capital only. Migration
-- ...274 did this for Revolut's funds and left the deposits out. Now each such row is an income row
-- too, under 'estimate_deposit' (the page marks it an estimate); a statement upload rebuilds the
-- estimates, so the statement's own row takes the day back.

do $mig$
declare
  d text := pg_get_functiondef('public.refresh_income(uuid)'::regprocedure);
  a text := $t$and o.description ~* 'interest|процент|капитализац')
  union all$t$;
  b text := $t$and o.description ~* 'interest|процент|капитализац')
  -- the days after the statement: the estimate (migration ...322)
  union all
  select p_user, t.trade_date, coalesce(t.account, ''), 'estimate_deposit', coalesce(t.external_id, t.id::text),
         regexp_replace(regexp_replace(coalesce(t.note, t.ticker), '^ESTIMATED: ', ''), ', until the bank statement$', ''),
         t.quantity * t.price, upper(t.currency),
         t.quantity * t.price * usd_per_unit_on(t.currency, t.trade_date), 'Interest'
  from trades t
  where t.user_id = p_user and t.external_source = 'estimate_deposit' and t.side = 'buy'
  union all$t$;
begin
  if position('migration ...322' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'refresh_income: the deposits'' interest not found'; end if;
  execute replace(d, a, b);
end $mig$;

select public.refresh_income(u.user_id)
from (select distinct user_id from public.trades where external_source = 'estimate_deposit') u;
