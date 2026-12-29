-- Who drove a taxi and in what (29.12.2026, the user): the driver's name, the car, its number plate, as the app's
-- screenshot gives them. Bolt and Uber show the name alone (their e-mailed receipts too), Wheely all three.
-- Until now they stood at the end of source ("; driver=...; car=...; plate=..."), written there before these
-- columns were: moved out of it. The values themselves are not in git.
alter table public.ride_legs
  add column if not exists driver text,
  add column if not exists car text,
  add column if not exists plate text;

update public.ride_legs set
  driver = substring(source from '; driver=([^;]+)'),
  car = substring(source from '; car=([^;]+)'),
  plate = substring(source from '; plate=([^;]+)'),
  source = regexp_replace(source, '; driver=.*$', '')
where source ~ '; driver=';
