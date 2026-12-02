-- Money passed through a card on its way: Sber's savings account -> the debit card (15:17) -> the ИИС (15:34),
-- 30.11.2026, 120 234.95 RUB. The savings statement and the broker report give the day only (00:00), so their two
-- rows came out 0 seconds apart and were paired with each other; the card's two rows (with their times) were left
-- unpaired, and the ИИС top-up was counted as spending (Other, $1 461) -- the daily spending budget went to 0.
-- Now a row without a time (a day only) prefers a row with one: the out of a day-only statement pairs with the in
-- that has a time, and the in of one with the out that has a time; between rows with a time nothing changes.
-- The pairs made so far the wrong way -- both rows a day only, and on each side a row with a time left unpaired,
-- the same money -- are undone and made again by the refresh (30.11.2026's; Ozon -> Alfa 02.03.2026;
-- T-Bank's closed deposit -> the savings account 02.10.2025).

do $mig$
declare
  def text := pg_get_functiondef('public.match_internal_transfers'::regproc);
  a_gap text := 'abs(extract(epoch from i.t - o.t)) as gap,';
  a_ro text := 'order by causal desc, in_bank desc, both_hint desc, gap) as ro';
  a_ri text := 'order by causal desc, in_bank desc, both_hint desc, gap) as ri';
  cnt int;
begin
  if position('either_timed' in def) > 0 then return; end if;
  foreach cnt in array array[
    (length(def) - length(replace(def, a_gap, ''))) / length(a_gap),
    (length(def) - length(replace(def, a_ro, ''))) / length(a_ro),
    (length(def) - length(replace(def, a_ri, ''))) / length(a_ri)] loop
    if cnt <> 1 then raise exception 'match_internal_transfers: an anchor not found exactly once'; end if;
  end loop;
  -- for a day-only row: the nearest day first, then the other side with a time; between rows with a time both
  -- are the same for every candidate (migration ...288)
  def := replace(def, a_gap, a_gap || '
             case when o.timed and i.timed then 0 else abs(i.t::date - o.t::date) end as day_gap, (o.timed or i.timed) as either_timed,');
  def := replace(def, a_ro, 'order by causal desc, in_bank desc, day_gap, either_timed desc, both_hint desc, gap) as ro');
  def := replace(def, a_ri, 'order by causal desc, in_bank desc, day_gap, either_timed desc, both_hint desc, gap) as ri');
  execute def;
end
$mig$;

-- the pairs made the wrong way so far (see the header): undone, the refresh makes them again
with free as (
  select b.user_id, upper(b.currency) as ccy, b.amount, b.tx_date::date as day
  from public.bank_transactions b
  where not b.synthetic and b.amount <> 0 and b.authorized_on is null and (b.tx_date at time zone 'UTC')::time <> time '00:00'
    and not exists (select 1 from public.internal_transfers x where x.user_id = b.user_id
      and ((x.out_source = b.external_source and x.out_id = b.external_id) or (x.in_source = b.external_source and x.in_id = b.external_id)))
)
delete from public.internal_transfers p
where p.matched_by = 'auto'
  and (p.out_at at time zone 'UTC')::time = time '00:00' and (p.in_at at time zone 'UTC')::time = time '00:00'
  and exists (select 1 from free f where f.user_id = p.user_id and f.ccy = upper(p.currency) and f.amount = p.amount
    and f.day between p.out_at::date - 1 and p.out_at::date + 1)
  and exists (select 1 from free f where f.user_id = p.user_id and f.ccy = upper(p.currency) and f.amount = -p.amount
    and f.day between p.in_at::date - 1 and p.in_at::date + 1);

select public.request_capital_refresh(u.user_id) from (select distinct user_id from public.internal_transfers) u;
