-- Extend the existing restricted balances without creating bank accounts.
alter table public.transit_cards
  add column kind text not null default 'transit' check (kind in ('transit','mobile')),
  add column opening_day date;
alter table public.transit_card_entries add column occurred_at timestamptz;

create or replace view public.transit_card_ledger with (security_invoker = true) as
select c.user_id, c.id card_id, c.name, c.currency, c.opening_balance,
       e.id, e.day, e.seq, e.description, e.amount,
       c.opening_balance + coalesce(sum(e.amount) over
         (partition by c.id order by e.day, e.seq), 0) balance,
       c.kind, c.opening_day
from public.transit_cards c left join public.transit_card_entries e
  on (e.user_id, e.card_id) = (c.user_id, c.id);

-- Top-ups increase the balance. Only services and fares enter spending.
create or replace function public.refresh_transit_expenses(p_user uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('transit:' || p_user::text, 0));
  delete from public.expenses where user_id = p_user and external_source in ('transit_card','mobile_balance');
  insert into public.expenses
    (user_id, day, paid_day, account, external_source, external_id, description,
     amount, currency, usd, category, counted, extrapolated, note, paid_at)
  select e.user_id, e.day, e.day, c.name,
         case when c.kind = 'mobile' then 'mobile_balance' else 'transit_card' end,
         e.id::text, e.description, -e.amount, c.currency, -e.amount * public.usd_per_unit_on(c.currency, e.day),
         case when c.kind = 'mobile' and e.category = 'Public transport' then 'Phone & internet' else e.category end,
         true, false, e.note, coalesce(e.occurred_at, e.day::timestamp at time zone 'UTC')
  from public.transit_card_entries e join public.transit_cards c
    on (c.user_id, c.id) = (e.user_id, e.card_id)
  where e.user_id = p_user and e.amount < 0
  order by e.day, e.seq, e.id;
$$;
revoke all on function public.refresh_transit_expenses(uuid) from public, anon, authenticated;
