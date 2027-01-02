-- Differences from usage-based expenses when prepaid money is spent at funding.
-- Use the original debit to distinguish a full top-up from a starter pack.
create view public.prepaid_expense_adjustments with (security_invoker = true) as
select x.external_source, x.external_id, x.day, x.paid_day, x.category,
       x.account as destination, -x.amount as amount, -x.usd as usd, false as full_topup
from public.expenses x
where x.external_source in ('mobile_balance','transit_card') and x.counted
union all
select x.external_source, x.external_id, x.day, x.paid_day,
       case when x.counted then x.category
            when c.kind='mobile' then 'Phone & internet' else 'Public transport' end,
       c.name, e.amount, e.amount * x.usd / nullif(x.amount,0), not x.counted
from public.transit_card_entries e
join public.transit_cards c on c.id=e.card_id and c.user_id=e.user_id
join public.bank_transactions b on b.user_id=e.user_id
  and b.external_source=e.funding_source and b.external_id=e.funding_id
join public.expenses x on x.user_id=e.user_id and x.external_source=e.funding_source
  and x.external_id=e.funding_id and x.currency=c.currency and not x.receipt_split
where e.amount>0 and b.currency=c.currency and
  ((x.counted and x.amount+e.amount=-b.amount) or
   (not x.counted and x.category='Own accounts' and x.amount=e.amount and e.amount=-b.amount));
revoke all on public.prepaid_expense_adjustments from public, anon;
grant select on public.prepaid_expense_adjustments to authenticated;
