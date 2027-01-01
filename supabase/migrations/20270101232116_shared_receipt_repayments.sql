-- A shared purchase can be paid in full and repaid later. The original
-- debit remains the receipt matching key. Only the personal share is spent.
alter table public.reimbursements add column shared_receipt boolean not null default false,
  add constraint shared_receipt_payment check (not shared_receipt or
    (in_id is not null and expected_month is null and out_amount is not null and amount <= -out_amount));

create or replace view public.receipt_lines with (security_invoker = true) as
with target as (
  select ra.id as receipt_id, ra.user_id,
         coalesce(case when b.currency = ra.currency then -b.amount
                       when b.fx_rate is not null then round(-b.amount * b.fx_rate, 2) end, ra.total) - coalesce(rm.amount, 0) as purchase_total
  from public.receipts_active ra
  left join public.bank_transactions b on b.user_id = ra.user_id and b.external_source = ra.tx_source and b.external_id = ra.tx_external_id
  left join public.reimbursements rm on rm.user_id = ra.user_id and rm.shared_receipt
    and rm.out_source = ra.tx_source and rm.out_id = ra.tx_external_id and rm.currency = ra.currency
)
select i.receipt_id, i.user_id, i.line_no, i.name_printed, i.name_en, public.product_root(i.product_id) as product_id,
       i.qty, i.unit, i.unit_price_list, i.unit_price_paid, i.line_total, i.note, false as is_other, i.category, i.my_qty
from public.receipt_items i
join target t on t.receipt_id = i.receipt_id
union all
select t.receipt_id, t.user_id, 10000, 'Other', 'Other', null::bigint, 1, 'other', null::numeric, null::numeric,
       t.purchase_total - coalesce(sum(i.line_total), 0), null::text, true, null::text, null::numeric
from target t
left join public.receipt_items i on i.receipt_id = t.receipt_id
group by t.receipt_id, t.user_id, t.purchase_total
having abs(t.purchase_total - coalesce(sum(i.line_total), 0)) >= 0.005;

create or replace view public.transfer_pair_report with (security_invoker = true) as
select * from public.transfer_pair_rows where kind is distinct from 'reimbursement'
union all
select rm.user_id, -rm.id, 'reimbursement', case when rm.shared_receipt then 'Bought for others' else coalesce(bo.expense_category, 'Own accounts') end,
       rm.out_source, rm.out_id, coalesce(bo.authorized_on, bo.tx_date::date), bo.account, bo.description, (case when rm.shared_receipt then -rm.amount else bo.amount end), upper(bo.currency),
       (case when rm.shared_receipt then -rm.amount else bo.amount end) * public.usd_per_unit_on(bo.currency, coalesce(bo.authorized_on, bo.tx_date::date)),
       rm.in_source, rm.in_id, coalesce(bi.authorized_on, bi.tx_date::date), bi.account,
       bi.description || ' (' || rm.amount || ' ' || upper(rm.currency) || ' of ' || bi.amount || ' ' || upper(bi.currency) || ')',
       rm.amount, upper(rm.currency), rm.amount * public.usd_per_unit_on(rm.currency, coalesce(bi.authorized_on, bi.tx_date::date))
from public.reimbursements rm
join public.bank_transactions bo on bo.user_id = rm.user_id and bo.external_source = rm.out_source and bo.external_id = rm.out_id
join public.bank_transactions bi on bi.user_id = rm.user_id and bi.external_source = rm.in_source and bi.external_id = rm.in_id;


-- Use the same denominator for category splits on rebuild and inline edits.
do $migration$
declare
  d text;
  fn regprocedure;
  marker text := 'drop table if exists receipt_splits;';
  split_sql text := $split$
  -- Split only one-off purchases in the currency of the repayment.
  with parts as (
    select e.id, rm.amount, rm.amount * e.usd / e.amount as usd
    from public.expenses e join public.reimbursements rm
      on rm.user_id = e.user_id and rm.out_source = e.external_source and rm.out_id = e.external_id
    where e.user_id = p_user and rm.shared_receipt and e.currency = rm.currency
      and e.counted and e.category <> 'Fees' and e.amount = -rm.out_amount
  ), debits as (
    update public.expenses e set amount = e.amount - p.amount, usd = e.usd - p.usd
    from parts p where e.id = p.id
    returning e.*, p.amount as repaid, p.usd as repaid_usd
  )
  insert into public.expenses(user_id,day,paid_day,account,external_source,external_id,
      description,amount,currency,usd,category,counted,note,paid_at)
  select user_id,day,paid_day,account,external_source,external_id,
      description,repaid,currency,repaid_usd,'Bought for others',false,note,paid_at
  from debits;

  delete from public.expenses e using public.reimbursements rm
  where e.user_id = p_user and e.counted and e.amount = 0 and rm.shared_receipt
    and rm.user_id = e.user_id and rm.out_source = e.external_source and rm.out_id = e.external_id;
  $split$;
begin
  foreach fn in array array['public.refresh_expenses(uuid)'::regprocedure,
                             'public.expenses_resplit_purchase(uuid,text,text)'::regprocedure] loop
    d := pg_get_functiondef(fn);
    if strpos(d, 'end, ra.total) as total') = 0 then raise exception 'Unknown receipt denominator in %', fn; end if;
    d := replace(d, 'end, ra.total) as total', $denom$end, ra.total) - coalesce((
      select rm.amount from public.reimbursements rm
      where rm.user_id = ra.user_id and rm.out_source = ra.tx_source and rm.out_id = ra.tx_external_id
        and rm.shared_receipt and rm.currency = ra.currency), 0) as total$denom$);
    if fn = 'public.refresh_expenses(uuid)'::regprocedure then
      if strpos(d, marker) = 0 then raise exception 'Unknown split step'; end if;
      d := replace(d, marker, split_sql || marker);
    end if;
    execute d;
  end loop;

  d := pg_get_functiondef('public.refresh_not_counted(uuid)'::regprocedure);
  if strpos(d, 'and b.refund_of is null') = 0 then raise exception 'Unknown unpaired income step'; end if;
  execute replace(d, 'and b.refund_of is null', $exclude$and b.refund_of is null
    and not exists (select 1 from public.reimbursements rm where rm.user_id = b.user_id
      and rm.shared_receipt and rm.in_source = b.external_source and rm.in_id = b.external_id)$exclude$);
end $migration$;
