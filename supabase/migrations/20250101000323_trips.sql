-- Trips: a country (or a life period's place) and its dates, for the Trips tab --
-- what each trip cost, by day and by category (16.12.2026).
--
-- The tab finds the trips itself from the spending (js/app/trips.js, mpTripsFind:
-- the days with Travel * categories, the places abroad) and keeps them here;
-- the rows are personal (where one went) and go in from the app's side.
-- found: the tab put it in; edited: changed by hand -- the tab no longer moves
-- its dates; hidden: taken off the list by hand -- the tab doesn't find it again.
create table public.trips (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,        -- 'United Kingdom', 'Sarajevo, Belgrade'
  country text,               -- ISO 3166 alpha-2 ('GB'); null: several or not known
  start_day date not null,
  end_day date not null,
  note text,
  found boolean not null default false,
  edited boolean not null default false,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  check (end_day >= start_day)
);
alter table public.trips enable row level security;
create policy "own trips" on public.trips
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create index trips_user_day on public.trips (user_id, start_day);

-- What the tab finds the trips by: each counted expense that is a Travel *
-- category (bought on a trip) or has a place with a country.
create or replace view public.trip_signals
with (security_invoker = true) as
select e.user_id, e.day, e.category like 'Travel %' as travel, e.currency, p.country
from public.expenses e
left join public.bank_transactions b
  on b.user_id = e.user_id and b.external_source = e.external_source and b.external_id = e.external_id
left join public.places p on p.id = b.place_id
where e.counted and not e.extrapolated
  and (e.category like 'Travel %' or p.country is not null);
