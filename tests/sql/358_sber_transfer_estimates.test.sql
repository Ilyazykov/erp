-- migration ...358: a transfer only Sber's debit card statement has yet stands on its other side at once
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create table bank_transactions (id uuid primary key default gen_random_uuid(), user_id uuid, account text, product text, tx_date timestamptz,
  description text, amount numeric, currency text default 'RUB', balance_after numeric, synthetic boolean not null default false,
  amount_approximate boolean not null default false, note text, external_source text, external_id text, unique (user_id, external_source, external_id));
create table trades (id uuid primary key default gen_random_uuid(), user_id uuid, ticker text, side text, quantity numeric, price numeric,
  trade_date date, currency text default 'RUB', account text, note text, external_source text, external_id text, estimated boolean not null default false);
create table statement_uploads (user_id uuid, account text, kind text, file_name text, period_to date);
create table internal_transfers (id bigserial primary key, user_id uuid, out_source text, out_id text, in_source text, in_id text,
  amount numeric, currency text, out_at timestamptz, in_at timestamptz, matched_by text, kind text not null default 'transfer',
  unique (user_id, in_source, in_id));
create function run_capital_refresh_step() returns integer language plpgsql as $$
declare q record;
begin
  for q in select * from capital_refresh_queue loop
      perform refresh_cash_deposit_estimates(q.user_id);  -- migration ...354
  end loop;
  return 0;
end $$;
\i supabase/migrations/20250101000358_sber_transfer_estimates.sql
\set u '''00000000-0000-0000-0000-000000000001'''
select pg_temp.check(position('refresh_sber_transfer_estimates' in pg_get_functiondef('run_capital_refresh_step()'::regprocedure)) > 0, 'the refresh runs it');

insert into bank_transactions (user_id, account, product, tx_date, description, amount, balance_after, external_source, external_id) values
  (:u, 'Sber', 'credit_card', '2026-12-13 23:11+00', 'Moscow Russian Railways. Операция по карте ****5874', -5866.3, -6146.3, 'sber_csv:1932', 'rzd'),
  (:u, 'Ozon Bank', 'current_account', '2026-12-19 16:44+00', 'Перевод собственных средств', -10, 0, 'ozon_bank_csv:9828', 'o0'),
  (:u, 'T-Bank', 'debit_card', '2026-12-19 16:44+00', 'x', -10, 0, 't_bank_csv:7848', 't0'),
  (:u, 'Sber', 'debit_card', '2026-12-26 16:08+00', 'Озон Банк (Ozon). Операция по счету ****3373', 150, 150, 'sber_csv:3373', 'in150'),
  (:u, 'Sber', 'debit_card', '2026-12-26 16:08+00', 'SBOL перевод на карту 2202****5874.. Операция по счету ****3373', -150, 0, 'sber_csv:3373', 'out150'),
  (:u, 'Sber', 'debit_card', '2026-12-26 17:00+00', 'SBOL перевод на карту 2202****4268.. Операция по счету ****3373', -70, 0, 'sber_csv:3373', 'other'),
  (:u, 'Sber', 'debit_card', '2026-12-26 17:10+00', 'Перевод от П. Светлана Викторовна. Операция по счету ****3373', 70, 0, 'sber_csv:3373', 'person'),
  (:u, 'Sber', 'debit_card', '2026-12-26 17:20+00', 'Перевод в T-Bank. Операция по счету ****3373', -30, 0, 'sber_csv:3373', 'tb');
insert into trades (user_id, ticker, side, quantity, price, trade_date, account, external_source, external_id) values
  (:u, 'SAVINGS:Ozon Bank RUB', 'buy', 242514.71, 1, '2026-12-20', 'Ozon Bank', 'ozon_bank_deposit_csv:3196', 's0');

select pg_temp.check(refresh_sber_transfer_estimates(:u) = 3, 'the card, Ozon and T-Bank; not a stranger''s card, not a person');
select pg_temp.check(refresh_sber_transfer_estimates(:u) = 3, 'again: the same');
select pg_temp.check((select count(*) = 1 and sum(amount) = 150 and max(balance_after) = 150 and max(product) = 'credit_card' from bank_transactions where external_source = 'estimate_transfer:1932'), 'the credit card owes 150 less');
select pg_temp.check((select count(*) = 1 and sum(quantity) = 150 and bool_and(side = 'sell' and estimated) from trades where external_source = 'estimate_transfer:Ozon Bank'), 'Ozon''s savings account 150 less');
select pg_temp.check((select sum(amount) = 30 from bank_transactions where external_source = 'estimate_transfer:T-Bank'), 'T-Bank has its 30');
select pg_temp.check((select count(*) = 3 from internal_transfers), 'each paired once');
select pg_temp.check((select out_source = 'estimate_transfer:Ozon Bank' and in_id = 'in150' from internal_transfers where in_source = 'sber_csv:3373'), 'the money in: out of Ozon');

-- the credit card's statement: its row, the stand-in and its pair go
insert into bank_transactions (user_id, account, product, tx_date, description, amount, balance_after, external_source, external_id) values
  (:u, 'Sber', 'credit_card', '2026-12-26 16:08+00', 'С карты. Операция по карте ****5874', 150, -5996.3, 'sber_csv:1932', 'real');
-- and Ozon's savings account and current account
insert into trades (user_id, ticker, side, quantity, price, trade_date, account, external_source, external_id) values
  (:u, 'SAVINGS:Ozon Bank RUB', 'sell', 150, 1, '2026-12-26', 'Ozon Bank', 'ozon_bank_deposit_csv:3196', 's1');
select pg_temp.check(refresh_sber_transfer_estimates(:u) = 1, 'the statements have two of them');
select pg_temp.check((select count(*) = 0 from bank_transactions where external_source = 'estimate_transfer:1932')
  and (select count(*) = 0 from trades where external_source like 'estimate%'), 'their stand-ins go');
select pg_temp.check((select count(*) = 1 from internal_transfers), 'and the pairs with them');
-- matched for real: stays gone
insert into internal_transfers (user_id, out_source, out_id, in_source, in_id, matched_by) values (:u, 'sber_csv:3373', 'out150', 'sber_csv:1932', 'real', 'auto');
select pg_temp.check(refresh_sber_transfer_estimates(:u) = 1, 'paired with the real row: none again');
-- T-Bank's statements a week past it, without it
insert into statement_uploads values (:u, 'T-Bank', 'bank_csv', 'x', '2027-01-02');
select pg_temp.check(refresh_sber_transfer_estimates(:u) = 0, 'not waited for past a week');
select pg_temp.check((select count(*) = 0 from bank_transactions where external_source like 'estimate%'), 'its stand-in goes');
