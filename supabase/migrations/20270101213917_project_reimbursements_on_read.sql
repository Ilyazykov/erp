-- Reimbursements are links. Project both report legs on read, including
-- when the incoming payment arrives after the expense.
create view public.income_report with (security_invoker = true) as
select * from public.income where external_source is distinct from 'reimbursement'
union all
select -rm.id, rm.user_id, b.tx_date::date, b.account, 'reimbursement', rm.id::text,
       coalesce(c.chain, 'Paid back: ' || coalesce(
         (select string_agg(split_part(coalesce(ri.name_en, ri.name_printed), ' · ', 1), ', ' order by ri.line_no)
          from public.receipts_active ra join public.receipt_items ri on ri.receipt_id = ra.id
          where ra.user_id = rm.user_id and ra.tx_source = rm.out_source and ra.tx_external_id = rm.out_id),
         o.description, rm.out_id) || coalesce(' (' || to_char(o.tx_date, 'DD.MM.YYYY') || ')', '')),
       -rm.amount, upper(rm.currency), -rm.amount * public.usd_per_unit_on(rm.currency, b.tx_date::date), b.income_category
from public.reimbursements rm
join public.bank_transactions b on b.user_id = rm.user_id and b.external_source = rm.in_source and b.external_id = rm.in_id
left join public.bank_transactions o on o.user_id = rm.user_id and o.external_source = rm.out_source and o.external_id = rm.out_id
left join public.expense_chains c on c.user_id = rm.user_id and c.external_source = rm.out_source and c.external_id = rm.out_id
where b.amount > 0 and b.income_category is not null;

create view public.transfer_pair_report with (security_invoker = true) as
select * from public.transfer_pair_rows where kind is distinct from 'reimbursement'
union all
select rm.user_id, -rm.id, 'reimbursement', coalesce(bo.expense_category, 'Own accounts'),
       rm.out_source, rm.out_id, coalesce(bo.authorized_on, bo.tx_date::date), bo.account, bo.description, bo.amount, upper(bo.currency),
       bo.amount * public.usd_per_unit_on(bo.currency, coalesce(bo.authorized_on, bo.tx_date::date)),
       rm.in_source, rm.in_id, coalesce(bi.authorized_on, bi.tx_date::date), bi.account,
       bi.description || ' (' || rm.amount || ' ' || upper(rm.currency) || ' of ' || bi.amount || ' ' || upper(bi.currency) || ')',
       rm.amount, upper(rm.currency), rm.amount * public.usd_per_unit_on(rm.currency, coalesce(bi.authorized_on, bi.tx_date::date))
from public.reimbursements rm
join public.bank_transactions bo on bo.user_id = rm.user_id and bo.external_source = rm.out_source and bo.external_id = rm.out_id
join public.bank_transactions bi on bi.user_id = rm.user_id and bi.external_source = rm.in_source and bi.external_id = rm.in_id;

grant select on public.income_report, public.transfer_pair_report to authenticated, service_role;

create or replace view public.income_timed with (security_invoker = true) as
select i.*, to_char(b.tx_date at time zone 'UTC', 'HH24:MI') as clock
from public.income_report i
left join public.bank_transactions b
  on b.user_id = i.user_id and b.external_source = i.external_source and b.external_id = i.external_id;

create or replace view public.transfer_pair_timed with (security_invoker = true) as
select p.*,
  (select to_char(b.tx_date at time zone 'UTC', 'HH24:MI') from public.bank_transactions b
    where b.user_id = p.user_id and b.external_source = p.out_source and b.external_id = p.out_id) as out_clock,
  (select to_char(b.tx_date at time zone 'UTC', 'HH24:MI') from public.bank_transactions b
    where b.user_id = p.user_id and b.external_source = p.in_source and b.external_id = p.in_id) as in_clock
from public.transfer_pair_report p;

-- Keep all bank classification, expected payment matching and unrelated
-- report branches intact. Fail closed if upstream function bodies change.
do $migration$
declare
  d text;
  a int;
  z int;
  f regprocedure;
begin
  d := pg_get_functiondef('public.refresh_income(uuid)'::regprocedure);
  a := strpos(d, '-- the part of a payment that paid a spending back:');
  z := strpos(d, 'select p_user, t.trade_date, coalesce(t.account');
  if a = 0 or z <= a or strpos(substr(d,a,z-a), 'from reimbursements rm') = 0 then
    raise exception 'Unexpected income branch';
  end if;
  execute left(d,a-1) || 'union all ' || substr(d,z);

  d := pg_get_functiondef('public.refresh_not_counted(uuid)'::regprocedure);
  a := strpos(d, '-- a spending paid back as a part of a payment in');
  z := strpos(d, 'delete from unpaired_in_rows');
  if a = 0 or z <= a or strpos(substr(d,a,z-a), 'from reimbursements rm') = 0 then
    raise exception 'Unexpected pair branch';
  end if;
  execute left(d,a-1) || substr(d,z);

  foreach f in array array['public.month_totals_income_rows(uuid,jsonb)'::regprocedure,
      'public.month_totals_income_sources(uuid)'::regprocedure,
      'public.month_totals_fingerprint(uuid)'::regprocedure] loop
    d := pg_get_functiondef(f);
    if strpos(d,'from income ') = 0 then raise exception 'Unexpected income source in %', f; end if;
    execute replace(d,'from income ','from public.income_report ');
  end loop;
end $migration$;

-- Retire only reproducible cached rows. A mismatch rolls back the migration.
do $verify$
begin
  if exists (
    with removed as (select user_id, external_id, day, account, amount, currency, usd, category
                     from public.income where external_source = 'reimbursement'),
    projected as (select user_id, external_id, day, account, amount, currency, usd, category
                  from public.income_report where external_source = 'reimbursement' and id < 0)
    select * from removed except all select * from projected
  ) then raise exception 'Income adjustments differ'; end if;
  delete from public.income where external_source = 'reimbursement';
  if exists (
    select user_id, pair_id, out_id, in_id, out_amount, in_amount, out_usd, in_usd from public.transfer_pair_rows where kind = 'reimbursement'
    except all
    select user_id, pair_id, out_id, in_id, out_amount, in_amount, out_usd, in_usd from public.transfer_pair_report where kind = 'reimbursement'
  ) then raise exception 'Transfer adjustments differ'; end if;
  delete from public.transfer_pair_rows where kind = 'reimbursement';
end $verify$;
