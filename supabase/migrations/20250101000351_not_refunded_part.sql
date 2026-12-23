-- A purchase refunded less a fee (23.12.2026, the user): the train ticket of 07.12.2026, 4 264.70 RUB, came back as
-- 4 054.80. Paired by hand as Returned, both go to "Not counted" -- and the 209.90 the railway kept went with them.
-- Now what a merchant's refund (refund_of, by hand) lacks to its Returned purchase is a row in Fees, on the
-- purchase, as the loss of an exchange is. Money back from people (no refund_of) stays as it is.

do $mig$
declare
  d text := pg_get_functiondef('public.refresh_expenses(uuid)'::regprocedure);
  a text := '  -- 3a. the fees of cash withdrawals
';
  b text := $blk$  -- 3c. what a merchant kept of a purchase refunded in part, its pair Returned (migration ...351)
  insert into expenses (user_id, day, paid_day, account, external_source, external_id, description, amount, currency, usd, category, counted)
  select p_user, k.day, k.day, k.account, k.external_source, k.external_id, 'Not refunded: ' || k.description,
         k.kept, k.ccy, k.kept * usd_per_unit_on(k.ccy, k.day), 'Fees', true
  from (
    select o.account, o.external_source, o.external_id, o.description, upper(o.currency) as ccy,
           coalesce(o.authorized_on, o.tx_date::date) as day, -o.amount - sum(ref.amount) as kept
    from internal_transfers it
    join bank_transactions o on o.user_id = it.user_id and o.external_source = it.out_source and o.external_id = it.out_id
    join bank_transactions ref on ref.user_id = it.user_id and ref.external_source = it.in_source and ref.external_id = it.in_id
    where it.user_id = p_user and it.kind = 'returned' and it.matched_by <> 'rejected'
      and ref.refund_manual and ref.refund_of = o.external_source || '|' || o.external_id
      and upper(ref.currency) = upper(o.currency)
    group by o.id, o.account, o.external_source, o.external_id, o.description, o.currency, o.authorized_on, o.tx_date, o.amount
  ) k
  where k.kept > 0.005;

$blk$;
begin
  if position('migration ...351' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then
    raise exception 'refresh_expenses: step 3a not found exactly once';
  end if;
  execute replace(d, a, b || a);
end $mig$;

select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.bank_transactions) q;
