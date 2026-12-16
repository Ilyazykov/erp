-- Which bank operations paid for a ticket, or gave its money back.
-- One payment can cover several tickets (bought in one order) and a ticket can have
-- both its payment and its refund, so this is a table of pairs, not a column.
create table public.travel_leg_payments (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  leg_id bigint not null references public.travel_legs(id) on delete cascade,
  expense_id bigint not null references public.expenses(id) on delete cascade,
  kind text not null default 'payment' check (kind in ('payment', 'refund')),
  note text,
  created_at timestamptz not null default now(),
  unique (leg_id, expense_id)
);
create index travel_leg_payments_expense on public.travel_leg_payments (expense_id);
alter table public.travel_leg_payments enable row level security;
create policy "own travel_leg_payments" on public.travel_leg_payments
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
