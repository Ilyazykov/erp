-- The globe shared by a link (16.12.2026): share.html?t=<token> shows the trips' globe -- the cities,
-- the routes, the countries lived in -- to anyone with the link, signed in or not, and nothing of the
-- money: no expenses, no sums, no notes. The owner makes the link in the Trips tab (globe_shares,
-- one token) and takes it back by deleting it; shared_globe(token) is all the link can read.
create table public.globe_shares (
  token uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.globe_shares enable row level security;
create policy "own globe shares" on public.globe_shares
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- what the shared globe draws, for one token (null: no such link): the trips shown (no notes), their
-- cities (no notes), where one lived when (the place only, not with whom), the tickets' ends (another
-- passenger's ticket only marked as such, no name), the airports they use, the ways kept on the ground
create or replace function public.shared_globe(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with u as (select user_id from public.globe_shares where token = p_token),
  t as (select id, title, country, start_day, end_day, transport from public.trips
        where user_id = (select user_id from u) and not hidden),
  l as (select day, mode, from_iata, to_iata, from_place, to_place, trip_id, passenger is not null as other
        from public.travel_legs where user_id = (select user_id from u))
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
revoke all on function public.shared_globe(uuid) from public;
grant execute on function public.shared_globe(uuid) to anon, authenticated;
