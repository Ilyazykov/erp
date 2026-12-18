-- The airports' cities as the trips name them (18.12.2026): the city the airport serves, not its
-- district and county ("London, Essex" for Stansted, "Pendik, Istanbul" for Sabiha Gokcen).
update public.airports set city = 'London' where iata in ('STN', 'LTN');
update public.airports set city = 'Istanbul' where iata = 'SAW';
update public.airports set city = 'Paris' where iata = 'ORY';
update public.airports set city = 'Edinburgh' where iata = 'EDI';
update public.airports set city = 'Bali' where iata = 'DPS';
