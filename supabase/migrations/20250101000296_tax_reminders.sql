-- Monthly tax filings (07.12.2026): Georgian IE's small business declaration and its 1% for a month
-- are due by the 15th of the next one. A banner like a credit card's from remind_days before the due day,
-- red with 3 working days or fewer left. Paid is told by bank_transactions (a statement or a receipt):
-- every row out from paid_from on whose description matches paid_match (a regex) pays one month,
-- first_due's first, so a late or an early payment still pays its own month.
create table if not exists public.tax_reminders (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  first_due date not null check (extract(day from first_due) <= 28),
  paid_from date not null,
  remind_days smallint not null default 10,
  paid_match text not null,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
alter table public.tax_reminders enable row level security;
drop policy if exists "own tax reminders" on public.tax_reminders;
create policy "own tax reminders" on public.tax_reminders for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.tax_reminders to authenticated;
grant usage on sequence public.tax_reminders_id_seq to authenticated;

insert into public.tax_reminders (user_id, name, first_due, paid_from, remind_days, paid_match)
select distinct r.user_id, 'ИП Грузия: декларация малого бизнеса и 1% (rs.ge)', date '2026-12-15', date '2026-12-01', 10,
  'ხაზინ|შემოსავლების სამსახურ|საშემოსავლო|ბიუჯეტ|101001000|treasury|revenue service|rs\.ge'
from public.reminders r
on conflict (user_id, name) do nothing;
