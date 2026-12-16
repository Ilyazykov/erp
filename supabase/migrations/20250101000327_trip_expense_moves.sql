-- An expense put in a trip by hand (16.12.2026): the Trips tab gives each expense to a trip by
-- its rules (js/app/trips.js, mpTripsSpend); a row here overrides them -- the gifts from Heathrow
-- on 7 Jan into the London trip of 26 Dec. trip_id null: in no trip.
create table public.trip_expense_moves (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  external_source text not null,
  external_id text not null,
  trip_id bigint references public.trips(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, external_source, external_id)
);
alter table public.trip_expense_moves enable row level security;
create policy "own trip expense moves" on public.trip_expense_moves
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
