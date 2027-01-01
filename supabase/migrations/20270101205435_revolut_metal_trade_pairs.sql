-- The account CSV may omit the metal pocket. After the bank-to-bank
-- matcher (...218), allow a confirmed commodity purchase as the other
-- leg. A fund withdrawal funding that purchase keeps its own pair.
do $mig$
declare
  d text := pg_get_functiondef('public.match_internal_transfers(uuid)'::regprocedure);
  anchor text := E'  return n;\nend';
  step text := $step$  -- Revolut combined statement metal trades
  with candidates as (
    select b.external_source os, b.external_id oid, t.external_source ins, t.external_id iid,
           -b.amount amt, b.currency ccy, b.tx_date ot, t.trade_date::timestamp at time zone 'UTC' it,
           count(*) over (partition by b.id) as buys,
           count(*) over (partition by t.id) as payments
    from bank_transactions b
    join trades t on t.user_id = b.user_id and t.account = 'Revolut'
      and t.external_source = 'revolut_report_metal' and t.side = 'buy' and not t.estimated
      and t.ticker in ('XAU','XAG','XPT','XPD') and t.currency = b.currency
      and round(t.quantity * t.price, 2) = -b.amount
    left join revolut_payment_times p on b.external_source = 'revolut_csv'
      and p.user_id = b.user_id and p.external_id = b.external_id
    where b.user_id = p_user and b.account = 'Revolut' and not b.synthetic
      and b.external_source in ('revolut_csv','openbanking_revolut_report','openbanking_revolut')
      and b.description in ('Revolut Ltd', 'Exchanged to ' || t.ticker)
      and b.amount < 0 and not b.expense_manual
      and case when p.started_utc is not null
                    and t.external_id ~ '^report:[0-9-]+T[0-9:.]+Z:'
                    and t.external_id !~ 'T00:00:00(\.0+)?Z:'
               then abs(extract(epoch from p.started_utc - (split_part(substr(t.external_id,8),'Z:',1)::timestamp at time zone 'UTC'))) < 2
               else t.trade_date = (b.tx_date at time zone 'UTC')::date end
      and not exists (select from internal_transfers x where x.user_id = p_user
        and ((x.out_source = b.external_source and x.out_id = b.external_id)
          or (x.in_source = t.external_source and x.in_id = t.external_id)))
  )
  insert into internal_transfers(user_id,out_source,out_id,in_source,in_id,amount,currency,out_at,in_at,matched_by)
  select p_user,os,oid,ins,iid,amt,ccy,ot,it,'auto' from candidates
  where buys = 1 and payments = 1
  on conflict do nothing;
  get diagnostics k = row_count;
  n := n + k;
$step$;
  old_amount text := 'coalesce(bi.amount, case when ti.side = ''buy'' then ti.quantity * ti.price else -ti.quantity * ti.price end) as i_amt';
begin
  if position(anchor in d) = 0 then raise exception 'transfer matcher anchor missing'; end if;
  execute replace(d, anchor, step || anchor);

  -- Use the exact consideration rather than the rounded price times
  -- units (189.999999171 for a USD 190 purchase).
  d := pg_get_functiondef('public.refresh_not_counted(uuid)'::regprocedure);
  if position(old_amount in d) = 0 then raise exception 'pair amount anchor missing'; end if;
  execute replace(d, old_amount, $amount$coalesce(bi.amount, case
        when ti.external_source = 'revolut_report_metal' and ti.side = 'buy' then round(ti.quantity * ti.price, 2)
        when ti.side = 'buy' then ti.quantity * ti.price else -ti.quantity * ti.price end) as i_amt$amount$);
end $mig$;
