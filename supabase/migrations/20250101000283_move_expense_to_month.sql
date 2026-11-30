-- A payment counted whole in another month (01.12.2026, the user: the Tbilisi flat's 350 USD paid in
-- cash on 29.10.2026 is November's rent). A payment could be spread over months (expense_spread_months
-- > 1, from expense_spread_from), not moved to one. Now expense_spread_months may be 1: the spending
-- is on expense_spread_from's day, its description says when it was paid ("-- paid 2026-10-29"). The
-- payment itself keeps its date: the balance, the capital, and the expenses by the day paid.
-- And a reimbursement's row in the income (...280) goes by what was bought when the spending has a
-- receipt: "Paid back: Claude Pro - Monthly (11.11.2026)", not the statement's "SANAL POS ALIŞVERİŞ
-- KART NO: ... APPLE.COM/BILL ...".

alter table public.bank_transactions drop constraint if exists bank_transactions_expense_spread_months_check;
alter table public.bank_transactions add constraint bank_transactions_expense_spread_months_check
  check (expense_spread_months >= 1);

do $mig$
declare
  d text := pg_get_functiondef('public.refresh_expenses(uuid)'::regprocedure);
  a1 text := $t$         case when o.parts > 1 and o.counted_row
           then (make_date($t$;
  b1 text := $t$         -- one part with a first day: moved to that month (migration ...283)
         case when (o.parts > 1 or o.expense_spread_from is not null) and o.counted_row
           then (make_date($t$;
  a2 text := $t$              else o.description end,
         o.amt / case$t$;
  b2 text := $t$              when o.expense_spread_from is not null and o.counted_row then o.description || ' -- paid ' || o.d
              else o.description end,
         o.amt / case$t$;
begin
  if position('migration ...283' in d) > 0 then return; end if;
  if position(a1 in d) = 0 or position(a2 in d) = 0 then raise exception 'refresh_expenses: the day or the description not found'; end if;
  execute replace(replace(d, a1, b1), a2, b2);
end $mig$;

do $mig$
declare
  d text := pg_get_functiondef('public.refresh_income(uuid)'::regprocedure);
  a text := $t$         'Paid back: ' || coalesce(o.description, rm.out_id) || $t$;
  b text := $t$         -- by what was bought, when there's a receipt (migration ...283)
         'Paid back: ' || coalesce(
           (select string_agg(split_part(coalesce(ri.name_en, ri.name_printed), ' · ', 1), ', ' order by ri.line_no)
            from receipts_active ra join receipt_items ri on ri.receipt_id = ra.id
            where ra.user_id = rm.user_id and ra.tx_source = rm.out_source and ra.tx_external_id = rm.out_id),
           o.description, rm.out_id) || $t$;
begin
  if position('migration ...283' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'refresh_income: the paid back rows not found'; end if;
  execute replace(d, a, b);
end $mig$;

-- the flat in Tbilisi: 350 USD paid on 29.10.2026, for November
update public.bank_transactions set expense_spread_months = 1, expense_spread_from = '2026-11-01'
where account = 'cash' and external_source = 'cash_csv:on_hand' and amount = -350 and upper(currency) = 'USD'
  and tx_date::date = '2026-10-29' and description = 'Paid the flat rent in cash (Tbilisi)';

select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.capital_refresh_queue) q;
