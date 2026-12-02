-- A fund's daily return after its statement came out as an estimate (migration ...274) even on the days Revolut's
-- combined report gives it exactly (02.12.2026: the report of 01.10-02.12 has every day's return and service fee
-- of the EUR, GBP and USD funds). sync-openbanking now writes the report's own (trades 'openbanking_revolut_fund',
-- 'report:...', not estimated) and estimates only the days it hasn't; the income keeps those days apart, under the
-- source 'revolut_report_fund' -- the page greys and marks 'estimate' only 'openbanking_revolut_fund'.

do $mig$
declare
  def text := pg_get_functiondef('public.refresh_income'::regproc);
  a text := $a$select p_user, t.trade_date, '', 'openbanking_revolut_fund', 'return:'$a$;
begin
  if position('revolut_report_fund' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 then
    raise exception 'refresh_income: the fund estimate''s row not found exactly once';
  end if;
  execute replace(def, a, $b$select p_user, t.trade_date, '',
         -- the report's own days (migration ...291): not an estimate
         case when bool_and(t.external_id like 'report:%') then 'revolut_report_fund' else 'openbanking_revolut_fund' end, 'return:'$b$);
end
$mig$;
