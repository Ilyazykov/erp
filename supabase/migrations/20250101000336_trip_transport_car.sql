-- By car too (16.12.2026): Yaroslavl 2016, Rostov Veliky 2020.
alter table public.trips drop constraint trips_transport_check;
alter table public.trips add constraint trips_transport_check
  check (transport <@ array['plane', 'train', 'bus', 'ship', 'boat', 'walk', 'car']);
