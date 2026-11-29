-- A payment's part paid back for a spending: a row of its own in the income tab (28.11.2026, the
-- user's choice): migration ...273 took the part off the payment's row and said so in its
-- description ("(2694.8 USD less 150 EUR paid back: Swissport Lca)"). Now the payment's row is the
-- bank's as it came -- its description, its whole amount -- and under it, the same day, account and
-- kind, a row minus the part: "Paid back: Swissport Lca (19.10.2026)", -150 EUR (in dollars at the
-- payment's day's rate). The kind's total is the same as before.

do $mig$
declare
  d text := pg_get_functiondef('public.refresh_income(uuid)'::regprocedure);
  a text := $t$  -- less what of it paid a spending back (migration ...273), the whole amount in the description
  select p_user, b.tx_date::date, b.account, b.external_source, b.external_id,
         b.description || coalesce(rb.what, ''),
         b.amount - coalesce(rb.usd, 0) / usd_per_unit_on(b.currency, b.tx_date::date),
         upper(b.currency), b.amount * usd_per_unit_on(b.currency, b.tx_date::date) - coalesce(rb.usd, 0), b.income_category
  from bank_transactions b
  left join lateral (
    select sum(rm.amount * usd_per_unit_on(rm.currency, b.tx_date::date)) as usd,
           ' (' || b.amount || ' ' || upper(b.currency) || ' less '
             || string_agg(rm.amount || ' ' || upper(rm.currency) || ' paid back: ' || coalesce(o.description, rm.out_id), ', ') || ')' as what
    from reimbursements rm
    left join bank_transactions o on o.user_id = rm.user_id and o.external_source = rm.out_source and o.external_id = rm.out_id
    where rm.user_id = p_user and rm.in_source = b.external_source and rm.in_id = b.external_id
    having count(*) > 0
  ) rb on true
  where b.user_id = p_user and b.amount > 0 and b.income_category is not null$t$;
  b text := $t$  select p_user, b.tx_date::date, b.account, b.external_source, b.external_id, b.description, b.amount,
         upper(b.currency), b.amount * usd_per_unit_on(b.currency, b.tx_date::date), b.income_category
  from bank_transactions b
  where b.user_id = p_user and b.amount > 0 and b.income_category is not null
  -- the part of a payment that paid a spending back: a row minus it, under the payment (migration ...280)
  union all
  select p_user, b.tx_date::date, b.account, 'reimbursement', rm.id::text,
         'Paid back: ' || coalesce(o.description, rm.out_id) || coalesce(' (' || to_char(o.tx_date, 'DD.MM.YYYY') || ')', ''),
         -rm.amount, upper(rm.currency), -rm.amount * usd_per_unit_on(rm.currency, b.tx_date::date), b.income_category
  from reimbursements rm
  join bank_transactions b on b.user_id = rm.user_id and b.external_source = rm.in_source and b.external_id = rm.in_id
  left join bank_transactions o on o.user_id = rm.user_id and o.external_source = rm.out_source and o.external_id = rm.out_id
  where rm.user_id = p_user and b.amount > 0 and b.income_category is not null$t$;
begin
  if position('migration ...280' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'refresh_income: the payments less the part paid back not found'; end if;
  execute replace(d, a, b);
end $mig$;

select public.refresh_income(u.user_id) from (select distinct user_id from public.reimbursements) u;
