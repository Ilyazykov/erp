-- The tax banner (...296) gets how to pay: link, the payment page, on the name; hint, a popup on hover.
-- {month} in hint is the period paid for, in English ("November 2026").
alter table public.tax_reminders add column if not exists link text;
alter table public.tax_reminders add column if not exists hint text;

update public.tax_reminders set
  link = 'https://www.rs.ge/ePaymentTabOne-EN',
  hint = E'Дешевле всего: rs.ge -> Tax payment on the Treasury Code -> Online Banking, 0.50 GEL.\n'
      || E'Не вышло: приложение TBC -> Transfers -> Treasury, ~1 GEL.\n'
      || E'Казначейский код 101001000, плательщик ИП 345733147.\n'
      || E'Назначение: 345733147 small business tax for {month}.\n'
      || E'Деньги идут до 2 рабочих дней: платить заранее.\n'
      || E'На следующий день проверить в кабинете rs.ge, что оплата пришла.'
where name = 'ИП Грузия: декларация малого бизнеса и 1% (rs.ge)';
