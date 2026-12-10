-- Credit interest: a payout is spread over the days since the previous one in proportion to that
-- day's balance, not evenly. T-Bank paid 121.64 on 03.11.2026 for 10 000 from 17.10 and 80 000 from
-- 30.10; spread evenly since its previous payout (03.12.2025) only ~11 of it landed in October.
-- Days with no balance in the whole stretch: still spread evenly.

create or replace function public.credit_interest_spread()
returns table (dd date, ticker text, label text, paid_on date, prev date, amount numeric, v numeric)
language sql stable security invoker set search_path = public as $$
  with t as (select * from credit_interest_savings()),
  fd as (select ticker, min(trade_date) f from t group by 1),
  pay as (select t.ticker, t.label, t.trade_date d, t.signed amt,
     coalesce(lag(t.trade_date) over (partition by t.ticker order by t.trade_date), fd.f) prev
     from t join fd using (ticker) where t.is_int),
  -- end-of-day balance of a ticker, valid from trade_date until the next change
  run as (select ticker, trade_date, sum(s) over (partition by ticker order by trade_date) bal,
       lead(trade_date) over (partition by ticker order by trade_date) nxt
     from (select ticker, trade_date, sum(signed) s from t group by 1, 2) z),
  g as (select g::date dd, p.ticker, p.label, p.d, p.prev, p.amt,
       -- the payout day's balance without the payout itself
       greatest(0, coalesce(r.bal, 0) - case when g::date = p.d then p.amt else 0 end) w
     from pay p cross join lateral generate_series(p.prev + 1, p.d::timestamp, interval '1 day') g
     left join run r on r.ticker = p.ticker and r.trade_date <= g::date and (r.nxt is null or g::date < r.nxt)),
  s as (select g.*, sum(w) over (partition by ticker, d) tw from g)
  select dd, ticker, label, d, prev, amt,
    case when tw > 0 then amt * w / tw else amt / greatest(1, d - prev) end
  from s;
$$;
