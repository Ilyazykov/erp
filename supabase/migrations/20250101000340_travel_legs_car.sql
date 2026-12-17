-- A lift by car among the tickets (17.12.2026): BlaBlaCar, Ivanovo - Nizhny Novgorod, Apr 2016.
alter table public.travel_legs drop constraint travel_legs_mode_check;
alter table public.travel_legs add constraint travel_legs_mode_check
  check (mode in ('plane', 'train', 'bus', 'ferry', 'car'));
