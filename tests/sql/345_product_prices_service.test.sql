-- migration ...345: a bill's service charge goes into its dishes' prices, in proportion to them
create table receipts (id int, user_id int, place_id int, chain text, venue text, store_printed text, currency text, purchased_on date,
  country text, city text, tx_source text, tx_external_id text, superseded_by int);
create table receipt_items (id int generated always as identity, user_id int, receipt_id int, line_no int, name_en text, product_id bigint,
  qty numeric, unit text, unit_price_list numeric, unit_price_paid numeric, line_total numeric);
create table bank_transactions (user_id int, external_source text, external_id text, place_id int);
create table places (id int, chain text, name text, country text, city text);
create function usd_per_unit_on(c text, d date) returns numeric language sql as 'select 2.0';
create function product_root(p bigint) returns bigint language sql as 'select p';
\i supabase/migrations/20250101000345_product_prices_service.sql

insert into receipts (id, user_id, chain, currency, purchased_on) select g, 1, 'shop ' || g, 'GBP', '2026-12-19' from generate_series(1, 3) g;
insert into receipt_items (user_id, receipt_id, line_no, name_en, product_id, qty, unit, unit_price_paid, line_total) values
  -- Zima: 29.00 of food, 3.91 of service, a tip
  (1, 1, 1, 'Tea', 1, 1, 'pcs', 3.50, 3.50), (1, 1, 2, 'Borscht', 2, 1, 'pcs', 15.50, 15.50), (1, 1, 3, 'Blinis', 3, 1, 'pcs', 10, 10),
  (1, 1, 4, 'Service charge 13.5%', 4, 1, 'pcs', 3.91, 3.91), (1, 1, 5, 'Tip', 5, 1, 'pcs', 3.29, 3.29),
  -- a delivery's service fee and no service charge
  (1, 2, 1, 'Borscht', 6, 1, 'pcs', 10, 10), (1, 2, 2, 'Service fee', 7, 1, 'pcs', 2, 2),
  -- a shared bill: half of a 20.00 dish, the service of one's part; taxes take none of it
  (1, 3, 1, 'Pie', 8, 1, 'pcs', 20, 10), (1, 3, 2, 'Service charge 10%', 9, 1, 'pcs', 1, 1), (1, 3, 3, 'CGST', 10, 1, 'pcs', 0.5, 0.5);

select pg_temp.check((select round(service_per_unit, 2)::text from product_prices where product_id = 2) = '2.09', 'the borscht''s part of the service');
select pg_temp.check((select round(unit_price_usd, 2)::text from product_prices where product_id = 2) = '35.18', '... is in its dollar price');
select pg_temp.check((select unit_price_paid::text from product_prices where product_id = 2) = '15.50', '... not in the printed price');
select pg_temp.check((select round(sum(service_per_unit), 2)::text from product_prices where receipt_id = 1) = '3.91', 'the dishes take all of the service');
select pg_temp.check((select sum(service_per_unit)::int::text from product_prices where product_id in (4, 5)) = '0', 'the service and the tip take none');
select pg_temp.check((select unit_price_usd::int::text from product_prices where product_id = 6) = '20', 'a delivery''s service fee is not a service charge');
select pg_temp.check((select round(service_per_unit, 2)::text from product_prices where product_id = 8) = '2.00', 'a shared dish: 10% of its whole price');
