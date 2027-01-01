-- Keep the city intact and separate airport shops in price comparisons.
alter table public.places add column airport_iata text references public.airports(iata);

create or replace view public.product_prices with (security_invoker = true) as
with service as materialized (
  select i.receipt_id,
         sum(i.line_total) filter (where i.name_en ~* '^service charge')
           / nullif(sum(i.line_total) filter (where i.name_en is null or i.name_en !~* '^(service charge|tip$|[cs]gst$|vat|rounding)'), 0) as share
  from public.receipt_items i
  group by i.receipt_id
  having bool_or(i.name_en ~* '^service charge')
)
select public.product_root(i.product_id) as product_id,
       i.user_id,
       r.purchased_on as day,
       coalesce(r.place_id, b.place_id) as place_id,
       r.chain,
       r.currency,
       i.qty,
       i.unit,
       i.unit_price_list,
       coalesce(i.unit_price_paid, i.line_total / i.qty) as unit_price_paid,
       coalesce(i.unit_price_paid, i.line_total / i.qty) * (1 + coalesce(sv.share, 0)) * public.usd_per_unit_on(r.currency, r.purchased_on) as unit_price_usd,
       i.id as item_id,
       r.id as receipt_id,
       coalesce(pl.country, r.country) as country,
       coalesce(pl.city, r.city) as city,
       coalesce(nullif(pl.chain, ''),
                nullif(r.venue, ''),
                nullif(r.chain, ''),
                (select r2.chain from public.receipts r2
                 left join public.bank_transactions b2 on b2.user_id = r2.user_id and b2.external_source = r2.tx_source and b2.external_id = r2.tx_external_id
                 where r2.user_id = r.user_id and r2.superseded_by is null and nullif(r2.chain, '') is not null
                   and coalesce(r2.place_id, b2.place_id) = coalesce(r.place_id, b.place_id)
                 group by r2.chain order by count(*) desc, r2.chain limit 1),
                nullif(r.store_printed, ''), pl.name) as store,
       coalesce(i.unit_price_paid, i.line_total / i.qty) * coalesce(sv.share, 0) as service_per_unit,
       pl.airport_iata
from public.receipt_items i
join public.receipts r on r.id = i.receipt_id and r.superseded_by is null
left join public.bank_transactions b on b.user_id = r.user_id and b.external_source = r.tx_source and b.external_id = r.tx_external_id
left join public.places pl on pl.id = coalesce(r.place_id, b.place_id)
left join service sv on sv.receipt_id = i.receipt_id
  and (i.name_en is null or i.name_en !~* '^(service charge|tip$|[cs]gst$|vat|rounding)')
where i.product_id is not null;

create or replace view public.product_price_compare with (security_invoker = true) as
select product_id, user_id, country, city, store, count(*) as purchases,
       min(unit_price_usd) as min_usd, max(unit_price_usd) as max_usd,
       (array_agg(unit_price_usd order by day desc, item_id desc))[1] as last_usd,
       max(day) as last_day, airport_iata
from public.product_prices
group by product_id, user_id, country, city, store, airport_iata;
