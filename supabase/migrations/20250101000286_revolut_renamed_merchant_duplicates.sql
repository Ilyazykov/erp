-- A merchant Revolut renamed between two account exports was written twice: "Food Park City" (the export of
-- 06.10.2026) and "Food Village" (the one of 20.11) are the same payment of 03.10.2026, -11.25 EUR -- the
-- import's key had the description in it (import-revolut-statement now keeps the stored row's key for a row
-- at the same second, currency, amount and running balance). The rows written twice so far: one per
-- transaction -- the first one stays (what was set on it by hand stays with it), under the newest name, with
-- what was set by hand on a later one where the first has nothing; what points at a later one (a receipt, a
-- reimbursement, a person, a pair...) points at the first.

create temp table revolut_renamed as
select d.user_id, d.id as drop_row, d.external_id as drop_id, k.id as keep_row, k.external_id as keep_id
from public.bank_transactions d
join lateral (
  select k.id, k.external_id from public.bank_transactions k
  where k.user_id = d.user_id and k.account = d.account and k.external_source = d.external_source
    and k.tx_date = d.tx_date and k.currency = d.currency and k.amount = d.amount and k.balance_after = d.balance_after
    and k.description <> d.description and (k.created_at, k.id::text) < (d.created_at, d.id::text)
  order by k.created_at, k.id limit 1
) k on true
where d.external_source = 'revolut_csv' and d.balance_after is not null;

-- the newest name; a hand-set field of a later row where the first has none
update public.bank_transactions k set
  description = n.description,
  expense_category = case when not k.expense_manual and n.expense_manual then n.expense_category else k.expense_category end,
  expense_manual = k.expense_manual or n.expense_manual,
  income_category = case when not k.income_manual and n.income_manual then n.income_category else k.income_category end,
  income_manual = k.income_manual or n.income_manual,
  expense_note = coalesce(k.expense_note, n.expense_note),
  place_id = coalesce(k.place_id, n.place_id),
  delivery_place_id = coalesce(k.delivery_place_id, n.delivery_place_id),
  authorized_at = coalesce(k.authorized_at, n.authorized_at),
  authorized_approx = case when k.authorized_at is null and n.authorized_at is not null then n.authorized_approx else k.authorized_approx end
from (
  select distinct on (r.keep_row) r.keep_row, d.*
  from revolut_renamed r join public.bank_transactions d on d.id = r.drop_row
  order by r.keep_row, d.created_at desc
) n
where k.id = n.keep_row;

-- what points at a later row: at the first (where the first has its own already, the later one's goes)
delete from public.manual_categories t using revolut_renamed r
where t.user_id = r.user_id and t.external_source = 'revolut_csv' and t.external_id = r.drop_id
  and exists (select 1 from public.manual_categories o where o.user_id = r.user_id and o.external_source = 'revolut_csv' and o.external_id = r.keep_id);
update public.manual_categories t set external_id = r.keep_id from revolut_renamed r
where t.user_id = r.user_id and t.external_source = 'revolut_csv' and t.external_id = r.drop_id;

delete from public.expense_chains t using revolut_renamed r
where t.user_id = r.user_id and t.external_source = 'revolut_csv' and t.external_id = r.drop_id
  and exists (select 1 from public.expense_chains o where o.user_id = r.user_id and o.external_source = 'revolut_csv' and o.external_id = r.keep_id);
update public.expense_chains t set external_id = r.keep_id from revolut_renamed r
where t.user_id = r.user_id and t.external_source = 'revolut_csv' and t.external_id = r.drop_id;

delete from public.holding_exclusions t using revolut_renamed r
where t.user_id = r.user_id and t.external_source = 'revolut_csv' and t.external_id = r.drop_id
  and exists (select 1 from public.holding_exclusions o where o.user_id = r.user_id and o.external_source = 'revolut_csv' and o.external_id = r.keep_id);
update public.holding_exclusions t set external_id = r.keep_id from revolut_renamed r
where t.user_id = r.user_id and t.external_source = 'revolut_csv' and t.external_id = r.drop_id;

delete from public.person_transactions t using revolut_renamed r
where t.user_id = r.user_id and t.external_source = 'revolut_csv' and t.external_id = r.drop_id
  and exists (select 1 from public.person_transactions o where o.user_id = r.user_id and o.external_source = 'revolut_csv'
    and o.external_id = r.keep_id and o.person_id = t.person_id);
update public.person_transactions t set external_id = r.keep_id from revolut_renamed r
where t.user_id = r.user_id and t.external_source = 'revolut_csv' and t.external_id = r.drop_id;

delete from public.exchange_market_losses t using revolut_renamed r
where t.user_id = r.user_id and t.out_source = 'revolut_csv' and t.out_id = r.drop_id
  and exists (select 1 from public.exchange_market_losses o where o.user_id = r.user_id and o.out_source = 'revolut_csv' and o.out_id = r.keep_id);
update public.exchange_market_losses t set out_id = r.keep_id from revolut_renamed r
where t.user_id = r.user_id and t.out_source = 'revolut_csv' and t.out_id = r.drop_id;

delete from public.card_crypto_purchases t using revolut_renamed r
where t.user_id = r.user_id and t.bank_source = 'revolut_csv' and t.bank_id = r.drop_id
  and exists (select 1 from public.card_crypto_purchases o where o.user_id = r.user_id and o.bank_source = 'revolut_csv' and o.bank_id = r.keep_id);
update public.card_crypto_purchases t set bank_id = r.keep_id from revolut_renamed r
where t.user_id = r.user_id and t.bank_source = 'revolut_csv' and t.bank_id = r.drop_id;

delete from public.reimbursements t using revolut_renamed r
where t.user_id = r.user_id and t.out_source = 'revolut_csv' and t.out_id = r.drop_id
  and exists (select 1 from public.reimbursements o where o.user_id = r.user_id and o.out_source = 'revolut_csv' and o.out_id = r.keep_id);
update public.reimbursements t set out_id = r.keep_id from revolut_renamed r
where t.user_id = r.user_id and t.out_source = 'revolut_csv' and t.out_id = r.drop_id;
update public.reimbursements t set in_id = r.keep_id from revolut_renamed r
where t.user_id = r.user_id and t.in_source = 'revolut_csv' and t.in_id = r.drop_id;

update public.receipts t set tx_external_id = r.keep_id from revolut_renamed r
where t.user_id = r.user_id and t.tx_source = 'revolut_csv' and t.tx_external_id = r.drop_id;

update public.bank_transactions t set refund_of = 'revolut_csv|' || r.keep_id from revolut_renamed r
where t.user_id = r.user_id and t.refund_of = 'revolut_csv|' || r.drop_id;

delete from public.internal_transfers t using revolut_renamed r
where t.user_id = r.user_id and t.in_source = 'revolut_csv' and t.in_id = r.drop_id
  and exists (select 1 from public.internal_transfers o where o.user_id = r.user_id and o.in_source = 'revolut_csv' and o.in_id = r.keep_id);
update public.internal_transfers t set in_id = r.keep_id from revolut_renamed r
where t.user_id = r.user_id and t.in_source = 'revolut_csv' and t.in_id = r.drop_id;
update public.internal_transfers t set out_id = r.keep_id from revolut_renamed r
where t.user_id = r.user_id and t.out_source = 'revolut_csv' and t.out_id = r.drop_id;

delete from public.bank_transactions t using revolut_renamed r where t.id = r.drop_row;

select public.request_capital_refresh(u.user_id) from (select distinct user_id from revolut_renamed) u;

drop table revolut_renamed;
