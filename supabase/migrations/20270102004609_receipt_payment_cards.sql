-- A payment credential can be a wallet token. Keep only its network and last four.
create table public.payment_cards (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account text not null,
  product text not null,
  network text not null,
  last4 text not null check (last4 ~ '^[0-9]{4}$'),
  unique (user_id, id),
  unique (user_id, account, product, network, last4)
);
alter table public.payment_cards enable row level security;
revoke all on public.payment_cards from public, anon, authenticated;
grant select on public.payment_cards to authenticated;
create policy "read own payment cards" on public.payment_cards
  for select to authenticated using ((select auth.uid()) = user_id);

-- The receipt survives reconciliation even when its bank transaction key changes.
alter table public.receipts add column payment_card_id bigint,
  add foreign key (user_id, payment_card_id) references public.payment_cards(user_id, id)
    on delete set null (payment_card_id);
create index receipts_payment_card_idx on public.receipts(user_id, payment_card_id)
  where payment_card_id is not null;

create view public.receipt_payment_cards with (security_invoker = true) as
  select r.id as receipt_id, c.account, c.product, c.network, c.last4
  from public.receipts r join public.payment_cards c
    on c.user_id = r.user_id and c.id = r.payment_card_id;
revoke all on public.receipt_payment_cards from public, anon;
grant select on public.receipt_payment_cards to authenticated;
