-- Monthly tax filings (07.12.2026): Georgian IE's small business declaration and its 1% for a month
-- are due by the 15th of the next one. A banner like a credit card's from remind_days before due_day,
-- red with 3 working days or fewer left, until "готово" sets done_for to that due date.
create table if not exists public.tax_reminders (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  due_day smallint not null check (due_day between 1 and 28),
  remind_days smallint not null default 10,
  done_for date,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
alter table public.tax_reminders enable row level security;
drop policy if exists "own tax reminders" on public.tax_reminders;
create policy "own tax reminders" on public.tax_reminders for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.tax_reminders to authenticated;
grant usage on sequence public.tax_reminders_id_seq to authenticated;

insert into public.tax_reminders (user_id, name, due_day, remind_days)
select distinct r.user_id, 'ИП Грузия: декларация малого бизнеса и 1% (rs.ge)', 15, 10
from public.reminders r
on conflict (user_id, name) do nothing;
