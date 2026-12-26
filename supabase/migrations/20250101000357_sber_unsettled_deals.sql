-- Sber's deals settle the next workday, their money leaves with that day's report (26.12.2026, the user): deals of
-- 24.12 stood in the holdings while the 1 611 RUB and 10.86 CNY paid for them were still in the cash. And in the
-- history each deal's day had both: on 30.11.2026 the ИИС's bonds and the 120 145.50 RUB they were bought with.
-- settle_plan: the report's own "Дата расчетов" (import-sber-broker). sber_unsettled_deals, on every rebuild of the
-- estimates (_shared/estimates.ts):
--   - a deal whose settlement the agreement's reports reach: settle_date = that day, as T-Bank's (migration ...035),
--     so the position and its money move together;
--   - one they don't reach yet: no settle_date (it's held from the deal's day) and returned, for a temporary
--     "ESTIMATED" row of its money on the deal's day -- gone once a report reaches the settlement.
-- Deals loaded before settle_plan: the day of their "Сделка от <day>" money, if it's one day (T+0 and T+1 deals of one
-- day aren't told apart: those stay on the deal's day); with no money yet at the reports' end, the next weekday.
alter table public.trades add column if not exists settle_plan date;

create or replace function public.sber_unsettled_deals(p_user uuid)
returns table (agreement text, deal_id text, day date, settles date, ticker text, side text, currency text, amount numeric)
language plpgsql security definer set search_path = public as $$
begin
  drop table if exists sber_deals;
  create temp table sber_deals on commit drop as
  with ends as (
    select split_part(b.external_source, ':', 2) as agr, max(substring(b.note from '\.\.(\d{4}-\d{2}-\d{2})$')::date) as last_day
    from bank_transactions b
    where b.user_id = p_user and b.external_source like 'sber_broker_html:%' and b.synthetic_kind = 'balance_snapshot'
    group by 1
  ), paid as (
    select split_part(b.external_source, ':', 2) as agr, b.currency as ccy,
           to_date(substring(b.description from '^Сделка от (\d{2}\.\d{2}\.\d{4})$'), 'DD.MM.YYYY') as deal_day,
           min(b.tx_date::date) as first_day, max(b.tx_date::date) as last_day
    from bank_transactions b
    where b.user_id = p_user and b.external_source like 'sber_broker_html:%' and b.description ~ '^Сделка от \d{2}\.\d{2}\.\d{4}$'
    group by 1, 2, 3
  )
  select t.id, e.agr, e.last_day,
         coalesce(t.settle_plan,
                  case when p.first_day = p.last_day then p.first_day end,
                  case when p.first_day is null and t.trade_date >= e.last_day
                    then t.trade_date + case extract(isodow from t.trade_date)::int when 5 then 3 when 6 then 2 else 1 end end) as due
  from trades t
  join ends e on e.agr = split_part(t.external_id, ':', 1)
  left join paid p on p.agr = e.agr and p.ccy = t.currency and p.deal_day = t.trade_date
  where t.user_id = p_user and t.external_source = 'sber_broker_html' and t.side in ('buy', 'sell')
    and split_part(t.external_id, ':', 2) = 'deal';

  update trades t set settle_date = case when d.due <= d.last_day then d.due end
  from sber_deals d
  where t.id = d.id and t.settle_date is distinct from case when d.due <= d.last_day then d.due end;

  -- a bond's price is in % of a 1000 nominal (import-sber-broker), its accrued interest paid with it
  return query
  select d.agr, t.external_id, t.trade_date, d.due, t.ticker, t.side, t.currency,
         round((case when t.side = 'buy' then -1 else 1 end)
               * (t.quantity * t.price * case when t.ticker ~ '^(RU|SU)\d' then 10 else 1 end + coalesce(t.nkd, 0))
               - coalesce(t.fee_tax, 0), 2)
  from sber_deals d
  join trades t on t.id = d.id
  where d.due > d.last_day
  order by t.trade_date, t.external_id;
end $$;
revoke all on function public.sber_unsettled_deals(uuid) from public, anon, authenticated;
grant execute on function public.sber_unsettled_deals(uuid) to service_role;

-- the deals so far
select count(*) from (select distinct user_id from public.trades where external_source = 'sber_broker_html') u
cross join lateral public.sber_unsettled_deals(u.user_id);
