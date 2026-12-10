-- Interest earned on credit-card money parked on savings (the Credit interest tab).
-- Money counts as from the card when it left the T-Bank credit card for another bank or T-Bank
-- savings, or paid for purchases while savings were left untouched (two periods below). It stays
-- there until the card debt falls below it. Each day that money's share of the savings balance
-- takes the same share of the day's interest. Runs as the caller: RLS and auth.uid() apply.

-- Transfers out of the T-Bank credit card and where the money went: another bank (money in within
-- 30 minutes, or the same amount that day or the next), straight back to the card, T-Bank savings
-- (an internal transfer to another contract), or untraced.
create or replace function public.credit_interest_transfers()
returns table (n bigint, day date, amount numeric, destination text, placed boolean)
language sql stable security invoker set search_path = public as $$
  with b as (select * from bank_transactions where user_id = auth.uid()),
  o as (select id, tx_date, tx_date::date as d, -amount as amt from b
    where product = 'credit_card' and category = 'internal_transfer' and amount < 0 and account = 'T-Bank'),
  near as (select distinct on (o.id) o.id, b.account from o join b on b.tx_date >= o.tx_date and b.tx_date <= o.tx_date + interval '30 minutes'
      and b.amount >= 0.8 * o.amt and b.account <> 'T-Bank' and coalesce(b.product, '') <> 'credit_card' order by o.id, b.tx_date),
  same as (select distinct on (o.id) o.id, b.account from o join b on b.tx_date::date between o.d and o.d + 1 and b.amount = o.amt
      and b.account <> 'T-Bank' and coalesce(b.product, '') <> 'credit_card' order by o.id, b.tx_date),
  -- back on the card within 3 minutes: the debit card's transfer to the credit card's contract
  back as (select o.id from o join b on b.account = 'T-Bank' and b.product = 'credit_card' and b.amount > 0
      and b.tx_date between o.tx_date - interval '3 minutes' and o.tx_date + interval '3 minutes'
    group by o.id, o.amt having sum(b.amount) >= o.amt),
  -- on to another T-Bank contract (savings): a debit-card transfer that isn't money back on the card
  sav as (select distinct o.id from o join b on b.account = 'T-Bank' and b.product = 'debit_card'
      and b.description ilike 'Internal transfer to contract %' and b.amount <= -0.8 * o.amt
      and b.tx_date between o.tx_date and o.tx_date + interval '30 minutes'
      and not exists (select 1 from b c where c.account = 'T-Bank' and c.product = 'credit_card' and c.amount = -b.amount
        and c.tx_date between b.tx_date - interval '3 minutes' and b.tx_date + interval '3 minutes'))
  select row_number() over (order by o.tx_date, o.id), o.d, o.amt,
    coalesce(near.account, same.account,
      case when back.id is not null then 'вернулось на кредитку' when sav.id is not null then 'T-Bank, накопительный' end, 'не прослежено'),
    near.id is not null or same.id is not null or (sav.id is not null and back.id is null)
  from o left join near using (id) left join same using (id) left join back using (id) left join sav using (id)
  order by o.tx_date, o.id;
$$;

-- RUB savings accounts and the one deposit funded from the card (Alfa 18%, 10.05-11.07.2026): their
-- movements, with interest marked. label: the bank, a deposit apart from the same bank's savings.
create or replace function public.credit_interest_savings()
returns table (ticker text, label text, trade_date date, signed numeric, is_int boolean)
language sql stable security invoker set search_path = public as $$
  select ticker,
    case when ticker ~* '^DEPOSIT:' then account || ', вклад' when account = 'Alfa' then 'Alfa, накопительный' else account end,
    trade_date,
    case when side = 'buy' then 1 else -1 end * quantity * coalesce(nullif(price, 0), 1),
    side = 'buy' and coalesce(note, '') ~* 'interest|процент|капитализац'
  from trades
  where user_id = auth.uid() and (ticker ~* '^SAVINGS:' or ticker = 'DEPOSIT:Alfa RUB 18% 10.05.2026')
    and upper(currency) = 'RUB' and side in ('buy', 'sell');
$$;

-- Each interest payout spread evenly over the days since the ticker's previous payout (a daily one
-- stays on its day, a monthly one covers the month); paid_on: the day the bank paid it.
create or replace function public.credit_interest_spread()
returns table (dd date, ticker text, label text, paid_on date, prev date, amount numeric, v numeric)
language sql stable security invoker set search_path = public as $$
  with t as (select * from credit_interest_savings()),
  fd as (select ticker, min(trade_date) f from t group by 1),
  pay as (select t.ticker, t.label, t.trade_date d, t.signed amt,
     coalesce(lag(t.trade_date) over (partition by t.ticker order by t.trade_date), fd.f) prev
     from t join fd using (ticker) where t.is_int)
  select g::date, p.ticker, p.label, p.d, p.prev, p.amt, p.amt / greatest(1, p.d - p.prev)
  from pay p cross join lateral generate_series(p.prev + 1, p.d::timestamp, interval '1 day') g;
$$;

-- Each day from 01.08.2025: card debt (RUB), savings balance, card money on savings and its share.
-- Card purchases count as card money only on the trip of 22.12.2025-10.01.2026 and on the Ozon card
-- 23.05-17.06.2026: spent on credit while savings stayed untouched.
create or replace function public.credit_interest_share()
returns table (dd date, debt numeric, sav numeric, placed numeric, share numeric)
language sql stable security invoker set search_path = public as $$
  with recursive placed as (select dd, sum(amt) amt from (
       select day as dd, amount as amt from credit_interest_transfers() where placed
       union all
       select tx_date::date, -amount from bank_transactions
       where user_id = auth.uid() and product = 'credit_card' and amount < 0 and coalesce(category, '') not in ('internal_transfer', 'transfer')
         and (tx_date::date between '2025-12-22' and '2026-01-10'
              or (account = 'Ozon Bank' and tx_date::date between '2026-05-23' and '2026-06-17'))) z
     group by 1),
  t as (select * from credit_interest_savings()),
  days as (select g::date as dd from generate_series('2025-08-01'::date, current_date, interval '1 day') g),
  bal as (select days.dd, coalesce(sum(t.signed), 0) sav from days left join t on t.trade_date <= days.dd group by 1),
  debt as (select c.day as dd, greatest(0, -c.ru_credit)
       / (select usd_per_unit from fx_history f where f.currency = 'RUB' and f.day <= c.day order by f.day desc limit 1) debt
     from capital_daily_by_type c where c.user_id = auth.uid() and c.day >= '2025-08-01'),
  x as (select days.dd, coalesce(debt.debt, 0) debt, bal.sav, coalesce(placed.amt, 0) pl
     from days join bal using (dd) left join debt using (dd) left join placed using (dd)),
  -- card money on savings: grows with what's placed, cut to the debt when the debt is repaid
  r as (select x.dd, least(x.pl, x.debt) p from x where x.dd = '2025-08-01'
    union all select x.dd, least(r.p + x.pl, x.debt) from r join x on x.dd = r.dd + 1)
  select x.dd, x.debt, x.sav, least(r.p, x.sav),
    case when x.sav > 0 then least(r.p, x.sav) / x.sav else 0 end
  from x join r using (dd);
$$;

-- The tab's daily series: int_credit is the card money's part of the day's interest, paid_credit
-- the card money's part of the payouts the bank made that day.
create or replace function public.credit_interest_daily()
returns table (day date, debt_rub numeric, sav_rub numeric, placed_rub numeric, int_all numeric, int_credit numeric, paid_credit numeric)
language sql stable security invoker set search_path = public as $$
  with sh as (select * from credit_interest_share()),
  s as (select * from credit_interest_spread()),
  iday as (select dd, sum(v) v from s group by 1),
  paidc as (select s.paid_on as dd, sum(s.v * sh.share) v from s join sh using (dd) group by 1)
  select sh.dd, round(sh.debt), round(sh.sav), round(sh.placed),
    round(coalesce(iday.v, 0), 2), round(coalesce(iday.v, 0) * sh.share, 2), round(coalesce(paidc.v, 0), 2)
  from sh left join iday using (dd) left join paidc using (dd)
  order by 1;
$$;

-- By month and bank: all interest, the card money's part, and the annual rate. The rate of a payout is
-- its amount x 365 / the balance summed over the days it covers (a daily payout is for the day before,
-- a monthly one runs to the payout day); a month's is those weighted by balance, none where the
-- balance averages under 1000 (interest paid after the money was taken out).
create or replace function public.credit_interest_by_bank()
returns table (month text, bank text, int_all numeric, int_credit numeric, rate_pct numeric)
language sql stable security invoker set search_path = public as $$
  with sh as (select * from credit_interest_share()),
  s as (select * from credit_interest_spread()),
  t as (select * from credit_interest_savings()),
  pays as (select distinct ticker, label, paid_on d, prev, amount from s),
  bd as (select p.ticker, p.label, p.d, p.amount, g::date dd,
     (select coalesce(sum(t.signed), 0) from t where t.ticker = p.ticker
        and t.trade_date <= g::date - case when p.d - p.prev <= 3 then 1 else 0 end) b
     from pays p cross join lateral generate_series(p.prev + 1, p.d, interval '1 day') g),
  pr as (select ticker, d, sum(b) bs from bd group by 1, 2),
  w as (select bd.dd, bd.label, bd.b, case when pr.bs > 0 then bd.amount * 365 / pr.bs end rr from bd join pr using (ticker, d)),
  rate as (select to_char(dd, 'YYYY-MM') m, label,
     case when avg(b) >= 1000 then round(sum(b * rr) / nullif(sum(b), 0) * 100, 1) end r from w group by 1, 2)
  select to_char(s.dd, 'YYYY-MM'), s.label, round(sum(s.v)), round(sum(s.v * sh.share)), max(rate.r)
  from s join sh using (dd) left join rate on rate.m = to_char(s.dd, 'YYYY-MM') and rate.label = s.label
  group by 1, 2 order by 1, 2;
$$;

do $$
declare f text;
begin
  foreach f in array array['credit_interest_transfers', 'credit_interest_savings', 'credit_interest_spread',
                           'credit_interest_share', 'credit_interest_daily', 'credit_interest_by_bank'] loop
    execute format('revoke all on function public.%I() from public, anon', f);
    execute format('grant execute on function public.%I() to authenticated', f);
  end loop;
end $$;
