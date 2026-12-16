-- Coaches next to planes and trains (OnniBus Turku - Helsinki, 2015), and ferries for
-- the sea crossings the trips list has (Helsinki - Tallinn, Stockholm): like a train,
-- a bus or ferry leg names its ends in from_place / to_place.
alter table public.travel_legs drop constraint travel_legs_mode_check;
alter table public.travel_legs add constraint travel_legs_mode_check
  check (mode in ('plane', 'train', 'bus', 'ferry'));
alter table public.travel_legs drop constraint travel_legs_ends;
alter table public.travel_legs add constraint travel_legs_ends check (
  (mode = 'plane' and from_iata is not null and to_iata is not null)
  or (mode <> 'plane' and from_place is not null and to_place is not null)
);
