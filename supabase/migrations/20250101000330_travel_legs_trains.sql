-- Train rides next to the flights (17.12.2026): the Russian Railways e-tickets in statements/travel
-- (order_blank_*.pdf, ЗЫКОВИМ_*.pdf, not in git) and the RZD Bonus emails about rides go in the same table, so it's every leg of a
-- journey, by plane or by train: flights becomes travel_legs. A train's ends are stations, not
-- airports (from_place, to_place); its times are on the ticket (departs_at, arrives_at, with the
-- offset it gives). A ticket bought for someone else (passenger) or handed back (refunded_at) is
-- kept: it was paid for. The rows themselves go in by hand after this deploys.
alter table public.flights rename to travel_legs;
alter table public.travel_legs rename column flight_number to number;
alter index public.flights_user_day rename to travel_legs_user_day;
alter policy "own flights" on public.travel_legs rename to "own travel legs";
alter table public.travel_legs
  alter column from_iata drop not null,
  alter column to_iata drop not null,
  add column mode text not null default 'plane' check (mode in ('plane', 'train')),
  add column from_place text,          -- a station: 'Нижний Новгород Московский'
  add column to_place text,
  add column departs_at timestamptz,   -- the ticket's local time with its offset
  add column arrives_at timestamptz,
  add column train_name text,          -- 'Нижегородец', 'Сапсан'
  add column car text,                 -- the coach
  add column car_type text,            -- 'плацкарт', 'купе', 'СВ', 'сидячий'
  add column car_class text,           -- the class code on the ticket: '3Э', '2К', '1Т'
  add column berth text,               -- 'нижнее', 'верхнее'
  add column passenger text,           -- null: the user; else who the ticket was bought for
  add column price numeric,
  add column currency text,
  add column points integer,           -- RZD Bonus points paid besides the price
  add column ticket_number text,
  add column km integer,              -- a train's distance, as RZD gives it
  add column train_type text,          -- 'скорый', 'скоростной'
  add column booked_at timestamptz,
  add column refunded_at timestamptz,  -- handed back: no ride
  add column refund_amount numeric;
alter table public.travel_legs add constraint travel_legs_ends check (
  (mode = 'plane' and from_iata is not null and to_iata is not null) or
  (mode = 'train' and from_place is not null and to_place is not null));
