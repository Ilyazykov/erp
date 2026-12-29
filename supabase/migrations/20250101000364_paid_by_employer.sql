-- The rides Wheely paid for (its corporate account, 29.12.2026, the user): each a row out and a compensation of the
-- same sum in, on an account of their own (wheely_csv:company). A category of its own, Paid by employer, neither
-- spending nor income: the pairs show under "Not counted", apart from the salary.
create or replace function public.expense_not_spending(p_label text) returns boolean
language sql immutable as $$
  select p_label = any (array['Own accounts', 'Returned', 'Investments', 'Funds & savings',
                              'Currency exchange', 'To cash', 'Crypto', 'Bought for others', 'Paid by employer'])
$$;

select public.request_capital_refresh(q.user_id)
from (select distinct user_id from public.bank_transactions where external_source = 'wheely_csv:company') q;
