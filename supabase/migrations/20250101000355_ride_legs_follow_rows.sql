-- A ride's legs (...348) follow their payment when a statement's row replaces the bank API's (25.12.2026):
-- they point at the row by its key, as the receipts and the pairs do, but were not moved with them (...306).
do $mig$
declare
  d text;
  a text;
begin
  d := pg_get_functiondef('public.tx_key_referenced(uuid,text,text)'::regprocedure);
  if position('ride_legs' in d) = 0 then
    a := $t$      or exists (select 1 from holding_exclusions x$t$;
    if position(a in d) = 0 then raise exception 'tx_key_referenced: the exclusions line not found'; end if;
    execute replace(d, a, $t$      or exists (select 1 from ride_legs x where x.user_id = p_user and x.tx_source = p_src and x.tx_external_id in (p_id, 'pending:' || p_id))
$t$ || a);
  end if;

  d := pg_get_functiondef('public.reattach_moved_rows(uuid)'::regprocedure);
  if position('ride_legs' in d) = 0 then
    a := $t$      begin
        update holding_exclusions x set$t$;
    if position(a in d) = 0 then raise exception 'reattach_moved_rows: the exclusions step not found'; end if;
    execute replace(d, a, $t$      begin  -- migration ...355
        update ride_legs x set tx_source = c.external_source, tx_external_id = c.external_id
        where x.user_id = p_user and x.tx_source = m.external_source and x.tx_external_id = any(old_ids);
      exception when unique_violation then null;
      end;
$t$ || a);
  end if;
end $mig$;

-- a pending payment booked under the same key without 'pending:' -- not a moved row, ...306 leaves it alone
create or replace function public.ride_legs_to_booked() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  update ride_legs x set tx_external_id = new.external_id
  where x.user_id = new.user_id and x.tx_source = new.external_source and x.tx_external_id = 'pending:' || new.external_id;
  return null;
exception when unique_violation then return null;
end $$;
revoke all on function public.ride_legs_to_booked() from public, anon, authenticated;
drop trigger if exists bank_ride_legs_to_booked on public.bank_transactions;
create trigger bank_ride_legs_to_booked after insert on public.bank_transactions
  for each row when (new.external_id is not null and new.external_id not like 'pending:%')
  execute function public.ride_legs_to_booked();

-- a ride whose pending payment was booked before this migration
update public.ride_legs x set tx_external_id = b.external_id
from public.bank_transactions b
where b.user_id = x.user_id and b.external_source = x.tx_source and x.tx_external_id = 'pending:' || b.external_id;
