-- ...289's undoing of a pair of two day-only rows made every capital refresh step take some 5 minutes instead of
-- 30-40 seconds (02.12.2026): inside the function its query runs on a generic plan, which took the pairs for one
-- row and went through every unpaired row (each against every pair, an OR no index serves) once per pair -- some
-- billions of comparisons. The rows with a time left unpaired are worked out once now (both of their checks a hash
-- join): 0.1 s on the same data. What it does is the same.

do $mig$
declare
  def text := pg_get_functiondef('public.match_internal_transfers'::regproc);
  a_from text := '  -- an automatic pair of two day-only rows with a row with a time left unpaired on each side, the';
  a_to text := '  -- TBC currency exchanges (see the header)';
  i int;
  j int;
begin
  if position('migration ...290' in def) > 0 then return; end if;
  i := position(a_from in def);
  j := position(a_to in def);
  if i = 0 or j <= i or (length(def) - length(replace(def, a_from, ''))) / length(a_from) <> 1 then
    raise exception 'match_internal_transfers: migration ...289''s block not found exactly once';
  end if;
  def := left(def, i - 1) || $ins$  -- an automatic pair of two day-only rows with a row with a time left unpaired on each side, the
  -- same money: undone, to be matched again with a row with a time (migration ...289); the unpaired rows worked out
  -- once (migration ...290)
  with free as materialized (
    select upper(f.currency) as ccy, f.amount, f.tx_date::date as day
    from bank_transactions f
    where f.user_id = p_user and not f.synthetic and f.authorized_on is null and (f.tx_date at time zone 'UTC')::time <> time '00:00'
      and not exists (select 1 from internal_transfers x where x.user_id = p_user and x.out_source = f.external_source and x.out_id = f.external_id)
      and not exists (select 1 from internal_transfers x where x.user_id = p_user and x.in_source = f.external_source and x.in_id = f.external_id)
  )
  delete from internal_transfers p
  where p.user_id = p_user and p.matched_by = 'auto'
    and (p.out_at at time zone 'UTC')::time = time '00:00' and (p.in_at at time zone 'UTC')::time = time '00:00'
    and exists (select 1 from free f where f.ccy = upper(p.currency) and f.amount = p.amount
      and f.day between p.out_at::date - 1 and p.out_at::date + 1)
    and exists (select 1 from free f where f.ccy = upper(p.currency) and f.amount = -p.amount
      and f.day between p.in_at::date - 1 and p.in_at::date + 1);
$ins$ || substring(def from j);
  execute def;
end
$mig$;
