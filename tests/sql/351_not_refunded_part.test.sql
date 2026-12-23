-- migration ...351: what a merchant kept of a purchase refunded in part is a Fees row. refresh_expenses here is
-- only the place the migration changes.
create table bank_transactions (id int, user_id uuid, account text, currency text, external_source text, external_id text,
  description text, authorized_on date, tx_date timestamptz, amount numeric, refund_of text, refund_manual boolean default false);
create table internal_transfers (user_id uuid, out_source text, out_id text, in_source text, in_id text, kind text, matched_by text);
create table expenses (user_id uuid, day date, paid_day date, account text, external_source text, external_id text,
  description text, amount numeric, currency text, usd numeric, category text, counted boolean);
create function usd_per_unit_on(text, date) returns numeric language sql as 'select 0.01';
create or replace function request_capital_refresh(p_user uuid) returns void language sql as 'select';
create function refresh_expenses(p_user uuid) returns integer language plpgsql as $f$
declare n integer;
begin
  delete from expenses where user_id = p_user;
  -- 3a. the fees of cash withdrawals
  select count(*) into n from expenses;
  return n;
end $f$;
\set u '''00000000-0000-0000-0000-000000000001'''
\i supabase/migrations/20250101000351_not_refunded_part.sql
-- twice: the second time changes nothing
\i supabase/migrations/20250101000351_not_refunded_part.sql
insert into bank_transactions (id, user_id, account, currency, external_source, external_id, description, tx_date, amount, refund_of, refund_manual)
select i, :u, 'T-Bank', c, 's', x, x, t::timestamptz, a, r, r is not null from (values
  (1, 'RUB', 'ticket', '2026-12-07', -4264.7, null), (2, 'RUB', 'ticket back', '2026-12-15', 4054.8, 's|ticket'),
  -- refunded in two parts
  (3, 'EUR', 'order', '2026-12-01', -100, null), (4, 'EUR', 'order back 1', '2026-12-02', 60, 's|order'), (5, 'EUR', 'order back 2', '2026-12-03', 30, 's|order'),
  -- refunded in full
  (6, 'EUR', 'full', '2026-12-01', -20, null), (7, 'EUR', 'full back', '2026-12-02', 20, 's|full'),
  -- a person paid back less: no refund_of
  (8, 'RUB', 'loan', '2022-08-01', -320000, null), (9, 'RUB', 'loan back', '2022-08-01', 315000, null),
  -- a pair undone by hand
  (10, 'EUR', 'undone', '2026-12-01', -50, null), (11, 'EUR', 'undone back', '2026-12-02', 10, 's|undone')
) v(i, c, x, t, a, r);
insert into internal_transfers select :u, 's', o, 's', i, 'returned', m from (values
  ('ticket', 'ticket back', 'manual'), ('order', 'order back 1', 'manual'), ('order', 'order back 2', 'manual'),
  ('full', 'full back', 'manual'), ('loan', 'loan back', 'manual'), ('undone', 'undone back', 'rejected')) v(o, i, m);
select refresh_expenses(:u);
select pg_temp.check((select count(*) = 1 and bool_and(amount = 209.9 and currency = 'RUB' and usd = 2.099 and category = 'Fees' and counted
  and day = '2026-12-07' and description = 'Not refunded: ticket') from expenses where external_id = 'ticket'), 'the ticket: 209.90 RUB in Fees');
select pg_temp.check((select amount = 10 from expenses where external_id = 'order'), 'two refunds of one purchase: 10 EUR kept, one row');
select pg_temp.check((select count(*) from expenses) = 2, 'nothing for a full refund, a person or an undone pair');
