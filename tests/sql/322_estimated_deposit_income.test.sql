-- migration ...322: a deposit's estimated interest (trades 'estimate_deposit', the days after its statement) is an
-- income row under 'estimate_deposit', next to the statement's own interest
create table trades (id uuid default gen_random_uuid(), user_id uuid, account text, external_source text, external_id text,
  ticker text, side text, quantity numeric, price numeric, trade_date date, currency text, note text, estimated boolean);
create table bank_transactions (id uuid default gen_random_uuid(), user_id uuid, account text, tx_date date, description text,
  amount numeric, currency text, external_source text, external_id text, income_category text, income_manual boolean default false,
  synthetic boolean default false, refund_of uuid);
create table internal_transfers (user_id uuid, matched_by text, in_source text, in_id text);
create table income_rules (id int, user_id uuid, priority int, category text, description_re text, source_re text, account text,
  currency text, date_from date, date_to date, amount_min numeric, amount_max numeric, exclude_re text);
create table reimbursements (id uuid, user_id uuid, in_source text, in_id text, out_source text, out_id text, amount numeric, currency text);
create table receipts_active (id uuid, user_id uuid, tx_source text, tx_external_id text);
create table receipt_items (receipt_id uuid, line_no int, name_en text, name_printed text);
create table income (user_id uuid, day date, account text, external_source text, external_id text, description text, amount numeric,
  currency text, usd numeric, category text);
create function usd_per_unit_on(c text, d date) returns numeric language sql as 'select 0.0125';
create function link_reimbursements(p_user uuid) returns void language sql as 'select';

-- refresh_income as the database has it (migrations ...141 to ...292)
CREATE OR REPLACE FUNCTION public.refresh_income(p_user uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  n integer;
  r record;
begin
  -- 1. the kind of each row in, but those set by hand -- rule by rule, as in
  -- refresh_expenses
  drop table if exists income_rows;
  create temp table income_rows on commit drop as
  select b.id, b.external_source, b.account, b.description, b.amount, upper(b.currency) as ccy,
         b.tx_date::date as day, null::text as cat
  from bank_transactions b
  where b.user_id = p_user and b.amount > 0 and not b.income_manual and not b.synthetic and b.refund_of is null
    and not exists (select 1 from internal_transfers x where x.user_id = p_user and x.matched_by <> 'rejected'
                    and x.in_source = b.external_source and x.in_id = b.external_id);

  for r in select * from income_rules where user_id = p_user order by priority, id loop
    update income_rows e set cat = r.category
    where e.cat is null
      and (r.description_re is null or e.description ~* r.description_re)
      and (r.source_re is null or e.external_source ~* r.source_re)
      and (r.account is null or e.account = r.account)
      and (r.currency is null or e.ccy = upper(r.currency))
      and (r.date_from is null or e.day >= r.date_from)
      and (r.date_to is null or e.day <= r.date_to)
      and (r.amount_min is null or e.amount >= r.amount_min)
      and (r.amount_max is null or e.amount <= r.amount_max)
      and (r.exclude_re is null or e.description !~* r.exclude_re);
  end loop;

  -- a small payment from the rent's sender, the same day and account as a rent payment
  -- from them: the check that the account works (08.11.2026)
  update income_rows e set cat = 'Flat rent'
  where e.cat is null and e.amount < 1000
    and e.description ~* 'svetlana viktorovna|светлана викторовна|9101254519|910 125-45-19'
    and exists (select 1 from income_rows f
      join bank_transactions bf on bf.id = f.id
      join bank_transactions be on be.id = e.id
      where f.cat = 'Flat rent' and f.account = e.account and f.description ~* 'svetlana viktorovna|светлана викторовна|9101254519|910 125-45-19'
        and bf.tx_date::date = be.tx_date::date);

  update bank_transactions b set income_category = null
  where b.user_id = p_user and not b.income_manual and b.income_category is not null
    and not exists (select 1 from income_rows e where e.id = b.id and e.cat is not null);
  update bank_transactions b set income_category = e.cat
  from income_rows e
  where b.id = e.id and e.cat is not null and b.income_category is distinct from e.cat;

  -- the spendings to be paid back: the salary each waits for
  perform link_reimbursements(p_user);  -- migration ...284

  -- 2. the rows of the tab
  delete from income where user_id = p_user;
  insert into income (user_id, day, account, external_source, external_id, description, amount, currency, usd, category)
  select p_user, b.tx_date::date, b.account, b.external_source, b.external_id, b.description, b.amount,
         upper(b.currency), b.amount * usd_per_unit_on(b.currency, b.tx_date::date), b.income_category
  from bank_transactions b
  where b.user_id = p_user and b.amount > 0 and b.income_category is not null
  -- the part of a payment that paid a spending back: a row minus it, under the payment (migration ...280)
  union all
  select p_user, b.tx_date::date, b.account, 'reimbursement', rm.id::text,
         -- by what was bought, when there's a receipt (migration ...283)
         'Paid back: ' || coalesce(
           (select string_agg(split_part(coalesce(ri.name_en, ri.name_printed), ' · ', 1), ', ' order by ri.line_no)
            from receipts_active ra join receipt_items ri on ri.receipt_id = ra.id
            where ra.user_id = rm.user_id and ra.tx_source = rm.out_source and ra.tx_external_id = rm.out_id),
           o.description, rm.out_id) || coalesce(' (' || to_char(o.tx_date, 'DD.MM.YYYY') || ')', ''),
         -rm.amount, upper(rm.currency), -rm.amount * usd_per_unit_on(rm.currency, b.tx_date::date), b.income_category
  from reimbursements rm
  join bank_transactions b on b.user_id = rm.user_id and b.external_source = rm.in_source and b.external_id = rm.in_id
  left join bank_transactions o on o.user_id = rm.user_id and o.external_source = rm.out_source and o.external_id = rm.out_id
  where rm.user_id = p_user and b.amount > 0 and b.income_category is not null
  union all
  select p_user, t.trade_date, coalesce(t.account, ''), coalesce(t.external_source, 'trades'), coalesce(t.external_id, t.id::text),
         coalesce(t.note, t.ticker), t.quantity * t.price, upper(t.currency),
         t.quantity * t.price * usd_per_unit_on(t.currency, t.trade_date), 'Interest'
  from trades t
  where t.user_id = p_user and t.ticker ~* '^(SAVINGS|DEPOSIT):' and t.side = 'buy' and not coalesce(t.estimated, false)
    and coalesce(t.note, '') ~* 'interest|процент|პროცენტ|капитализац|пролонгац'
    and not exists (select 1 from internal_transfers x where x.user_id = p_user and x.matched_by <> 'rejected'
                    and x.in_source = t.external_source and x.in_id = t.external_id)
    and not exists (select 1 from bank_transactions o where o.user_id = p_user and o.amount > 0
                    and abs(o.amount - t.quantity * t.price) < 0.01 and upper(o.currency) = upper(t.currency)
                    and o.tx_date::date between t.trade_date - 3 and t.trade_date + 3
                    and o.description ~* 'interest|процент|капитализац')
  union all
  select p_user, t.trade_date, coalesce(min(t.account), 'Revolut'), 'revolut_fund_csv', 'return:' || t.ticker || ':' || t.trade_date,
         'Money market fund return less fee: ' || t.ticker, sum(t.quantity), upper(t.currency),
         sum(t.quantity) * usd_per_unit_on(t.currency, t.trade_date), 'Interest'
  from trades t
  where t.user_id = p_user and t.external_source = 'revolut_fund_csv' and t.side = 'dividend' and not coalesce(t.estimated, false)
  group by t.trade_date, t.ticker, t.currency
  having sum(t.quantity) > 0
  -- the days after the statement: the estimate (migration ...274)
  union all
  select p_user, t.trade_date, coalesce(min(t.account), 'Revolut'),
         -- the report's own days (migration ...291): not an estimate
         case when bool_and(t.external_id like 'report:%') then 'revolut_report_fund' else 'openbanking_revolut_fund' end, 'return:' || t.ticker || ':' || t.trade_date,
         'Money market fund return less fee: ' || t.ticker, sum(t.quantity), upper(t.currency),
         sum(t.quantity) * usd_per_unit_on(t.currency, t.trade_date), 'Interest'
  from trades t
  where t.user_id = p_user and t.external_source = 'openbanking_revolut_fund' and t.side = 'dividend'
    and not exists (select 1 from trades c where c.user_id = p_user and c.external_source = 'revolut_fund_csv'
                    and c.side = 'dividend' and c.ticker = t.ticker and c.trade_date = t.trade_date)
  group by t.trade_date, t.ticker, t.currency
  having sum(t.quantity) > 0;

  select count(*) into n from income where user_id = p_user;
  return n;
end $function$;

\set u '''00000000-0000-0000-0000-000000000001'''
insert into trades (user_id, account, external_source, external_id, ticker, side, quantity, price, trade_date, currency, note, estimated) values
 (:u, 'Ozon Bank', 'ozon_bank_deposit_csv:1', 'a', 'SAVINGS:Ozon Bank RUB', 'buy', 51901.13, 1, '2026-12-06', 'RUB', 'Перевод собственных средств. Без НДС.', false),
 (:u, 'Ozon Bank', 'ozon_bank_deposit_csv:1', 'b', 'SAVINGS:Ozon Bank RUB', 'buy', 17.07, 1, '2026-12-09', 'RUB', 'Выплата процентов по счету 1 за дату 09.12.2026.', false),
 (:u, 'Ozon Bank', 'estimate_deposit', 'est:1', 'SAVINGS:Ozon Bank RUB', 'buy', 28.82, 1, '2026-12-10', 'RUB',
  'ESTIMATED: Deposit interest (12.00% a year, accrued daily since 2026-12-09), until the bank statement', true);

select refresh_income(:u);
select pg_temp.check((select count(*) from income) = 1, 'before: only the statement''s interest');

\i supabase/migrations/20250101000322_estimated_deposit_income.sql
select refresh_income(:u);
select pg_temp.check((select string_agg(external_source || ' ' || amount || ' ' || category, ', ' order by day) from income)
  = 'ozon_bank_deposit_csv:1 17.07 Interest, estimate_deposit 28.82 Interest', 'the statement''s day and the estimated one');
select pg_temp.check((select description from income where external_source = 'estimate_deposit')
  = 'Deposit interest (12.00% a year, accrued daily since 2026-12-09)', 'the description without the ESTIMATED wording');
select pg_temp.check((select account from income where external_source = 'estimate_deposit') = 'Ozon Bank', 'under its account');
\i supabase/migrations/20250101000322_estimated_deposit_income.sql
select pg_temp.check((select count(*) from regexp_matches(pg_get_functiondef('refresh_income'::regproc), 'migration \.\.\.322', 'g')) = 1,
  'run again: nothing patched twice');
