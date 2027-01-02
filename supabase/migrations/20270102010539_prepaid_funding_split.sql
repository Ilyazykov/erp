-- A starter pack can include both a fee and prepaid credit. Keep the bank
-- transaction intact and exclude the credited share from spending.
alter table public.transit_card_entries
  add column funding_source text,
  add column funding_id text,
  add constraint prepaid_funding_pair check (
    (funding_source is null and funding_id is null) or
    (funding_source is not null and funding_id is not null and amount > 0)
  ),
  add constraint prepaid_funding_once unique (user_id, funding_source, funding_id);

create function public.apply_prepaid_funding(p_user uuid) returns void
language sql set search_path = '' as $$
  -- Only split the original, unsplit debit, never an already reduced expense.
  update public.expenses x
  set amount = case when x.amount = e.amount then x.amount else x.amount - e.amount end,
      usd = case when x.amount = e.amount then x.usd else x.usd * (x.amount - e.amount) / nullif(x.amount,0) end,
      counted = x.amount > e.amount,
      category = case when x.amount = e.amount then 'Own accounts' else x.category end
  from public.transit_card_entries e
  join public.transit_cards c on c.user_id=e.user_id and c.id=e.card_id
  join public.bank_transactions b on b.user_id=e.user_id
    and b.external_source=e.funding_source and b.external_id=e.funding_id
  where x.user_id=p_user and e.user_id=x.user_id
    and x.external_source=e.funding_source and x.external_id=e.funding_id
    and x.counted and not x.receipt_split and x.currency=c.currency
    and b.currency=c.currency and x.amount=-b.amount and e.amount<=x.amount;
$$;
revoke all on function public.apply_prepaid_funding(uuid) from public, anon, authenticated;

do $$
declare
  body text := pg_get_functiondef('public.refresh_expenses(uuid)'::regprocedure);
  marker text := 'perform public.refresh_transit_expenses(p_user);';
begin
  if strpos(body, marker) = 0 then raise exception 'refresh_expenses changed'; end if;
  execute replace(body, marker, marker || E'\n  perform public.apply_prepaid_funding(p_user);');
end $$;
