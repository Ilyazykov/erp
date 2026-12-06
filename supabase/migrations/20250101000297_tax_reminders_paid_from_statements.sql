-- ...296 went out with a "готово" button (due_day, done_for). Paid is told by the statements and
-- receipts instead (see ...296's text): first_due, paid_from, paid_match.
alter table public.tax_reminders add column if not exists first_due date;
alter table public.tax_reminders add column if not exists paid_from date;
alter table public.tax_reminders add column if not exists paid_match text;

update public.tax_reminders set
  first_due = coalesce(first_due, date '2026-12-15'),
  paid_from = coalesce(paid_from, date '2026-12-01'),
  paid_match = coalesce(paid_match, 'ხაზინ|შემოსავლების სამსახურ|საშემოსავლო|ბიუჯეტ|101001000|treasury|revenue service|rs\.ge')
where name = 'ИП Грузия: декларация малого бизнеса и 1% (rs.ge)';

alter table public.tax_reminders alter column first_due set not null;
alter table public.tax_reminders alter column paid_from set not null;
alter table public.tax_reminders alter column paid_match set not null;
alter table public.tax_reminders drop constraint if exists tax_reminders_first_due_check;
alter table public.tax_reminders add constraint tax_reminders_first_due_check check (extract(day from first_due) <= 28);
alter table public.tax_reminders drop column if exists due_day;
alter table public.tax_reminders drop column if exists done_for;
