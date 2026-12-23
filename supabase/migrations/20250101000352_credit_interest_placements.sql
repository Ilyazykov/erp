-- The Credit interest tab ran into the 8 s limit ("canceling statement due to statement timeout", 23.12.2026)
-- while the capital history was being rebuilt: credit_interest_daily and _by_bank each worked out the transfers'
-- whole paths, which only the transfers' table shows, and each step of it read all the transactions again.
-- Now where a transfer came first is a function of its own (credit_interest_placements), the share of card money
-- takes it from there, and the transactions are read once, from the day before the first transfer. The same results.
create or replace function public.credit_interest_placements()
returns table (n bigint, day date, amount numeric, first text, placed boolean, acc text, at timestamptz)
language sql stable security invoker set search_path = public as $$
  with o as materialized (select id, tx_date, tx_date::date as d, -amount as amt from bank_transactions
    where user_id = auth.uid() and product = 'credit_card' and category = 'internal_transfer' and amount < 0 and account = 'T-Bank'),
  tx as materialized (select account, coalesce(product, '') as product, amount, tx_date, description from bank_transactions
    where user_id = auth.uid() and tx_date >= (select min(tx_date) from o) - interval '1 day'),
  own as materialized (select account, amount, tx_date from tx where account <> 'T-Bank' and product <> 'credit_card' and amount > 0),
  card as materialized (select amount, tx_date from tx where account = 'T-Bank' and product = 'credit_card'),
  near as (select distinct on (o.id) o.id, b.account, b.tx_date as at from o join own b
      on b.tx_date >= o.tx_date and b.tx_date <= o.tx_date + interval '30 minutes' and b.amount >= 0.8 * o.amt order by o.id, b.tx_date),
  same as (select distinct on (o.id) o.id, b.account, b.tx_date as at from o join own b
      on b.tx_date >= o.d and b.tx_date < o.d + 2 and b.amount = o.amt order by o.id, b.tx_date),
  back as (select o.id from o join card b on b.amount > 0
      and b.tx_date between o.tx_date - interval '3 minutes' and o.tx_date + interval '3 minutes'
    group by o.id, o.amt having sum(b.amount) >= o.amt),
  sav as (select distinct on (o.id) o.id, b.tx_date as at from o join tx b on b.account = 'T-Bank' and b.product = 'debit_card'
      and b.description ilike 'Internal transfer to contract %' and b.amount <= -0.8 * o.amt
      and b.tx_date between o.tx_date and o.tx_date + interval '30 minutes'
      and not exists (select 1 from card c where c.amount = -b.amount
        and c.tx_date between b.tx_date - interval '3 minutes' and b.tx_date + interval '3 minutes')
    order by o.id, b.tx_date)
  select row_number() over (order by o.tx_date, o.id), o.d, o.amt,
      coalesce(near.account, same.account,
        case when back.id is not null then 'вернулось на кредитку' when sav.id is not null then 'T-Bank, накопительный' end, 'не прослежено'),
      near.id is not null or same.id is not null or (sav.id is not null and back.id is null),
      case when near.id is not null then near.account when same.id is not null then same.account when sav.id is not null and back.id is null then 'T-Bank' end,
      coalesce(near.at, same.at, sav.at)
    from o left join near using (id) left join same using (id) left join back using (id) left join sav using (id)
    order by 1;
$$;
revoke all on function public.credit_interest_placements() from public, anon;
grant execute on function public.credit_interest_placements() to authenticated, service_role;

-- the path on from there: as in ...312
create or replace function public.credit_interest_transfers()
returns table (n bigint, day date, amount numeric, destination text, placed boolean)
language sql stable security invoker set search_path = public as $$
  with recursive t as materialized (select * from credit_interest_placements()),
  tx as materialized (select account, coalesce(product, '') as product, amount, tx_date from bank_transactions
    where user_id = auth.uid() and tx_date >= (select min(day) from t) - 1),
  own as materialized (select account, amount, tx_date from tx where product <> 'credit_card' and amount > 0),
  -- where the money went on: from the account it's in, the first transfer out after it came, of about
  -- its amount (0.8-1.25: interest added on the way), that came into another of one's accounts
  -- (not a credit card) -- a card's row and the same amount in within 30 minutes, or a savings
  -- account's (trades, a day only) and the same amount in that day; up to 5 moves
  trail as (select n, acc, at, amount as amt, first as path, 0 as hop from t where acc is not null
    union all
    select tr.n, h.account, h.at, h.amt, tr.path || ' → ' || h.account, tr.hop + 1 from trail tr cross join lateral (
      select x.account, x.at, x.amt from (
        select b2.account, b2.tx_date as at, b2.amount as amt from tx b join own b2
            on b2.amount = -b.amount and b2.account <> tr.acc
            and b2.tx_date between b.tx_date and b.tx_date + interval '30 minutes'
          where b.account = tr.acc and b.tx_date > tr.at
            and -b.amount between 0.8 * tr.amt and 1.25 * tr.amt
        union all
        select b2.account, b2.tx_date, b2.amount from trades s join own b2
            on b2.amount = s.quantity and b2.account <> tr.acc
            and b2.tx_date >= s.trade_date and b2.tx_date < s.trade_date + 1
          where s.user_id = auth.uid() and s.account = tr.acc and s.side = 'sell' and s.trade_date >= tr.at::date
            and (s.ticker like 'SAVINGS:%' or s.ticker like 'DEPOSIT:%') and s.quantity between 0.8 * tr.amt and 1.25 * tr.amt
            and b2.tx_date > tr.at) x
      order by x.at limit 1) h
    where tr.hop < 5 and (tr.acc <> 'T-Bank' or tr.hop = 0)),
  last as (select distinct on (n) n, acc, at, amt, path, hop from trail order by n, hop desc)
  select t.n, t.day, t.amount,
    coalesce(l.path || case when l.hop > 0 and l.acc = 'T-Bank' and exists (select 1 from tx c
        where c.account = 'T-Bank' and c.product = 'credit_card' and c.amount between 0.8 * l.amt and 1.25 * l.amt
        and c.tx_date between l.at and l.at + interval '3 days') then ' → погашение кредитки' else '' end, t.first), t.placed
  from t left join last l using (n) order by t.n;
$$;

-- the share of card money: placed from there, not from the transfers' paths
do $mig$
declare
  def text := pg_get_functiondef('public.credit_interest_share()'::regprocedure);
  a text := 'from credit_interest_transfers() where placed';
begin
  if position('credit_interest_placements()' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 then
    raise exception 'credit_interest_share: the transfers not found exactly once';
  end if;
  execute replace(def, a, 'from credit_interest_placements() where placed');
end $mig$;
