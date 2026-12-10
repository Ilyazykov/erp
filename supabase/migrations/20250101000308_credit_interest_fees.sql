-- The T-Bank Pro subscription (299 ₽ a month, "T-Bundle.pro" in the statement), taken off the
-- Credit interest tab's earnings: a cost of keeping card money on savings. Runs as the caller.
create or replace function public.credit_interest_fees()
returns table (day date, amount numeric)
language sql stable security invoker set search_path = public as $$
  select tx_date::date, -amount from bank_transactions
  where user_id = auth.uid() and account = 'T-Bank' and amount < 0 and description ilike '%T-Bundle.pro%'
    and tx_date >= '2025-08-01'
  order by 1;
$$;

revoke all on function public.credit_interest_fees() from public, anon;
grant execute on function public.credit_interest_fees() to authenticated;
