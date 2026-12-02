-- A money market fund's daily return in the income had no account (the Expenses tab's income list: Account empty
-- by every "Money market fund return less fee"): refresh_income wrote '' there, for the fund statement's days
-- and for the ones after it alike. The account of the fund's trades now -- Revolut.

do $mig$
declare
  def text := pg_get_functiondef('public.refresh_income'::regproc);
  a text := $a$select p_user, t.trade_date, '',$a$;
begin
  if position('coalesce(min(t.account), ''Revolut'')' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 2 then
    raise exception 'refresh_income: the two fund rows not found';
  end if;
  execute replace(def, a, $b$select p_user, t.trade_date, coalesce(min(t.account), 'Revolut'),$b$);
end
$mig$;

select public.request_capital_refresh(u.user_id) from (select distinct user_id from public.income) u;
