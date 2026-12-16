-- The trips' signals (migration ...323) with the merchant's country code a card statement
-- writes into the description ("MIX MARKT 3808 MNE BUDVA", "KONZUM BIH SARAJEVO",
-- "SRB-Novi Sad"): the years before places, cut into countries by them (16.12.2026).
-- codes: every capital three-letter word before a name or at the end ("SUNNY ISL BCH USA"),
-- the last one counts; the Trips tab keeps the country
-- codes among them (js/app/trips.js, MP_TRIP_ISO3); "VIET NAM" is no Namibia. Online
-- payments say where the firm is, not where one was: left out.
create or replace view public.trip_signals
with (security_invoker = true) as
select e.user_id, e.day, e.category like 'Travel %' as travel, e.currency, p.country, c.codes
from public.expenses e
left join public.bank_transactions b
  on b.user_id = e.user_id and b.external_source = e.external_source and b.external_id = e.external_id
left join public.places p on p.id = b.place_id
left join lateral (
  select array_agg(m[1]) as codes
  from regexp_matches(e.description, '(?:^|[ (])(?<!VIET )([A-Z]{3})(?=[- ]+[A-Z]|$)', 'g') m
  where e.description !~* 'internet|www\.|\.com'
) c on true
where e.counted and not e.extrapolated
  and (e.category like 'Travel %' or p.country is not null or c.codes is not null);
