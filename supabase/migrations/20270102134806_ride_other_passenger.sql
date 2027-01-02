-- Paying for a ride does not imply travelling on it.
alter table public.ride_legs add column for_other_passenger boolean not null default false;
