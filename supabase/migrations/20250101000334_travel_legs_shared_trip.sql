-- A ticket that is two trips' by half: the Eurostar Paris - London is the way out of France and
-- into the UK. trip_id is one, shared_trip_id the other; the trips page splits its price between them.
alter table public.travel_legs
  add column shared_trip_id bigint references public.trips(id) on delete set null;
