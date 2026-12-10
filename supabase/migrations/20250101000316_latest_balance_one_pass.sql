-- Migration 315's fast view: 315 went live in its first, slow draft (a subquery per row, over 20 s,
-- the site got no balances and showed no cash or card debt), and its file's later edit never ran.
-- The view itself and its rule: see 315.
create or replace view public.bank_latest_balances
with (security_invoker = true) as
with t as (
  select b.id, b.user_id, b.account, b.currency, b.external_source, b.product, b.balance_after, b.amount, b.tx_date,
    -- 1 = the account's last time, 2 = the time before it
    dense_rank() over (partition by b.user_id, b.account, b.currency, b.external_source
                       order by coalesce(b.booked_at, b.tx_date) desc, b.tx_date desc) as r,
    sum(b.amount) over (partition by b.user_id, b.account, b.currency, b.external_source,
                        coalesce(b.booked_at, b.tx_date), b.tx_date) as grp_sum
  from public.bank_transactions b
  where b.balance_after is not null
),
g as materialized (select * from t where r = 1),
pb as (
  select distinct on (user_id, account, currency, external_source)
    user_id, account, currency, external_source, balance_after as before
  from t where r = 2
  order by user_id, account, currency, external_source, id desc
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
