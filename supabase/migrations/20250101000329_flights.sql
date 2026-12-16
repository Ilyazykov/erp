-- Flights (16.12.2026): every flight from the user's flight-log export (statements/travel/
-- flights_export_*.csv, not in git), one row each; the rows themselves are put in by hand after
-- this deploys. airports: the reference for the IATA codes they use (OurAirports; TXL, closed in
-- 2020, by hand), so a flight has a city, a country and a point on the globe.
create table public.airports (
  iata text primary key,
  name text not null,
  city text,
  country text not null,          -- ISO 3166-1 alpha-2
  lat double precision not null,
  lon double precision not null
);
alter table public.airports enable row level security;
create policy "airports are readable" on public.airports for select using (true);

create table public.flights (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source text not null,           -- where the row came from: 'flight_export'
  source_id text,                 -- the row's id there
  day date not null,
  from_iata text not null references public.airports(iata),
  to_iata text not null references public.airports(iata),
  miles integer,
  airline text,
  flight_number text,
  aircraft text,
  aircraft_reg text,
  class text,                     -- as the export writes it: E economy, B business
  reason text,                    -- L leisure, B business
  seat_type text,                 -- W window, A aisle, M middle
  seat text,
  trip_id bigint references public.trips(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, source, source_id)
);
create index flights_user_day on public.flights (user_id, day);
alter table public.flights enable row level security;
create policy "own flights" on public.flights
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

insert into public.airports (iata, name, city, country, lat, lon) values
('ADB', 'Adnan Menderes International Airport', 'Gaziemir', 'TR', 38.2924, 27.157),
('AER', 'Sochi International Airport', 'Sochi', 'RU', 43.4499, 39.9566),
('AGR', 'Agra Airport / Agra Air Force Station', 'Agra', 'IN', 27.158, 77.961),
('ALA', 'Almaty International Airport', 'Almaty', 'KZ', 43.3543, 77.0428),
('AMM', 'Queen Alia International Airport', 'Amman', 'JO', 31.7226, 35.9932),
('AQJ', 'King Hussein International Airport', 'Aqaba', 'JO', 29.6116, 35.0181),
('ARN', 'Stockholm-Arlanda Airport', 'Stockholm', 'SE', 59.6485, 17.9288),
('ASR', 'Kayseri Erkilet International Airport', 'Kayseri', 'TR', 38.7704, 35.4954),
('ATH', 'Athens Eleftherios Venizelos International Airport', 'Spata-Artemida', 'GR', 37.9364, 23.9445),
('AUH', 'Zayed International Airport', 'Abu Dhabi', 'AE', 24.441, 54.6492),
('AYT', 'Antalya International Airport', 'Antalya', 'TR', 36.8987, 30.8005),
('BCN', 'Josep Tarradellas Barcelona-El Prat Airport', 'Barcelona', 'ES', 41.2971, 2.0785),
('BEG', 'Belgrade Nikola Tesla Airport', 'Belgrade', 'RS', 44.8184, 20.3091),
('BOM', 'Chhatrapati Shivaji Maharaj International Airport', 'Mumbai', 'IN', 19.0887, 72.8679),
('BSZ', 'Manas International Airport', 'Bishkek', 'KG', 43.0613, 74.4776),
('BTS', 'M. R. Štefánik Airport', 'Bratislava', 'SK', 48.1702, 17.2127),
('BUD', 'Budapest Liszt Ferenc International Airport', 'Budapest', 'HU', 47.4302, 19.2624),
('BUS', 'Alexander Kartveli Batumi International Airport', 'Batumi', 'GE', 41.6094, 41.6003),
('CAI', 'Cairo International Airport', 'Cairo', 'EG', 30.1115, 31.3967),
('CCU', 'Netaji Subhash Chandra Bose International Airport', 'Kolkata', 'IN', 22.654, 88.4476),
('CIT', 'Shymkent International Airport', 'Shymkent', 'KZ', 42.365, 69.4756),
('DEL', 'Indira Gandhi International Airport', 'New Delhi', 'IN', 28.5556, 77.0952),
('DME', 'Domodedovo International Airport', 'Moscow', 'RU', 55.4088, 37.9063),
('DMK', 'Don Mueang International Airport', 'Bangkok', 'TH', 13.9126, 100.607),
('DPS', 'Denpasar I Gusti Ngurah Rai International Airport', 'Kuta, Badung', 'ID', -8.7484, 115.1671),
('DYU', 'Dushanbe International Airport', 'Dushanbe', 'TJ', 38.5437, 68.823),
('EDI', 'Edinburgh Airport', 'Ingliston, Edinburgh', 'GB', 55.9501, -3.3723),
('ESB', 'Esenboğa International Airport', 'Ankara', 'TR', 40.1281, 32.9951),
('EVN', 'Zvartnots International Airport', 'Yerevan', 'AM', 40.1489, 44.3979),
('FCO', 'Rome–Fiumicino Leonardo da Vinci International Airport', 'Rome', 'IT', 41.8045, 12.252),
('FLL', 'Fort Lauderdale Hollywood International Airport', 'Fort Lauderdale', 'US', 26.0726, -80.1527),
('GMP', 'Seoul Gimpo International Airport', 'Seoul', 'KR', 37.5583, 126.791),
('GOJ', 'Nizhny Novgorod / Strigino International Airport', 'Nizhny Novgorod', 'RU', 56.2274, 43.7852),
('GRV', 'Akhmat Kadyrov Grozny International Airport', 'Grozny', 'RU', 43.3881, 45.6998),
('GSV', 'Gagarin International Airport', 'Saratov', 'RU', 51.7128, 46.1711),
('GVA', 'Geneva International Airport', 'Geneva', 'CH', 46.2381, 6.109),
('GYD', 'Heydar Aliyev International Airport', 'Baku', 'AZ', 40.4728, 50.0509),
('HEL', 'Helsinki Vantaa Airport', 'Helsinki (Vantaa)', 'FI', 60.3184, 24.9633),
('HKG', 'Hong Kong International Airport', 'Hong Kong', 'HK', 22.3118, 113.9149),
('HKT', 'Phuket International Airport', 'Phuket', 'TH', 8.1133, 98.3174),
('IAH', 'George Bush Intercontinental Airport', 'Houston', 'US', 29.9844, -95.3414),
('ICN', 'Incheon International Airport', 'Seoul', 'KR', 37.4691, 126.451),
('INI', 'Niš Constantine the Great Airport', 'Niš', 'RS', 43.3365, 21.8562),
('IST', 'İstanbul Airport', 'Istanbul', 'TR', 41.2749, 28.7321),
('JAI', 'Jaipur International Airport', 'Jaipur', 'IN', 26.8242, 75.8122),
('JFK', 'John F. Kennedy International Airport', 'New York', 'US', 40.6394, -73.7793),
('KGD', 'Khrabrovo Airport', 'Kaliningrad', 'RU', 54.8916, 20.5986),
('KRR', 'Krasnodar Pashkovsky International Airport', 'Krasnodar', 'RU', 45.0345, 39.1742),
('KUL', 'Kuala Lumpur International Airport', 'Sepang', 'MY', 2.7456, 101.71),
('KUT', 'David the Builder Kutaisi International Airport', 'Kopitnari', 'GE', 42.1774, 42.4854),
('LAS', 'Harry Reid International Airport', 'Las Vegas', 'US', 36.0834, -115.1518),
('LAX', 'Los Angeles International Airport', 'Los Angeles', 'US', 33.9425, -118.408),
('LCA', 'Larnaca International Airport', 'Larnaca', 'CY', 34.8751, 33.6249),
('LED', 'Pulkovo Airport', 'St. Petersburg', 'RU', 59.8003, 30.2625),
('LGW', 'London Gatwick Airport', 'London', 'GB', 51.1487, -0.1857),
('LHR', 'London Heathrow Airport', 'London', 'GB', 51.4707, -0.4599),
('LTN', 'London Luton Airport', 'Luton, Luton', 'GB', 51.8747, -0.3683),
('MCX', 'Makhachkala Uytash International Airport', 'Makhachkala', 'RU', 42.8168, 47.6523),
('MFM', 'Macau International Airport', 'Nossa Senhora do Carmo', 'MO', 22.1496, 113.592),
('MIA', 'Miami International Airport', 'Miami', 'US', 25.796, -80.2898),
('MNL', 'Ninoy Aquino International Airport', 'Manila (Pasay)', 'PH', 14.5086, 121.02),
('MSQ', 'Minsk National Airport', 'Minsk', 'BY', 53.8881, 28.04),
('MUC', 'Munich Airport', 'Munich', 'DE', 48.3538, 11.7861),
('NAV', 'Nevşehir Kapadokya Airport', 'Nevşehir', 'TR', 38.7719, 34.5345),
('NQZ', 'Nursultan Nazarbayev International Airport', 'Astana', 'KZ', 51.027, 71.4671),
('ORD', 'Chicago O''Hare International Airport', 'Chicago', 'US', 41.9786, -87.9048),
('ORY', 'Paris-Orly Airport', 'Paris (Orly, Val-de-Marne)', 'FR', 48.7295, 2.359),
('PEK', 'Beijing Capital International Airport', 'Beijing', 'CN', 40.0773, 116.5967),
('PRG', 'Václav Havel Airport Prague', 'Prague', 'CZ', 50.1009, 14.2599),
('PVG', 'Shanghai Pudong International Airport', 'Shanghai (Pudong)', 'CN', 31.1434, 121.805),
('ROV', 'Platov International Airport', 'Rostov-on-Don', 'RU', 47.4939, 39.9247),
('SAI', 'Siem Reap-Angkor International Airport', 'Siem Reap', 'KH', 13.3697, 104.2238),
('SAW', 'Istanbul Sabiha Gökçen International Airport', 'Pendik, Istanbul', 'TR', 40.8986, 29.3092),
('SFO', 'San Francisco International Airport', 'San Francisco', 'US', 37.6198, -122.3748),
('SGN', 'Tan Son Nhat International Airport', 'Ho Chi Minh City', 'VN', 10.8188, 106.652),
('SIN', 'Singapore Changi Airport', 'Singapore', 'SG', 1.3502, 103.994),
('SJJ', 'Sarajevo International Airport', 'Sarajevo', 'BA', 43.8246, 18.3315),
('SKD', 'Samarkand International Airport', 'Samarkand', 'UZ', 39.7018, 66.9815),
('SKP', 'Skopje International Airport', 'Ilinden', 'MK', 41.9581, 21.6226),
('STN', 'London Stansted Airport', 'London, Essex', 'GB', 51.885, 0.235),
('SVO', 'Sheremetyevo International Airport', 'Moscow', 'RU', 55.9775, 37.3867),
('SVX', 'Koltsovo Airport', 'Yekaterinburg', 'RU', 56.7431, 60.8027),
('TAS', 'Tashkent International Airport', 'Tashkent', 'UZ', 41.2579, 69.2812),
('TBS', 'Tbilisi International Airport', 'Tbilisi', 'GE', 41.6692, 44.9547),
('TGD', 'Podgorica Airport / Podgorica Golubovci Airbase', 'Podgorica', 'ME', 42.3594, 19.2519),
('TIA', 'Tirana International Airport Mother Teresa', 'Rinas', 'AL', 41.4147, 19.7206),
('TLV', 'Ben Gurion International Airport', 'Tel Aviv', 'IL', 32.0114, 34.8867),
('TXL', 'Berlin Tegel Airport', 'Berlin', 'DE', 52.5597, 13.2877),
('VKO', 'Vnukovo International Airport', 'Moscow', 'RU', 55.5915, 37.2615),
('VVO', 'Vladivostok International Airport', 'Artyom', 'RU', 43.3963, 132.1482),
('ZRH', 'Zürich Airport', 'Zurich', 'CH', 47.4581, 8.5481);
