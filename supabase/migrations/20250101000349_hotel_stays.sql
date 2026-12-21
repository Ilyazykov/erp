-- The hotels booked (21.12.2026), from the booking sites' mails: where, which nights, for how much. As a
-- ticket has its travel_legs, a hotel's payment is its stay's trip's, not the next trip's after the day it
-- was paid (Paris's hotels, paid on 29.09.2026, counted as Athens's).
-- trip_id: set by hand; none -- the trip in the hotel's country over its nights (js/app/trips.js), if any.
-- cancelled_at: cancelled or not come to, and charged all the same; the free cancellations aren't kept.
create table public.hotel_stays (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source text not null,
  source_id text not null,
  name text not null,
  city text,
  country text check (country ~ '^[A-Z]{2}$'),
  address text,
  check_in date not null,
  check_out date not null,
  price numeric,
  currency text,
  guest text,
  booked_at timestamptz,
  cancelled_at timestamptz,
  trip_id bigint references public.trips(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, source, source_id),
  check (check_out > check_in),
  check ((price is null) = (currency is null))
);
create index hotel_stays_trip on public.hotel_stays (trip_id);
alter table public.hotel_stays enable row level security;
create policy "own hotel stays" on public.hotel_stays
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Which operations paid for a stay (as travel_leg_payments, migration ...332: by the operation's stable key,
-- no foreign key -- a statement loaded again may delete and re-add its rows)
create table public.hotel_stay_payments (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  stay_id bigint not null references public.hotel_stays(id) on delete cascade,
  tx_source text not null,
  tx_external_id text not null,
  kind text not null default 'payment' check (kind in ('payment', 'refund')),
  note text,
  created_at timestamptz not null default now(),
  unique (stay_id, tx_source, tx_external_id)
);
create index hotel_stay_payments_tx on public.hotel_stay_payments (user_id, tx_source, tx_external_id);
alter table public.hotel_stay_payments enable row level security;
create policy "own hotel stay payments" on public.hotel_stay_payments
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
