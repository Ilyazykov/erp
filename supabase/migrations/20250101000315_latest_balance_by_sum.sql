-- An account's last balance when its last rows share one time: whatever their order, the balance
-- after all of them is the balance before that time plus their amounts. The row with that balance
-- comes first (migrations 224 and 314 guessed the order from the chain of balances, which breaks
-- when the balance goes back to where it was). Their tests stay for an account's first rows,
-- with no balance before them.
create or replace view public.bank_latest_balances
with (security_invoker = true) as
select distinct on (b.user_id, b.account, b.currency, b.external_source)
  b.user_id, b.account, b.currency, b.external_source, b.product, b.balance_after, b.tx_date
from public.bank_transactions b
where b.balance_after is not null
order by b.user_id, b.account, b.currency, b.external_source, coalesce(b.booked_at, b.tx_date) desc, b.tx_date desc,
  coalesce(round(b.balance_after, 2) = (
    select round(p.balance_after, 2) from public.bank_transactions p
    where p.user_id = b.user_id and p.account = b.account and p.currency = b.currency
      and p.external_source = b.external_source and p.balance_after is not null
      and (coalesce(p.booked_at, p.tx_date), p.tx_date) < (coalesce(b.booked_at, b.tx_date), b.tx_date)
    order by coalesce(p.booked_at, p.tx_date) desc, p.tx_date desc, p.id desc
    limit 1
  ) + (
    select round(sum(s.amount), 2) from public.bank_transactions s
    where s.user_id = b.user_id and s.account = b.account and s.currency = b.currency
      and s.external_source = b.external_source and s.balance_after is not null
      and coalesce(s.booked_at, s.tx_date) = coalesce(b.booked_at, b.tx_date) and s.tx_date = b.tx_date
  ), false) desc,
  exists (
    select 1 from public.bank_transactions n
    where n.user_id = b.user_id and n.account = b.account and n.currency = b.currency
      and n.external_source = b.external_source and n.id <> b.id and n.balance_after is not null
      and coalesce(n.booked_at, n.tx_date) = coalesce(b.booked_at, b.tx_date) and n.tx_date = b.tx_date
      and round(n.balance_after - n.amount, 2) = round(b.balance_after, 2)
  ),
  b.id desc;
