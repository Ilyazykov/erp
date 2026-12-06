-- The tax banner (...296-298) split in two (07.12.2026): filing the declaration and paying the tax.
-- kind 'declaration': due every month (a month without income too), done when "подана" sets
-- done_for to that due date -- the filing leaves no trace in the statements.
-- kind 'payment': due only for a month with income (a row in matching income_match from first_due's
-- month before on); each payment found (paid_match, ...296) pays the oldest such month. To be paid
-- pay_lead_workdays working days before the due day: the treasury gets the money up to 2 working days late.
alter table public.tax_reminders add column if not exists kind text not null default 'payment'
  check (kind in ('declaration', 'payment'));
alter table public.tax_reminders add column if not exists done_for date;
alter table public.tax_reminders add column if not exists income_match text;
alter table public.tax_reminders add column if not exists pay_lead_workdays smallint not null default 0;
alter table public.tax_reminders alter column paid_match drop not null;
alter table public.tax_reminders alter column paid_from drop not null;

update public.tax_reminders set
  name = 'ИП Грузия: оплатить 1% налога',
  link = 'https://www.rs.ge/ePaymentTabOne-EN',
  income_match = 'RemotePass',
  pay_lead_workdays = 2
where name = 'ИП Грузия: декларация малого бизнеса и 1% (rs.ge)';

insert into public.tax_reminders (user_id, name, kind, first_due, remind_days, done_for, link, hint)
select distinct t.user_id, 'ИП Грузия: подать месячную декларацию', 'declaration', date '2026-12-15', 10, date '2026-12-15',
  'https://eservices.rs.ge',
  E'eservices.rs.ge -> Declarations -> Monthly -> Small Business Income Declaration -> период {month} -> new return.\n'
  || E'Подавать и без дохода (нули).\n'
  || E'(20) доход за месяц в GEL: по курсу НБГ на день поступления на счёт TBC.\n'
  || E'(15) доход с начала года, этот месяц включительно.\n'
  || E'(27) Аджария = весь налог, пока юр. адрес ИП в Батуми.\n'
  || E'Остальное по нулям, (25) "не пользуюсь", пенсионный взнос не ставить.\n'
  || E'Save -> Next -> Send -> OK. Успех: рег. номер и SMS.'
from public.tax_reminders t
on conflict (user_id, name) do nothing;
