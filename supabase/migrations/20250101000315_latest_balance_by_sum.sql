-- An account's last balance when its last rows share one time: whatever their order, the balance
-- after all of them is the balance before that time plus their amounts. The row with that balance
-- wins (migrations 224 and 314 guessed the order from the chain of balances, which breaks when the
-- balance goes back to where it was). The chain test stays for an account's first rows, with no
-- balance before them.
create or replace view public.bank_latest_balances
with (security_invoker = true) as
with t as (
  select b.*, coalesce(b.booked_at, b.tx_date) as k
  from public.bank_transactions b
  where b.balance_after is not null
),
-- each account's last time
lt as (
  select distinct on (user_id, account, currency, external_source)
    user_id, account, currency, external_source, k, tx_date
  from t
  order by user_id, account, currency, external_source, k desc, tx_date desc
),
-- the rows at that time, their amounts' sum
g as (
  select t.*, sum(t.amount) over (partition by t.user_id, t.account, t.currency, t.external_source) as grp_sum
  from t join lt using (user_id, account, currency, external_source, k, tx_date)
),
-- the balance before that time
pb as (
  select distinct on (t.user_id, t.account, t.currency, t.external_source)
    t.user_id, t.account, t.currency, t.external_source, t.balance_after as before
  from t join lt using (user_id, account, currency, external_source)
  where (t.k, t.tx_date) < (lt.k, lt.tx_date)
  order by t.user_id, t.account, t.currency, t.external_source, t.k desc, t.tx_date desc, t.id desc
)
select distinct on (g.user_id, g.account, g.currency, g.external_source)
  g.user_id, g.account, g.currency, g.external_source, g.product, g.balance_after, g.tx_date
from g left join pb using (user_id, account, currency, external_source)
order by g.user_id, g.account, g.currency, g.external_source,
  coalesce(round(g.balance_after, 2) = round(pb.before + g.grp_sum, 2), false) desc,
  exists (
    select 1 from g n
    where n.user_id = g.user_id and n.account = g.account and n.currency = g.currency
      and n.external_source = g.external_source and n.id <> g.id
      and round(n.balance_after - n.amount, 2) = round(g.balance_after, 2)
  ),
  g.id desc;
