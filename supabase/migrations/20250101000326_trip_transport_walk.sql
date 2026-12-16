-- On foot too (16.12.2026): over the border to the Vatican, to Northern Cyprus.
alter table public.trips drop constraint trips_transport_check;
alter table public.trips add constraint trips_transport_check
  check (transport <@ array['plane', 'train', 'bus', 'ship', 'boat', 'walk']);
