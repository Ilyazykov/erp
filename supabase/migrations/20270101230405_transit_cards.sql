-- Restricted-use balances stay outside bank accounts and capital.
create table public.transit_cards (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  opening_balance numeric not null default 0,
  unique (user_id, name), unique (user_id, id)
);

-- A credit loads the card. Count spending only at the turnstile.
create table public.transit_card_entries (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid(),
  card_id bigint not null,
  day date not null,
  seq integer not null check (seq > 0),
  amount numeric not null check (amount <> 0),
  description text not null,
  category text not null default 'Public transport',
  note text,
  foreign key (user_id, card_id) references public.transit_cards(user_id, id) on delete cascade,
  unique (user_id, card_id, day, seq)
);

alter table public.transit_cards enable row level security;
alter table public.transit_card_entries enable row level security;
create policy own_cards on public.transit_cards to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_entries on public.transit_card_entries to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.transit_cards, public.transit_card_entries from public, anon, authenticated;
grant select, insert on public.transit_cards, public.transit_card_entries to authenticated;

create view public.transit_card_ledger with (security_invoker = true) as
select c.user_id, c.id card_id, c.name, c.currency, c.opening_balance,
       e.id, e.day, e.seq, e.description, e.amount,
       c.opening_balance + coalesce(sum(e.amount) over
         (partition by c.id order by e.day, e.seq), 0) balance
from public.transit_cards c left join public.transit_card_entries e
  on (e.user_id, e.card_id) = (c.user_id, c.id);
revoke all on public.transit_card_ledger from public, anon, authenticated;
grant select on public.transit_card_ledger to authenticated;

create function public.refresh_transit_expenses(p_user uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('transit:' || p_user::text, 0));
  delete from public.expenses where user_id = p_user and external_source = 'transit_card';
  insert into public.expenses
    (user_id, day, paid_day, account, external_source, external_id, description,
     amount, currency, usd, category, counted, extrapolated, note, paid_at)
  select e.user_id, e.day, e.day, c.name, 'transit_card', e.id::text, e.description,
         -e.amount, c.currency, -e.amount * public.usd_per_unit_on(c.currency, e.day),
         e.category, true, false, e.note, e.day::timestamp at time zone 'UTC'
  from public.transit_card_entries e join public.transit_cards c
    on (c.user_id, c.id) = (e.user_id, e.card_id)
  where e.user_id = p_user and e.amount < 0
  order by e.day, e.seq;
$$;
revoke all on function public.refresh_transit_expenses(uuid) from public, anon, authenticated;

create function public.transit_entry_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    delete from public.ride_legs where user_id = old.user_id and tx_source = 'transit_card'
      and tx_external_id = old.id::text;
    perform public.refresh_transit_expenses(old.user_id);
  else
    perform public.refresh_transit_expenses(new.user_id);
  end if;
  return null;
end $$;
revoke all on function public.transit_entry_changed() from public, anon, authenticated;
create trigger sync_fares after insert or update or delete on public.transit_card_entries
  for each row execute function public.transit_entry_changed();

-- Include fares on every rebuild, after bank-specific categorisation.
do $$
declare
  body text := pg_get_functiondef('public.refresh_expenses(uuid)'::regprocedure);
  marker text := 'select count(*) into n from expenses where user_id = p_user;';
begin
  if strpos(body, marker) = 0 then raise exception 'refresh_expenses changed'; end if;
  execute replace(body, marker, E'perform public.refresh_transit_expenses(p_user);\n  ' || marker);
end $$;
