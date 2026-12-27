-- What points at a bank row by its key follows it when the key changes (27.12.2026): a train ticket's receipt row
-- took over the key of Sber's row (receipt_absorb_statement_rows), its leg stayed at the receipt's key, and the
-- Moscow - Nizhny train fell into the trip to London by the bought-ahead rule. Three ways a key changes:
--   - the row itself gets another one (a receipt's row merged with the statement's, receipt_rekey): a trigger;
--   - a pending payment is booked, 'pending:' gone (...355 did the rides only);
--   - a statement's row replaces the bank API's (reattach_moved_rows, ...306, ...355): tickets, hotels and the
--     expenses put in a trip by hand go too.
create or replace function public.move_tx_links(p_user uuid, p_src text, p_id text, p_new_src text, p_new_id text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  t record;
begin
  for t in select * from (values
    ('ride_legs', 'tx_source', 'tx_external_id'), ('travel_leg_payments', 'tx_source', 'tx_external_id'),
    ('hotel_stay_payments', 'tx_source', 'tx_external_id'), ('trip_expense_moves', 'external_source', 'external_id'),
    ('person_transactions', 'external_source', 'external_id'), ('expense_chains', 'external_source', 'external_id')) v(tab, src, xid)
  loop
    begin
      execute format('update %I set %I = $1, %I = $2 where user_id = $3 and %I = $4 and %I = $5', t.tab, t.src, t.xid, t.src, t.xid)
        using p_new_src, p_new_id, p_user, p_src, p_id;
    exception when unique_violation then null;  -- the new key has its own already
    end;
  end loop;
  update bank_transactions set refund_of = p_new_src || '|' || p_new_id where user_id = p_user and refund_of = p_src || '|' || p_id;
end $$;
revoke all on function public.move_tx_links(uuid, text, text, text, text) from public, anon, authenticated;

create or replace function public.bank_key_moved() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  perform move_tx_links(new.user_id, old.external_source, old.external_id, new.external_source, new.external_id);
  return null;
end $$;
revoke all on function public.bank_key_moved() from public, anon, authenticated;
drop trigger if exists bank_key_moved on public.bank_transactions;
create trigger bank_key_moved after update of external_source, external_id on public.bank_transactions
  for each row when (old.external_id is not null and new.external_id is not null and new.external_source is not null
    and (old.external_source, old.external_id) is distinct from (new.external_source, new.external_id))
  execute function public.bank_key_moved();

create or replace function public.ride_legs_to_booked() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  perform move_tx_links(new.user_id, new.external_source, 'pending:' || new.external_id, new.external_source, new.external_id);
  return null;
end $$;

do $mig$
declare
  d text;
  a text;
begin
  d := pg_get_functiondef('public.tx_key_referenced(uuid,text,text)'::regprocedure);
  if position('travel_leg_payments' in d) = 0 then
    a := $t$      or exists (select 1 from holding_exclusions x$t$;
    if position(a in d) = 0 then raise exception 'tx_key_referenced: the exclusions line not found'; end if;
    execute replace(d, a, $t$      or exists (select 1 from travel_leg_payments x where x.user_id = p_user and x.tx_source = p_src and x.tx_external_id in (p_id, 'pending:' || p_id))
      or exists (select 1 from hotel_stay_payments x where x.user_id = p_user and x.tx_source = p_src and x.tx_external_id in (p_id, 'pending:' || p_id))
      or exists (select 1 from trip_expense_moves x where x.user_id = p_user and x.external_source = p_src and x.external_id in (p_id, 'pending:' || p_id))
$t$ || a);
  end if;

  d := pg_get_functiondef('public.reattach_moved_rows(uuid)'::regprocedure);
  if position('move_tx_links' in d) = 0 then
    a := $t$      begin
        update holding_exclusions x set$t$;
    if position(a in d) = 0 then raise exception 'reattach_moved_rows: the exclusions step not found'; end if;
    execute replace(d, a, $t$      -- migration ...359
      perform move_tx_links(p_user, m.external_source, o, c.external_source, c.external_id) from unnest(old_ids) o;
$t$ || a);
  end if;
end $mig$;

-- the links left at a receipt's key whose row was merged with the statement's before this migration
do $$
declare r record;
begin
  for r in select user_id, receipt_key, tx_source, tx_external_id from public.receipts
    where source = 'receipt_csv' and tx_source <> 'receipt_csv' and tx_external_id is not null
  loop
    perform public.move_tx_links(r.user_id, 'receipt_csv', r.receipt_key, r.tx_source, r.tx_external_id);
  end loop;
end $$;
