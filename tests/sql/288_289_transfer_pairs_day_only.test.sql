-- migrations ...288, ...289 and ...290: a row with a day only (a savings statement, a broker report) pairs with a row with
-- a time when there is one -- money through a card: savings -> card 15:17 -> card out 15:34 -> ИИС, 30.11.2026 --
-- and a pair of two day-only rows made the wrong way is undone and made again, also when it was made before the
-- card's rows came; between rows with a time nothing changes
create table bank_transactions (user_id uuid, external_source text, external_id text, account text, currency text, amount numeric,
  tx_date timestamptz, authorized_on date, description text, synthetic boolean default false, booked_at timestamptz);
create table trades (user_id uuid, external_source text, external_id text, account text, currency text, ticker text, side text,
  quantity numeric, price numeric, trade_date date, note text);
create table internal_transfers (id bigint generated always as identity primary key, user_id uuid, out_source text, out_id text,
  in_source text, in_id text, amount numeric, currency text, out_at timestamptz, in_at timestamptz, matched_by text, kind text,
  unique (user_id, in_source, in_id));
-- match_internal_transfers' same-currency loop as the database has it (the hint list shortened), the comment ...289 goes before
create function match_internal_transfers(p_user uuid) returns integer language plpgsql as $function$
declare n integer := 0; k integer;
begin
  -- TBC currency exchanges (see the header) -- first, so neither leg is taken by a
  loop
    insert into internal_transfers (user_id, out_source, out_id, in_source, in_id, amount, currency, out_at, in_at, matched_by)
    with legs as (
      select b.external_source as src, b.external_id as id, b.account, upper(b.currency) as ccy, b.amount,
             coalesce(b.authorized_on::timestamptz, b.tx_date) as t,
             b.description ~* ('revolut|top-?up|transfer|перевод|вывод|пополнен|зачислен|списан') as hint,
             (b.authorized_on is null and (b.tx_date at time zone 'UTC')::time <> time '00:00') as timed
      from bank_transactions b
      where b.user_id = p_user and not b.synthetic and b.amount <> 0
        and not exists (select 1 from internal_transfers x where x.user_id = p_user
          and ((x.out_source = b.external_source and x.out_id = b.external_id)
            or (x.in_source = b.external_source and x.in_id = b.external_id)))
      union all
      select t.external_source, t.external_id, coalesce(t.account, '(unspecified)'), upper(t.currency),
             case when t.side = 'buy' then t.quantity * t.price else -t.quantity * t.price end,
             t.trade_date::timestamptz, true, false
      from trades t
      where t.user_id = p_user and t.ticker ~* '^(SAVINGS|DEPOSIT|ВКЛАД):' and t.side in ('buy', 'sell')
        and not exists (select 1 from internal_transfers x where x.user_id = p_user
          and ((x.out_source = t.external_source and x.out_id = t.external_id)
            or (x.in_source = t.external_source and x.in_id = t.external_id)))
    ),
    cand as (
      select o.src as os, o.id as oid, i.src as isrc, i.id as iid, i.amount, o.ccy, o.t as ot, i.t as it,
             (o.hint and i.hint) as both_hint,
             not (o.timed and i.timed and i.t < o.t - interval '2 minutes') as causal, abs(extract(epoch from i.t - o.t)) as gap,
             exists (select 1 from bank_transactions bk where bk.user_id = p_user
               and bk.external_source = i.src and bk.external_id = i.id) as in_bank
      from legs o
      join legs i on i.ccy = o.ccy and i.amount = -o.amount
       and (i.src <> o.src or i.account <> o.account)
       and i.t between o.t - interval '1 day' and o.t + interval '5 days'
      where o.amount < 0 and (o.hint or i.hint)
    ),
    ranked as (
      select *, row_number() over (partition by os, oid order by causal desc, in_bank desc, both_hint desc, gap) as ro,
                row_number() over (partition by isrc, iid order by causal desc, in_bank desc, both_hint desc, gap) as ri
      from cand
    )
    select p_user, os, oid, isrc, iid, amount, ccy, ot, it, 'auto' from ranked where ro = 1 and ri = 1
    on conflict do nothing;
    get diagnostics k = row_count;
    n := n + k;
    exit when k = 0;
  end loop;
  return n;
end $function$;
create function pg_temp.pairs() returns text language sql as
  $$ select string_agg(out_id || '>' || in_id, ' ' order by out_id) from internal_transfers $$;

\set u '''00000000-0000-0000-0000-000000000001'''
-- 30.11: savings (a day) -> card 15:17 -> card out 15:34 -> ИИС (a day)
insert into trades values (:u, 'sber_deposit_csv:0866', 'sav', 'Sber', 'RUB', 'SAVINGS:Sber RUB', 'sell', 120234.95, 1, '2026-11-30', null);
insert into bank_transactions (user_id, external_source, external_id, account, currency, amount, tx_date, description) values
 (:u, 'sber_csv:3373', 'card_in', 'Sber', 'RUB', 120234.95, '2026-11-30 15:17Z', 'SBERBANK ONL@IN VKLAD-KARTA. Операция по счету ****3373'),
 (:u, 'sber_csv:3373', 'card_out', 'Sber', 'RUB', -120234.95, '2026-11-30 15:34Z', 'BPWWW000. Операция по счету ****3373'),
 (:u, 'sber_broker_html:S23188F', 'iis', 'Sber', 'RUB', 120234.95, '2026-11-30 00:00Z', 'Зачисление д/с'),
-- a day-only out: the same day's day-only in, not a row with a time 4 days later
 (:u, 'dep:a', 'd_out', 'A', 'RUB', -500, '2026-10-01 00:00Z', 'Списание'),
 (:u, 'acc:b', 'd_in', 'B', 'RUB', 500, '2026-10-01 00:00Z', 'Зачисление'),
 (:u, 'card:c', 'd_later', 'C', 'RUB', 500, '2026-10-05 12:00Z', 'Перевод'),
-- both with a time: as before (the hinted one an hour later over the unhinted one a minute later)
 (:u, 'x:1', 't_out', 'X', 'EUR', -70, '2026-09-01 10:00Z', 'Transfer to Y'),
 (:u, 'y:1', 't_hint', 'Y', 'EUR', 70, '2026-09-01 11:00Z', 'Top-up'),
 (:u, 'z:1', 't_nohint', 'Z', 'EUR', 70, '2026-09-01 10:01Z', 'Coffee'),
-- two day-only rows, no row with a time anywhere near: their pair stays
 (:u, 'dep:e', 'e_out', 'E', 'RUB', -800, '2026-08-01 00:00Z', 'Списание'),
 (:u, 'acc:f', 'e_in', 'F', 'RUB', 800, '2026-08-01 00:00Z', 'Зачисление');
-- the pairs made before: savings -> ИИС the wrong way, E -> F the right way
insert into internal_transfers (user_id, out_source, out_id, in_source, in_id, amount, currency, out_at, in_at, matched_by) values
 (:u, 'sber_deposit_csv:0866', 'sav', 'sber_broker_html:S23188F', 'iis', 120234.95, 'RUB', '2026-11-30 00:00Z', '2026-11-30 00:00Z', 'auto'),
 (:u, 'dep:e', 'e_out', 'acc:f', 'e_in', 800, 'RUB', '2026-08-01 00:00Z', '2026-08-01 00:00Z', 'auto');

\i supabase/migrations/20250101000288_transfer_pairs_prefer_timed.sql
select pg_temp.check(pg_temp.pairs() = 'e_out>e_in', '...288: the wrong pair undone, the one without a row with a time near kept');
select pg_temp.check(position('either_timed' in pg_get_functiondef('match_internal_transfers'::regproc)) > 0, '...288: the order patched in');

\i supabase/migrations/20250101000289_transfer_pairs_redo_day_only.sql
select pg_temp.check(position('migration ...289' in pg_get_functiondef('match_internal_transfers'::regproc)) > 0, '...289: the undoing patched in');
\i supabase/migrations/20250101000290_transfer_pairs_redo_fast.sql
select pg_temp.check(position('free as materialized' in pg_get_functiondef('match_internal_transfers'::regproc)) > 0
  and position('x.out_id = f.external_id) or' in pg_get_functiondef('match_internal_transfers'::regproc)) = 0, '...290: the undoing''s query replaced');

select match_internal_transfers(:u);
select pg_temp.check(pg_temp.pairs() = 'card_out>iis d_out>d_in e_out>e_in sav>card_in t_out>t_hint',
  'savings -> card, card -> ИИС; the same day''s day-only row; between rows with a time as before');

-- the wrong pair made again (as when the card's statement comes last): the next matching undoes and redoes it
delete from internal_transfers where out_id in ('sav', 'card_out');
insert into internal_transfers (user_id, out_source, out_id, in_source, in_id, amount, currency, out_at, in_at, matched_by) values
 (:u, 'sber_deposit_csv:0866', 'sav', 'sber_broker_html:S23188F', 'iis', 120234.95, 'RUB', '2026-11-30 00:00Z', '2026-11-30 00:00Z', 'auto');
select match_internal_transfers(:u);
select pg_temp.check(pg_temp.pairs() = 'card_out>iis d_out>d_in e_out>e_in sav>card_in t_out>t_hint', '...289: a pair made before the card''s rows came, redone');

-- a pair set by hand is never undone
delete from internal_transfers where out_id in ('sav', 'card_out');
insert into internal_transfers (user_id, out_source, out_id, in_source, in_id, amount, currency, out_at, in_at, matched_by) values
 (:u, 'sber_deposit_csv:0866', 'sav', 'sber_broker_html:S23188F', 'iis', 120234.95, 'RUB', '2026-11-30 00:00Z', '2026-11-30 00:00Z', 'manual');
select match_internal_transfers(:u);
select pg_temp.check((select count(*) from internal_transfers where out_id = 'sav' and in_id = 'iis' and matched_by = 'manual') = 1, 'a pair set by hand kept');

\i supabase/migrations/20250101000288_transfer_pairs_prefer_timed.sql
\i supabase/migrations/20250101000289_transfer_pairs_redo_day_only.sql
\i supabase/migrations/20250101000290_transfer_pairs_redo_fast.sql
select pg_temp.check((select count(*) from regexp_matches(pg_get_functiondef('match_internal_transfers'::regproc), 'either_timed desc', 'g')) = 2
  and (select count(*) from regexp_matches(pg_get_functiondef('match_internal_transfers'::regproc), 'migration \.\.\.289', 'g')) = 1
  and (select count(*) from regexp_matches(pg_get_functiondef('match_internal_transfers'::regproc), 'free as materialized', 'g')) = 1,
  'run again: nothing patched twice');
