-- A trip's cities (16.12.2026): the Trips tab's "By city" mode shows a trip as its cities, each with
-- its days and expenses, and the globe their dots (js/app/trips.js). Filled from the flights' and
-- trains' ends and the expenses' places; a guess noted UNSURE. A trip with none shows as one row.
create table public.trip_cities (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  trip_id bigint not null references public.trips(id) on delete cascade,
  city text not null,
  country text,
  lat double precision,
  lng double precision,
  start_day date not null,
  end_day date not null,
  note text,
  created_at timestamptz not null default now(),
  constraint trip_cities_days check (end_day >= start_day)
);
create index trip_cities_trip on public.trip_cities (user_id, trip_id, start_day);
alter table public.trip_cities enable row level security;
create policy "own trip cities" on public.trip_cities
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
