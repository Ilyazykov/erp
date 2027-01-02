-- Advertised prices are not transactions. Keep product_prices purchase-only for receipt entry.
create table public.product_price_observations (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  product_id bigint not null references public.products(id),
  place_id bigint not null references public.places(id),
  day date not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  price numeric not null check (price > 0 and price < 'Infinity'::numeric),
  unit text not null check (unit in ('pcs','kg','l')),
  source text not null check (source in ('shelf','menu')),
  is_from boolean not null default false,
  details text,
  unique(user_id, product_id, place_id, day, currency, unit, source)
);
alter table public.product_price_observations enable row level security;
revoke all on public.product_price_observations from public, anon, authenticated;
create policy "read own observations" on public.product_price_observations
  for select to authenticated using ((select auth.uid()) = user_id);
grant select on public.product_price_observations to authenticated;

create view public.product_price_history with (security_invoker = true) as
select product_id, user_id, day, place_id, currency, qty, unit, unit_price_paid as price,
       unit_price_usd, item_id, country, city, store, service_per_unit, airport_iata,
       'receipt'::text as source, false as is_from, null::text as details
from public.product_prices
union all
select public.product_root(o.product_id), o.user_id, o.day, o.place_id, o.currency, null::numeric, o.unit, o.price,
       o.price * public.usd_per_unit_on(o.currency,o.day), -o.id, p.country, p.city,
       coalesce(nullif(p.chain,''),p.name), 0::numeric, p.airport_iata, o.source, o.is_from, o.details
from public.product_price_observations o join public.places p on p.id=o.place_id and p.user_id=o.user_id;

create view public.product_price_history_compare with (security_invoker = true) as
select product_id,user_id,country,city,store,airport_iata,
       count(*) filter (where source='receipt') as purchases,
       min(unit_price_usd) as min_usd,max(unit_price_usd) as max_usd,
       (array_agg(unit_price_usd order by day desc,item_id desc))[1] as last_usd,
       max(day) as last_day, bool_or(is_from) as has_from
from public.product_price_history
group by product_id,user_id,country,city,store,airport_iata;
revoke all on public.product_price_history, public.product_price_history_compare from public, anon, authenticated;
grant select on public.product_price_history, public.product_price_history_compare to authenticated;
