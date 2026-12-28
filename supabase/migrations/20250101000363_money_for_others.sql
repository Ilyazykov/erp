-- Money on my accounts that isn't mine (the user, 28.12.2026): 1111 EUR came on 25.11.2025 for an iPhone bought
-- in Dubai on 29.11 for the one who sent it (4699 AED, migration ...138). Neither income nor spending, but the capital
-- counted it as mine while it lay in Revolut's euro fund. One row a sum: where it lay and on which days (the
-- first and the last day it's in capital_daily); the capital is less by it on those days. The investments' result
-- (investment_daily) isn't: there the fund's buy and sale count it both in and out.
create table if not exists public.money_for_others (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  account text not null,
  ticker text not null,           -- the holding it lay in, as in capital_daily
  instrument_type text not null,
  currency text not null,
  amount numeric not null check (amount > 0),
  from_day date not null,
  to_day date not null check (to_day >= from_day),
  note text,
  unique (user_id, account, ticker, from_day)
);
alter table public.money_for_others enable row level security;
drop policy if exists "own money for others" on public.money_for_others;
create policy "own money for others" on public.money_for_others for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop trigger if exists capital_dirty_ins on public.money_for_others;
drop trigger if exists capital_dirty_upd on public.money_for_others;
drop trigger if exists capital_dirty_del on public.money_for_others;
create trigger capital_dirty_ins after insert on public.money_for_others referencing new table as new_rows
  for each statement execute function public.capital_dirty_trigger('(j->>''from_day'')::date', 'user');
create trigger capital_dirty_upd after update on public.money_for_others referencing old table as old_rows new table as new_rows
  for each statement execute function public.capital_dirty_trigger('(j->>''from_day'')::date', 'user');
create trigger capital_dirty_del after delete on public.money_for_others referencing old table as old_rows
  for each statement execute function public.capital_dirty_trigger('(j->>''from_day'')::date', 'user');

do $mig$
declare
  def text := pg_get_functiondef('public.refresh_capital_daily(uuid,date,date)'::regprocedure);
  a text := $x$    select r.day, 'real estate', 'REAL_ESTATE:' || r.name,$x$;
  b text := $x$    -- someone else's money lying here: migration ...363
    select d.day, h.account, h.ticker, h.instrument_type, upper(h.currency), -h.amount * fx.rate
    from public.money_for_others h
    join days d on d.day between h.from_day and h.to_day
    left join fx on fx.currency = upper(h.currency) and fx.day = d.day
    where h.user_id = p_user
    union all
$x$;
begin
  if position('migration ...363' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 then
    raise exception 'refresh_capital_daily: the real estate rows not found exactly once';
  end if;
  execute replace(def, a, b || a);
end
$mig$;

do $mig$
declare
  def text := pg_get_functiondef('public.refresh_investment_daily(uuid)'::regprocedure);
  a text := 'select c.day, sum(c.value_usd) as value';
  b text := $x$select c.day, sum(c.value_usd)
           -- someone else's money, taken off capital_daily, is in what was put in: migration ...363
           + coalesce((select sum(h.amount * case when upper(h.currency) = 'USD' then 1 else
                 (select f.usd_per_unit from fx_history f where f.currency = upper(h.currency) and f.day <= c.day order by f.day desc limit 1) end)
               from public.money_for_others h
               where h.user_id = p_user and c.day between h.from_day and h.to_day and h.instrument_type <> 'cash'), 0) as value$x$;
begin
  if position('migration ...363' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 then
    raise exception 'refresh_investment_daily: the day''s value not found exactly once';
  end if;
  execute replace(def, a, b);
end
$mig$;

-- in the fund (counted) from the 26th; sold and spent on the 29th
insert into public.money_for_others (user_id, account, ticker, instrument_type, currency, amount, from_day, to_day, note)
select user_id, 'Revolut', 'IE000AZVL3K0', 'liquid', 'EUR', 1111, '2025-11-26', '2025-11-28', 'an iPhone for a friend, bought on 29.11.2025'
from public.bank_transactions
where account = 'Revolut' and external_id = '2025-11-29 10:29:01:Istyle Computers Llc Du:-4699:AED'
on conflict do nothing;

select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.capital_refresh_queue) q;
