-- ...288 had a day-only row prefer a row with a time when it's paired -- but a pair is made once and kept: had the
-- card's statement (the rows with a time) come after the savings statement and the broker report, those two would
-- have been paired with each other, no other candidate then, and stayed so. Now every matching first undoes an
-- automatic pair of two day-only rows when a row with a time is left unpaired on each side with the same money, a
-- day apart at most -- and matches it again with the order of ...288.

do $mig$
declare
  def text := pg_get_functiondef('public.match_internal_transfers'::regproc);
  a_tbc text := '  -- TBC currency exchanges (see the header)';
begin
  if position('migration ...289' in def) > 0 then return; end if;
  if position('either_timed' in def) = 0 then raise exception 'match_internal_transfers: migration ...288 not applied'; end if;
  if (length(def) - length(replace(def, a_tbc, ''))) / length(a_tbc) <> 1 then
    raise exception 'match_internal_transfers: the anchor not found exactly once';
  end if;
  def := replace(def, a_tbc, $ins$  -- an automatic pair of two day-only rows with a row with a time left unpaired on each side, the
  -- same money: undone, to be matched again with a row with a time (migration ...289)
  delete from internal_transfers p
  where p.user_id = p_user and p.matched_by = 'auto'
    and (p.out_at at time zone 'UTC')::time = time '00:00' and (p.in_at at time zone 'UTC')::time = time '00:00'
    and exists (select 1 from bank_transactions f where f.user_id = p_user and not f.synthetic and upper(f.currency) = upper(p.currency)
      and f.amount = p.amount and f.authorized_on is null and (f.tx_date at time zone 'UTC')::time <> time '00:00'
      and f.tx_date::date between p.out_at::date - 1 and p.out_at::date + 1
      and not exists (select 1 from internal_transfers x where x.user_id = p_user
        and ((x.out_source = f.external_source and x.out_id = f.external_id) or (x.in_source = f.external_source and x.in_id = f.external_id))))
    and exists (select 1 from bank_transactions f where f.user_id = p_user and not f.synthetic and upper(f.currency) = upper(p.currency)
      and f.amount = -p.amount and f.authorized_on is null and (f.tx_date at time zone 'UTC')::time <> time '00:00'
      and f.tx_date::date between p.in_at::date - 1 and p.in_at::date + 1
      and not exists (select 1 from internal_transfers x where x.user_id = p_user
        and ((x.out_source = f.external_source and x.out_id = f.external_id) or (x.in_source = f.external_source and x.in_id = f.external_id))));
$ins$ || a_tbc);
  execute def;
end
$mig$;
