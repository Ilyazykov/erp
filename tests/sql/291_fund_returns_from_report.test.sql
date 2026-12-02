-- migration ...291: a fund's day Revolut's combined report gave (trades 'report:...') counts in the income under
-- 'revolut_report_fund' -- not greyed as an estimate; the estimated days stay 'openbanking_revolut_fund'
create table trades (user_id uuid, external_source text, external_id text, ticker text, side text, quantity numeric, trade_date date, currency text);
create table income (user_id uuid, day date, account text, external_source text, external_id text, description text, amount numeric, currency text, usd numeric, category text);
create function usd_per_unit_on(c text, d date) returns numeric language sql as 'select 1.0';
-- refresh_income's fund estimate part, as the database has it (migration ...274)
create function refresh_income(p_user uuid) returns integer language plpgsql as $function$
declare n integer;
begin
  delete from income where user_id = p_user;
  insert into income (user_id, day, account, external_source, external_id, description, amount, currency, usd, category)
  select p_user, t.trade_date, '', 'openbanking_revolut_fund', 'return:' || t.ticker || ':' || t.trade_date,
         'Money market fund return less fee: ' || t.ticker, sum(t.quantity), upper(t.currency),
         sum(t.quantity) * usd_per_unit_on(t.currency, t.trade_date), 'Interest'
  from trades t
  where t.user_id = p_user and t.external_source = 'openbanking_revolut_fund' and t.side = 'dividend'
  group by t.trade_date, t.ticker, t.currency
  having sum(t.quantity) > 0;
  select count(*) into n from income where user_id = p_user;
  return n;
end $function$;
\set u '''00000000-0000-0000-0000-000000000001'''
insert into trades values
 (:u, 'openbanking_revolut_fund', 'report:IE000AZVL3K0:2026-11-27:return', 'IE000AZVL3K0', 'dividend', 0.42, '2026-11-27', 'EUR'),
 (:u, 'openbanking_revolut_fund', 'report:IE000AZVL3K0:2026-11-27:fee', 'IE000AZVL3K0', 'dividend', -0.05, '2026-11-27', 'EUR'),
 (:u, 'openbanking_revolut_fund', 'est:IE000AZVL3K0:2026-12-03:return', 'IE000AZVL3K0', 'dividend', 0.40, '2026-12-03', 'EUR'),
 (:u, 'openbanking_revolut_fund', 'est:IE000AZVL3K0:2026-12-03:fee', 'IE000AZVL3K0', 'dividend', -0.05, '2026-12-03', 'EUR');

\i supabase/migrations/20250101000291_fund_returns_from_report.sql
select refresh_income(:u);
select pg_temp.check((select external_source || ' ' || amount from income where day = '2026-11-27') = 'revolut_report_fund 0.37',
  'the report''s day: its own source, the return less the fee');
select pg_temp.check((select external_source || ' ' || amount from income where day = '2026-12-03') = 'openbanking_revolut_fund 0.35',
  'an estimated day as before');
\i supabase/migrations/20250101000291_fund_returns_from_report.sql
select pg_temp.check((select count(*) from regexp_matches(pg_get_functiondef('refresh_income'::regproc), 'revolut_report_fund', 'g')) = 1,
  'run again: nothing patched twice');
