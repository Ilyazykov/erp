-- How a ride was made, leg by leg (21.12.2026): one payment for the metro and the bus after it (Rustaveli -
-- Samgori, then the 337 to Tbilisi's airport). A row's place and delivery place hold its two ends only.
-- A leg: what one rode, its line, the stops passed ([{name, lat, lng}], the first and the last its ends) and
-- the way as an encoded polyline (precision 5, as ground_routes); the Expenses tab's Place column lists the
-- legs and opens them on a map (js/app/rides.js). Not travel_legs: those are tickets, which the trips and the
-- globe are worked out from. Times as the statements' (the local clock, kept as UTC); approx: worked out.
create table public.ride_legs (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tx_source text not null,
  tx_external_id text not null,
  seq smallint not null,
  mode text not null check (mode in ('metro', 'bus', 'tram', 'train', 'ferry', 'taxi', 'car', 'walk')),
  line text,
  stops jsonb not null check (jsonb_typeof(stops) = 'array' and jsonb_array_length(stops) >= 2),
  path text,
  departs_at timestamptz,
  departs_approx boolean not null default false,
  arrives_at timestamptz,
  arrives_approx boolean not null default false,
  source text,
  created_at timestamptz not null default now(),
  unique (user_id, tx_source, tx_external_id, seq)
);
alter table public.ride_legs enable row level security;
create policy "own ride legs" on public.ride_legs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
