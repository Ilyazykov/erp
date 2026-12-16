-- A trip whose cash spending isn't all recorded (16.12.2026): Georgia in Aug 2022, paid mostly in
-- cash, only some of it written down. The Trips tab shows its sum as a floor ("$953+").
alter table public.trips add column spend_partial boolean not null default false;
