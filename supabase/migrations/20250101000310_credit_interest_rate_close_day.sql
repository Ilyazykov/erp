-- Credit interest rates: a deposit closed on its payout day (Alfa 18%, 11.07.2026) lost that day's
-- balance, so 62 days of interest were divided by 61 and showed 18.4%. Withdrawals on a monthly payout
-- day no longer cut that day's balance; no other month's rate changes.

create or replace function public.credit_interest_by_bank()
returns table (month text, bank text, int_all numeric, int_credit numeric, rate_pct numeric)
language sql stable security invoker set search_path = public as $$
  with sh as (select * from credit_interest_share()),
  s as (select * from credit_interest_spread()),
  t as (select * from credit_interest_savings()),
  pays as (select distinct ticker, label, paid_on d, prev, amount from s),
  bd as (select p.ticker, p.label, p.d, p.amount, g::date dd,
     (select coalesce(sum(t.signed), 0) from t where t.ticker = p.ticker
        and t.trade_date <= g::date - case when p.d - p.prev <= 3 then 1 else 0 end
        -- money taken out on a monthly payout day (a deposit closed with its interest) still earned that day
        and not (p.d - p.prev > 3 and t.trade_date = p.d and t.signed < 0)) b
     from pays p cross join lateral generate_series(p.prev + 1, p.d, interval '1 day') g),
  pr as (select ticker, d, sum(b) bs from bd group by 1, 2),
  w as (select bd.dd, bd.label, bd.b, case when pr.bs > 0 then bd.amount * 365 / pr.bs end rr from bd join pr using (ticker, d)),
  rate as (select to_char(dd, 'YYYY-MM') m, label,
     case when avg(b) >= 1000 then round(sum(b * rr) / nullif(sum(b), 0) * 100, 1) end r from w group by 1, 2)
  select to_char(s.dd, 'YYYY-MM'), s.label, round(sum(s.v)), round(sum(s.v * sh.share)), max(rate.r)
  from s join sh using (dd) left join rate on rate.m = to_char(s.dd, 'YYYY-MM') and rate.label = s.label
  group by 1, 2 order by 1, 2;
$$;
