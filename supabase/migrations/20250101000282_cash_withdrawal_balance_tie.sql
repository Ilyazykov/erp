-- The stand-ins of a cash withdrawal (...281): the fee wasn't out of the capital (01.12.2026: Revolut
-- -400 USD, not -407.20). The sum and its fee share one time, and refresh_capital_daily takes any
-- one of the rows of a day's last moment as the day's balance -- it took the sum's. Now the rows of
-- one time all have the balance after the last of them (the window's peers: no order within a
-- time), so any of them is right -- two withdrawals of one minute too.
do $mig$
declare
  d text := pg_get_functiondef('public.refresh_cash_withdrawal_estimates(uuid)'::regprocedure);
  a text := 'sum(amount) over (partition by account, upper(currency) order by tx_date, external_id) as bal';
  b text := 'sum(amount) over (partition by account, upper(currency) order by tx_date) as bal';
begin
  if position(b in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'refresh_cash_withdrawal_estimates: the running balance not found'; end if;
  execute replace(d, a, b);
end $mig$;

select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.capital_refresh_queue) q;
