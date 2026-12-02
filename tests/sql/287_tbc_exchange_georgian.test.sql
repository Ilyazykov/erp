-- migration ...287: TBC's exchange worded in Georgian ("კონვერტაცია (კროს-კურსი: ...)", the statement of 02.12.2026)
-- is an exchange too -- for the pairing of its two legs and for the Currency exchange rule
create table bank_transactions (user_id uuid, account text, description text);
create table expense_rules (id int, category text, description_re text);
insert into expense_rules values (6, 'Currency exchange', '^Exchanged |Döviz (Alış|Satış)|конвертац'), (59, 'Currency exchange', null);
-- the pairing's TBC filter, as match_internal_transfers has it (migration ...139)
create function match_internal_transfers(p_user uuid) returns integer language plpgsql as $f$
begin
  return (select count(*) from bank_transactions b where b.account = 'TBC Bank' and b.description ~* '^currency exchange');
end $f$;
\set u '''00000000-0000-0000-0000-000000000001'''
insert into bank_transactions values (:u, 'TBC Bank', 'კონვერტაცია (კროს-კურსი: 1 USD = 2.5795 GEL)'),
  (:u, 'TBC Bank', 'Currency exchange (კროს-კურსი: 1 EUR = 2.8560 GEL)'), (:u, 'TBC Bank', 'Transfer between your accounts');

\i supabase/migrations/20250101000287_tbc_exchange_georgian.sql

select pg_temp.check(match_internal_transfers(null) = 2, 'the pairing takes both wordings, nothing else');
select pg_temp.check((select count(*) from bank_transactions b join expense_rules r on r.id = 6 where b.description ~* r.description_re) = 2,
  'the Currency exchange rule takes both wordings, nothing else');
select pg_temp.check((select description_re from expense_rules where id = 59) is null, 'another rule untouched');
select pg_temp.check((select count(*) from capital_refresh_queue) = 1, 'the refresh requested');

\i supabase/migrations/20250101000287_tbc_exchange_georgian.sql
select pg_temp.check((select count(*) from regexp_matches((select description_re from expense_rules where id = 6), 'კონვერტაცია', 'g')) = 1,
  'run again: the rule not extended twice');
select pg_temp.check(match_internal_transfers(null) = 2, 'run again: the pairing as before');
