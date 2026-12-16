-- travel_leg_payments (...331) pointed at expenses.id, but expenses is a cache that
-- refresh_expenses rebuilds with new ids: the first refresh cascaded every link away.
-- A link now names the bank operation by its stable key (external_source, external_id),
-- the same pair receipts (tx_source, tx_external_id) and manual_categories use. No
-- foreign key: a statement re-upload may delete and re-add its rows, and the link
-- must outlive that.
delete from public.travel_leg_payments;
alter table public.travel_leg_payments drop column expense_id;
alter table public.travel_leg_payments
  add column tx_source text not null,
  add column tx_external_id text not null,
  add constraint travel_leg_payments_leg_tx unique (leg_id, tx_source, tx_external_id);
create index travel_leg_payments_tx on public.travel_leg_payments (user_id, tx_source, tx_external_id);
