-- An account's last balance when its last rows at one time go back to where they started (09.12.2026:
-- T-Bank's debit card at 22:49, 0 -> 35 735,30 in -> 0 out). Each row then has another of them after
-- it (migration 224's test), the newest id won, and the charts showed 35 735 RUB of cash that had
-- left. Next key: a row starting from the balance before that time is the first of them, not the last.
create or replace view public.bank_latest_balances
with (security_invoker = true) as
select distinct on (b.user_id, b.account, b.currency, b.external_source)
  b.user_id, b.account, b.currency, b.external_source, b.product, b.balance_after, b.tx_date
from public.bank_transactions b
where b.balance_after is not null
order by b.user_id, b.account, b.currency, b.external_source, coalesce(b.booked_at, b.tx_date) desc, b.tx_date desc,
  exists (
    select 1 from public.bank_transactions n
    where n.user_id = b.user_id and n.account = b.account and n.currency = b.currency
      and n.external_source = b.external_source and n.id <> b.id and n.balance_after is not null
      and coalesce(n.booked_at, n.tx_date) = coalesce(b.booked_at, b.tx_date) and n.tx_date = b.tx_date
      and round(n.balance_after - n.amount, 2) = round(b.balance_after, 2)
  ),
  coalesce(round(b.balance_after - b.amount, 2) = (
    select round(p.balance_after, 2) from public.bank_transactions p
    where p.user_id = b.user_id and p.account = b.account and p.currency = b.currency
      and p.external_source = b.external_source and p.balance_after is not null
      and (coalesce(p.booked_at, p.tx_date), p.tx_date) < (coalesce(b.booked_at, b.tx_date), b.tx_date)
    order by coalesce(p.booked_at, p.tx_date) desc, p.tx_date desc, p.id desc
    limit 1
  ), false),
  b.id desc;
