-- A ride's place is where that ride began, not the merchant's: every ride in Tbilisi is the one "TBCTPMTR",
-- so a place given to one of them (Rustaveli metro station, 17.12.2026) isn't put on the next ones.
-- TBC's city transport is told by its MCC, 4111. The rest as in migration ...183.
create or replace function public.bank_place_from_merchant() returns trigger
language plpgsql as $$
declare
  v_key text;
  v_count integer;
  v_place bigint;
begin
  if new.place_id is not null or new.description ~ 'MCC: 4111\y' then return new; end if;
  v_key := public.merchant_key(new.description);
  if v_key is null then return new; end if;
  select count(distinct b.place_id), max(b.place_id) into v_count, v_place
  from public.bank_transactions b
  where b.user_id = new.user_id
    and b.place_id is not null
    and public.merchant_key(b.description) = v_key;
  if v_count = 1 then new.place_id := v_place; end if;
  return new;
end $$;
