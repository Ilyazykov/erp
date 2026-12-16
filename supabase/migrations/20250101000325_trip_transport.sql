-- How one got to a trip and about it (16.12.2026): plane, train, bus, ship (a ferry),
-- boat, walk (on foot over the border); from the travel app's list. The Trips tab shows them by the dates and edits them.
alter table public.trips add column transport text[] not null default '{}'
  check (transport <@ array['plane', 'train', 'bus', 'ship', 'boat', 'walk']);
