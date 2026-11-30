-- A spending the employer will pay back with a salary still to come (01.12.2026, the user: the
-- 118 USD of "Anthropic* Claude Sub", 20.11.2026 -- out of December's salary). A reimbursement
-- (...273) needed its payment in already. Now it can wait for one: no payment yet, but the month of
-- the salary (expected_month, its first day) and the account it comes to (expected_account). The
-- spending isn't counted meanwhile (its category, set by hand, as for the others); once the salary
-- is in, its part is taken off the income and the pair shows, as before.
-- The payment, looked for on every refresh: a Salary row of that account from the month's first day
-- to the 10th of the next month (a late one) -- the day with the most salary; of its rows the
-- smallest that holds the part (the additions come as a payment of their own, next to the fixed
-- one: 2 694.80 and 5 700 USD on 26.11.2026). It may change while the month's payments come in.
-- And a reimbursement keeps to its spending when the bank's row changes its key (an Open Banking
-- row the statement takes over): the spending's account, day and amount are kept (out_account,
-- out_day, out_amount), and once the row is gone the nearest one like it within 3 days takes its
-- place -- as the labels go over (handOver, _shared/openbanking_rows.ts).

alter table public.reimbursements alter column in_source drop not null;
alter table public.reimbursements alter column in_id drop not null;
alter table public.reimbursements
  add column if not exists expected_month date,
  add column if not exists expected_account text,
  add column if not exists out_account text,
  add column if not exists out_day date,
  add column if not exists out_amount numeric;
alter table public.reimbursements drop constraint if exists reimbursements_in_check;
alter table public.reimbursements add constraint reimbursements_in_check check (
  (in_source is null) = (in_id is null)
  and (expected_month is null) = (expected_account is null)
  and (in_id is not null or expected_month is not null));

create or replace function public.link_reimbursements(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
  hit record;
begin
  for r in select * from reimbursements where user_id = p_user order by id loop
    -- the spending's row: what to know it by, or the row that took its place
    select b.account, coalesce(b.authorized_on, b.tx_date::date) as day, b.amount into hit
    from bank_transactions b
    where b.user_id = p_user and b.external_source = r.out_source and b.external_id = r.out_id;
    if found then
      update reimbursements set out_account = hit.account, out_day = hit.day, out_amount = hit.amount
      where id = r.id and (out_account, out_day, out_amount) is distinct from (hit.account, hit.day, hit.amount);
    elsif r.out_account is not null then
      select b.external_source, b.external_id into hit
      from bank_transactions b
      where b.user_id = p_user and b.account = r.out_account and b.amount = r.out_amount and not b.synthetic
        and b.external_id is not null and left(coalesce(b.external_source, ''), 9) <> 'estimate_'
        and upper(b.currency) = upper(r.currency)
        and abs(coalesce(b.authorized_on, b.tx_date::date) - r.out_day) <= 3
        and not exists (select 1 from reimbursements x where x.user_id = p_user
                        and x.out_source = b.external_source and x.out_id = b.external_id)
      order by abs(coalesce(b.authorized_on, b.tx_date::date) - r.out_day), b.tx_date, b.id
      limit 1;
      if found then
        update reimbursements set out_source = hit.external_source, out_id = hit.external_id where id = r.id;
      end if;
    end if;

    -- the salary it waits for (none in yet, or that row gone: waiting again)
    continue when r.expected_month is null;
    with pay as (
      select b.external_source, b.external_id, b.tx_date, b.tx_date::date as day,
             b.amount * usd_per_unit_on(b.currency, b.tx_date::date) as usd,
             r.amount * usd_per_unit_on(r.currency, b.tx_date::date) as part
      from bank_transactions b
      where b.user_id = p_user and b.account = r.expected_account and b.amount > 0 and not b.synthetic
        and b.income_category = 'Salary' and b.external_id is not null
        and b.tx_date::date >= r.expected_month
        and b.tx_date::date < (r.expected_month + interval '1 month' + interval '10 days')::date
    ), best as (
      select day from pay group by day having bool_or(usd >= part) order by sum(usd) desc, day limit 1
    )
    select p.external_source, p.external_id into hit
    from pay p join best on best.day = p.day
    where p.usd >= p.part
    order by p.usd, p.tx_date, p.external_id
    limit 1;
    if not found then
      update reimbursements set in_source = null, in_id = null where id = r.id and in_id is not null;
    else
      update reimbursements set in_source = hit.external_source, in_id = hit.external_id
      where id = r.id and (in_source, in_id) is distinct from (hit.external_source, hit.external_id);
    end if;
  end loop;
end $$;
revoke all on function public.link_reimbursements(uuid) from public, anon, authenticated;

-- in refresh_income: the kinds (Salary) are set, the tab's rows not written yet (refresh_not_counted,
-- the pairs, runs after it)
do $mig$
declare
  d text := pg_get_functiondef('public.refresh_income(uuid)'::regprocedure);
  a text := $t$  -- 2. the rows of the tab
  delete from income where user_id = p_user;$t$;
begin
  if position('migration ...284' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'refresh_income: step 2 not found'; end if;
  execute replace(d, a, $t$  -- the spendings to be paid back: the salary each waits for
  perform link_reimbursements(p_user);  -- migration ...284

$t$ || a);
end $mig$;

-- Claude, 118 USD, 20.11.2026 (Revolut): out of December's RemotePass salary
insert into public.reimbursements (user_id, out_source, out_id, amount, currency, expected_month, expected_account)
select o.user_id, o.external_source, o.external_id, -o.amount, upper(o.currency), date '2026-12-01', 'RemotePass'
from public.bank_transactions o
where o.account = 'Revolut' and o.amount = -118 and upper(o.currency) = 'USD' and o.description ~* 'anthropic|claude'
  and coalesce(o.authorized_on, o.tx_date::date) between '2026-11-19' and '2026-11-21'
  and left(o.external_source, 9) <> 'estimate_'
order by o.tx_date limit 1
on conflict do nothing;
update public.bank_transactions o set expense_category = 'Own accounts', expense_manual = true,
  expense_note = coalesce(o.expense_note, 'компенсируется с декабрьской зарплаты')
from public.reimbursements rm
where rm.expected_month = '2026-12-01' and rm.user_id = o.user_id and rm.out_source = o.external_source and rm.out_id = o.external_id;

select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.capital_refresh_queue) q;
