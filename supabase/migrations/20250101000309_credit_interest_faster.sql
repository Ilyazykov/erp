-- Credit interest tab timed out (8 s statement_timeout for authenticated): its four RPCs run at once and
-- each took 7-8 s. Same results, cheaper plans:
-- * credit_interest_transfers joins bank_transactions itself instead of a materialized CTE of every
--   row, so the time-window joins use the (user_id, tx_date) index;
-- * credit_interest_share reads the RUB card debt from capital_daily, not the capital_daily_by_type view.

create or replace function public.credit_interest_transfers()
returns table (n bigint, day date, amount numeric, destination text, placed boolean)
language sql stable security invoker set search_path = public as $$
  with o as (select id, tx_date, tx_date::date as d, -amount as amt from bank_transactions
    where user_id = auth.uid() and product = 'credit_card' and category = 'internal_transfer' and amount < 0 and account = 'T-Bank'),
  near as (select distinct on (o.id) o.id, b.account from o join bank_transactions b on b.user_id = auth.uid()
      and b.tx_date >= o.tx_date and b.tx_date <= o.tx_date + interval '30 minutes'
      and b.amount >= 0.8 * o.amt and b.account <> 'T-Bank' and coalesce(b.product, '') <> 'credit_card' order by o.id, b.tx_date),
  same as (select distinct on (o.id) o.id, b.account from o join bank_transactions b on b.user_id = auth.uid()
      and b.tx_date >= o.d and b.tx_date < o.d + 2 and b.amount = o.amt
      and b.account <> 'T-Bank' and coalesce(b.product, '') <> 'credit_card' order by o.id, b.tx_date),
  back as (select o.id from o join bank_transactions b on b.user_id = auth.uid() and b.account = 'T-Bank' and b.product = 'credit_card' and b.amount > 0
      and b.tx_date between o.tx_date - interval '3 minutes' and o.tx_date + interval '3 minutes'
    group by o.id, o.amt having sum(b.amount) >= o.amt),
  sav as (select distinct o.id from o join bank_transactions b on b.user_id = auth.uid() and b.account = 'T-Bank' and b.product = 'debit_card'
      and b.description ilike 'Internal transfer to contract %' and b.amount <= -0.8 * o.amt
      and b.tx_date between o.tx_date and o.tx_date + interval '30 minutes'
      and not exists (select 1 from bank_transactions c where c.user_id = auth.uid() and c.account = 'T-Bank' and c.product = 'credit_card' and c.amount = -b.amount
        and c.tx_date between b.tx_date - interval '3 minutes' and b.tx_date + interval '3 minutes'))
  select row_number() over (order by o.tx_date, o.id), o.d, o.amt,
    coalesce(near.account, same.account,
      case when back.id is not null then 'вернулось на кредитку' when sav.id is not null then 'T-Bank, накопительный' end, 'не прослежено'),
    near.id is not null or same.id is not null or (sav.id is not null and back.id is null)
  from o left join near using (id) left join same using (id) left join back using (id) left join sav using (id)
  order by o.tx_date, o.id;
$$;

create or replace function public.credit_interest_share()
returns table (dd date, debt numeric, sav numeric, placed numeric, share numeric)
language sql stable security invoker set search_path = public as $$
  with recursive placed as (select dd, sum(amt) amt from (
       select day as dd, amount as amt from credit_interest_transfers() where placed
       union all
       select tx_date::date, -amount from bank_transactions
       where user_id = auth.uid() and product = 'credit_card' and amount < 0 and coalesce(category, '') not in ('internal_transfer', 'transfer')
         and (account <> 'T-Bank' or tx_date::date between '2025-12-22' and '2026-01-10')) z
     group by 1),
  t as (select * from credit_interest_savings()),
  days as (select g::date as dd from generate_series('2025-08-01'::date, current_date, interval '1 day') g),
  bal as (select days.dd, coalesce(sum(t.signed), 0) sav from days left join t on t.trade_date <= days.dd group by 1),
  -- RUB credit-card debt from capital_daily directly: the capital_daily_by_type view costs ~0.4 s here
  debt as (select c.day as dd, greatest(0, -round(sum(c.value_usd), 2))
       / (select usd_per_unit from fx_history f where f.currency = 'RUB' and f.day <= c.day order by f.day desc limit 1) debt
     from capital_daily c where c.user_id = auth.uid() and c.day >= '2025-08-01' and c.instrument_type = 'credit'
       and c.account in ('Sber', 'T-Bank', 'Alfa', 'Ozon Bank', 'Yandex Bank', 'Finuslugi')
     group by c.day),
  x as (select days.dd, coalesce(debt.debt, 0) debt, bal.sav, coalesce(placed.amt, 0) pl
     from days join bal using (dd) left join debt using (dd) left join placed using (dd)),
  -- card money on savings: grows with what's placed, cut to the debt when the debt is repaid
  r as (select x.dd, least(x.pl, x.debt) p from x where x.dd = '2025-08-01'
    union all select x.dd, least(r.p + x.pl, x.debt) from r join x on x.dd = r.dd + 1)
  select x.dd, x.debt, x.sav, least(r.p, x.sav),
    case when x.sav > 0 then least(r.p, x.sav) / x.sav else 0 end
  from x join r using (dd);
$$;
