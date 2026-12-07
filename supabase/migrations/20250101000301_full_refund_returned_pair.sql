-- A refund of the whole purchase (the same merchant, account and currency, the same
-- amount back -- refund_of as step 5 finds it) is a pair that nets out: both go to
-- "Not counted" as Returned, not a purchase in its category and a negative row
-- under it (asked 03.11.2026, done by hand pair by pair since; PdfFiller 2 EUR of
-- 03.12.2025 and its refund stayed in Subscriptions, 08.12.2026).
--
-- refresh_expenses step 5a: such a refund, tied by the words (not by hand --
-- refund_manual ties are the user's: the 50 000 RUB loan of 12.08.2025 stays as it
-- is), with no pair yet, gets an internal_transfers pair of kind 'returned',
-- matched_by 'auto' (a rejected one for the same row in keeps it out: the unique
-- in-leg). Step 1 puts a pair's purchase in Returned; one categorized by hand is set
-- Returned here. Then the function runs again from the start, so this run's rows
-- are the pair's already (the second run finds no new pair: the refund is the
-- pair's leg in and leaves refund_rows).

do $mig$
declare
  d text := pg_get_functiondef('public.refresh_expenses(uuid)'::regprocedure);
  a text := $a$  update bank_transactions b set refund_of = 'unmatched'
  from refund_rows rr where b.id = rr.id and rr.says_refund and b.refund_of is null;
$a$;
  b text := $blk$  update bank_transactions b set refund_of = 'unmatched'
  from refund_rows rr where b.id = rr.id and rr.says_refund and b.refund_of is null;

  -- 5a. a refund of the whole purchase (migration ...301): a Returned pair, and the run again
  with np as (
    insert into internal_transfers (user_id, out_source, out_id, in_source, in_id, amount, currency, out_at, in_at, matched_by, kind)
    select p_user, o.external_source, o.external_id, rb.external_source, rb.external_id, rb.amount, upper(rb.currency),
           coalesce(o.authorized_at, o.tx_date), coalesce(rb.authorized_at, rb.tx_date), 'auto', 'returned'
    from refund_rows rr
    join bank_transactions rb on rb.id = rr.id and not rb.refund_manual and rb.refund_of is not null and rb.refund_of <> 'unmatched'
    join bank_transactions o on o.user_id = p_user and o.external_source || '|' || o.external_id = rb.refund_of
    where abs(o.amount + rb.amount) < 0.005
      and not exists (select 1 from internal_transfers x where x.user_id = p_user and x.matched_by <> 'rejected'
                      and x.out_source = o.external_source and x.out_id = o.external_id)
    on conflict do nothing
    returning out_source, out_id
  )
  update bank_transactions o set expense_category = 'Returned'
  from np where o.user_id = p_user and o.external_source = np.out_source and o.external_id = np.out_id;
  get diagnostics n = row_count;
  if n > 0 then return refresh_expenses(p_user); end if;
$blk$;
begin
  if position('5a. a refund of the whole purchase' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'refresh_expenses: the refunds'' unmatched step not found'; end if;
  execute replace(d, a, b);
end $mig$;

select request_capital_refresh(u.user_id) from (select distinct user_id from public.bank_transactions) u;
