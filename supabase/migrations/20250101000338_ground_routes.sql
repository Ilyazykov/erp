-- The ways on the ground along the roads and the rails (16.12.2026): the globe's Routes drew a bus or
-- a train as a straight line, over the sea at times (Saint Petersburg - Helsinki). The page asks a
-- router for each way once (a train OpenRailRouting, a road or a train it found none for OSRM) and
-- keeps it here: key = the kind and the ends (and the points it runs through), path = an encoded
-- polyline (precision 5), null where none was found (the straight line drawn); js/app/trips.js.
create table public.ground_routes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key text not null,
  path text,
  km double precision,
  source text,
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.ground_routes enable row level security;
create policy "own ground routes" on public.ground_routes
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
