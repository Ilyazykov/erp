-- What a merchant kept of a purchase handed back (28.12.2026, the user: the train ticket's 209.90 RUB) is a
-- category of its own, Mistakes, not Fees (migration ...351).
do $mig$
declare
  d text := pg_get_functiondef('public.refresh_expenses(uuid)'::regprocedure);
  a text := $a$k.kept * usd_per_unit_on(k.ccy, k.day), 'Fees', true$a$;
begin
  if position(replace(a, 'Fees', 'Mistakes') in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then
    raise exception 'refresh_expenses: step 3c not found exactly once';
  end if;
  execute replace(d, a, replace(a, 'Fees', 'Mistakes'));
end $mig$;

-- The shared globe (migration ...339) without the tickets handed back, as the Trips tab's.
create or replace function public.shared_globe(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with u as (select user_id from public.globe_shares where token = p_token),
  t as (select id, title, country, start_day, end_day, transport from public.trips
        where user_id = (select user_id from u) and not hidden),
  l as (select day, mode, from_iata, to_iata, from_place, to_place, trip_id, passenger is not null as other
        from public.travel_legs where user_id = (select user_id from u) and refunded_at is null)
  select case when not exists (select 1 from u) then null else jsonb_build_object(
    'trips', (select coalesce(jsonb_agg(to_jsonb(t) order by start_day, id), '[]'::jsonb) from t),
    'cities', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'trip_id', c.trip_id, 'city', c.city, 'country', c.country,
        'lat', c.lat, 'lng', c.lng, 'start_day', c.start_day, 'end_day', c.end_day, 'transport', c.transport) order by c.start_day, c.id), '[]'::jsonb)
      from public.trip_cities c where c.trip_id in (select id from t)),
    'periods', (select coalesce(jsonb_agg(jsonb_build_object('start_day', p.start_day, 'end_day', p.end_day, 'place', p.place) order by p.start_day), '[]'::jsonb)
      from public.life_periods p where p.user_id = (select user_id from u)),
    'legs', (select coalesce(jsonb_agg(to_jsonb(l) order by day), '[]'::jsonb) from l),
    'airports', (select coalesce(jsonb_agg(jsonb_build_object('iata', a.iata, 'city', a.city, 'country', a.country, 'lat', a.lat, 'lon', a.lon)), '[]'::jsonb)
      from public.airports a where a.iata in (select from_iata from l union select to_iata from l)),
    'routes', (select coalesce(jsonb_agg(jsonb_build_object('key', g.key, 'path', g.path, 'km', g.km, 'source', g.source)), '[]'::jsonb)
      from public.ground_routes g where g.user_id = (select user_id from u))
  ) end
$$;

select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.bank_transactions) q;
