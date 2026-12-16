-- A city's own transport (16.12.2026): in the "By city" mode a city showed its trip's (Madrid by
-- plane, though only buses went there). Null: a trip's only city shows the trip's, others none.
alter table public.trip_cities add column transport text[]
  check (transport <@ array['plane', 'train', 'bus', 'ship', 'boat', 'walk', 'car']);
