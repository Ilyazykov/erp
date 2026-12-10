-- The credit card transfers' table (the "Credit interest" tab) showed only where the money came
-- first: 50 000 to T-Bank's savings account on 12.11.2026, though it went on to Sber the same day
-- and to Ozon Bank on 06.12. Now the destination is the money's path: from the account it came
-- to, the first transfer out after it came, of about its amount (0.8-1.25: interest added on the
-- way), that came into another of one's accounts (not a credit card) -- a card's row and the same
-- amount in within 30 minutes, or a savings account's sell (trades, a day only) and the same
-- amount in that day; up to 5 moves. Money back at T-Bank stops there (it came to pay the card
-- off): "погашение кредитки" when the credit card gets about that much within 3 days.
-- The rest (placed, n, day, amount) as in ...309.
create or replace function public.credit_interest_transfers()
returns table (n bigint, day date, amount numeric, destination text, placed boolean)
language sql stable security invoker set search_path = public as $$
  with recursive o as (select id, tx_date, tx_date::date as d, -amount as amt from bank_transactions
    where user_id = auth.uid() and product = 'credit_card' and category = 'internal_transfer' and amount < 0 and account = 'T-Bank'),
  near as (select distinct on (o.id) o.id, b.account, b.tx_date as at from o join bank_transactions b on b.user_id = auth.uid()
      and b.tx_date >= o.tx_date and b.tx_date <= o.tx_date + interval '30 minutes'
      and b.amount >= 0.8 * o.amt and b.account <> 'T-Bank' and coalesce(b.product, '') <> 'credit_card' order by o.id, b.tx_date),
  same as (select distinct on (o.id) o.id, b.account, b.tx_date as at from o join bank_transactions b on b.user_id = auth.uid()
      and b.tx_date >= o.d and b.tx_date < o.d + 2 and b.amount = o.amt
      and b.account <> 'T-Bank' and coalesce(b.product, '') <> 'credit_card' order by o.id, b.tx_date),
  back as (select o.id from o join bank_transactions b on b.user_id = auth.uid() and b.account = 'T-Bank' and b.product = 'credit_card' and b.amount > 0
      and b.tx_date between o.tx_date - interval '3 minutes' and o.tx_date + interval '3 minutes'
    group by o.id, o.amt having sum(b.amount) >= o.amt),
  sav as (select distinct on (o.id) o.id, b.tx_date as at from o join bank_transactions b on b.user_id = auth.uid() and b.account = 'T-Bank' and b.product = 'debit_card'
      and b.description ilike 'Internal transfer to contract %' and b.amount <= -0.8 * o.amt
      and b.tx_date between o.tx_date and o.tx_date + interval '30 minutes'
      and not exists (select 1 from bank_transactions c where c.user_id = auth.uid() and c.account = 'T-Bank' and c.product = 'credit_card' and c.amount = -b.amount
        and c.tx_date between b.tx_date - interval '3 minutes' and b.tx_date + interval '3 minutes')
    order by o.id, b.tx_date),
  t as (select row_number() over (order by o.tx_date, o.id) as n, o.d as day, o.amt as amount,
      coalesce(near.account, same.account,
        case when back.id is not null then 'вернулось на кредитку' when sav.id is not null then 'T-Bank, накопительный' end, 'не прослежено') as first,
      near.id is not null or same.id is not null or (sav.id is not null and back.id is null) as placed,
      case when near.id is not null then near.account when same.id is not null then same.account when sav.id is not null and back.id is null then 'T-Bank' end as acc,
      coalesce(near.at, same.at, sav.at) as at
    from o left join near using (id) left join same using (id) left join back using (id) left join sav using (id)),
  -- where the money went on: from the account it's in, the first transfer out after it came, of about
  -- its amount (0.8-1.25: interest added on the way), that came into another of one's accounts
  -- (not a credit card) -- a card's row and the same amount in within 30 minutes, or a savings
  -- account's (trades, a day only) and the same amount in that day; up to 5 moves
  trail as (select n, acc, at, amount as amt, first as path, 0 as hop from t where acc is not null
    union all
    select tr.n, h.account, h.at, h.amt, tr.path || ' → ' || h.account, tr.hop + 1 from trail tr cross join lateral (
      select x.account, x.at, x.amt from (
        select b2.account, b2.tx_date as at, b2.amount as amt from bank_transactions b join bank_transactions b2 on b2.user_id = auth.uid()
            and b2.amount = -b.amount and b2.account <> tr.acc and coalesce(b2.product, '') <> 'credit_card'
            and b2.tx_date between b.tx_date and b.tx_date + interval '30 minutes'
          where b.user_id = auth.uid() and b.account = tr.acc and b.tx_date > tr.at
            and -b.amount between 0.8 * tr.amt and 1.25 * tr.amt
        union all
        select b2.account, b2.tx_date, b2.amount from trades s join bank_transactions b2 on b2.user_id = auth.uid()
            and b2.amount = s.quantity and b2.account <> tr.acc and coalesce(b2.product, '') <> 'credit_card'
            and b2.tx_date >= s.trade_date and b2.tx_date < s.trade_date + 1
          where s.user_id = auth.uid() and s.account = tr.acc and s.side = 'sell' and s.trade_date >= tr.at::date
            and (s.ticker like 'SAVINGS:%' or s.ticker like 'DEPOSIT:%') and s.quantity between 0.8 * tr.amt and 1.25 * tr.amt
            and b2.tx_date > tr.at) x
      order by x.at limit 1) h
    where tr.hop < 5 and (tr.acc <> 'T-Bank' or tr.hop = 0)),
  last as (select distinct on (n) n, acc, at, amt, path, hop from trail order by n, hop desc)
  select t.n, t.day, t.amount,
    coalesce(l.path || case when l.hop > 0 and l.acc = 'T-Bank' and exists (select 1 from bank_transactions c where c.user_id = auth.uid()
        and c.account = 'T-Bank' and c.product = 'credit_card' and c.amount between 0.8 * l.amt and 1.25 * l.amt
        and c.tx_date between l.at and l.at + interval '3 days') then ' → погашение кредитки' else '' end, t.first) as destination, t.placed
  from t left join last l using (n) order by t.n;
$$;
