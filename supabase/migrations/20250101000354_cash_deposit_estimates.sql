-- Cash paid into a bank account, before the bank has it (25.12.2026, the user: 20 GBP of notes put
-- on Revolut -- "a temporary version for now, the exact time by itself with the statement, nothing
-- twice, a pair under Not counted"). The mirror of cash withdrawals (...281): the cash ledger has
-- "Cash deposited to Revolut" -20 GBP at once, the bank's row comes with the next sync or statement,
-- and till then the money was nowhere. Now each such row with no row of it in the bank yet has a
-- stand-in on that account, source estimate_cash:deposits, with its own running sum as the balance,
-- paired with the cash. Worked out on every capital refresh, before the pairs are matched.
-- It goes once the account has, from the day before to 6 days after, money in of the same sum in the
-- same currency (no exchange, fund, pocket or refund), or one that reads like a cash deposit and is
-- up to 5% less (a fee taken off) -- or once its own records run 7 days past the deposit. The bank's
-- row takes the stand-in's place in the pair: the API's first, then the statement's.
-- The time: the cash row's own guess ("~", authorized_approx) until the bank's row has a time (the
-- API gives the day only, the statement the time); then the bank's, its day too. One set by hand as
-- exact stays.
-- Only deposits from 24.12.2026 on: the bank's side of those before is in.

create or replace function public.refresh_cash_deposit_estimates(p_user uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  w record;
  hit record;
  used uuid[] := '{}';
  keep text[] := '{}';
begin
  for w in
    select c.id, c.external_source, c.external_id, c.tx_date, coalesce(c.authorized_on, c.tx_date::date) as day,
           coalesce(c.authorized_at, c.tx_date) as at, -c.amount as amount, upper(c.currency) as ccy, c.note,
           (regexp_match(c.description, '^Cash deposited to (.+)$'))[1] as account
    from bank_transactions c
    where c.user_id = p_user and c.account = 'cash' and c.external_source = 'cash_csv:on_hand'
      and not c.synthetic and c.amount < 0 and c.tx_date >= '2026-12-24'
      and c.description ~ '^Cash deposited to .+$'
    order by c.tx_date, c.external_id
  loop
    -- an account the bank rows don't know (a misspelt one): no stand-in
    continue when not exists (
      select 1 from bank_transactions b
      where b.user_id = p_user and b.account = w.account and left(coalesce(b.external_source, ''), 9) <> 'estimate_');

    select b.id, b.external_source, b.external_id, b.tx_date, b.authorized_on into hit
    from bank_transactions b
    cross join lateral (select b.description ~* '\ycash\y.*\y(deposit|top-?up)|\y(deposit|top-?up)\y.*\ycash\y|paypoint|post office' as reads) d
    where b.user_id = p_user and b.account = w.account and b.amount > 0 and not b.synthetic
      and upper(b.currency) = w.ccy
      and b.external_id is not null and left(coalesce(b.external_source, ''), 9) <> 'estimate_'
      and coalesce(b.authorized_on, b.tx_date::date) between w.day - 1 and w.day + 6
      and b.description !~* '^(pending: )?exchanged|flexible cash|savings|pocket|refund|interest'
      and not (b.id = any (used))
      and (abs(b.amount - w.amount) < 0.005 or (d.reads and b.amount < w.amount and b.amount >= w.amount * 0.95))
      -- not the other side of another transfer
      and not exists (select 1 from internal_transfers x where x.user_id = p_user and x.matched_by <> 'rejected'
                      and x.in_source = b.external_source and x.in_id = b.external_id
                      and not (x.out_source = w.external_source and x.out_id = w.external_id))
    order by d.reads desc, abs(coalesce(b.authorized_on, b.tx_date::date) - w.day), b.tx_date, b.id
    limit 1;
    if found then
      used := used || hit.id;
      -- the pair moves to the bank's row (one the user set or rejected stays)
      delete from internal_transfers
      where user_id = p_user and matched_by = 'auto' and out_source = w.external_source and out_id = w.external_id
        and (in_source, in_id) is distinct from (hit.external_source, hit.external_id);
      insert into internal_transfers (user_id, out_source, out_id, in_source, in_id, amount, currency, out_at, in_at, matched_by)
      select p_user, w.external_source, w.external_id, hit.external_source, hit.external_id, w.amount, w.ccy, w.tx_date, hit.tx_date, 'auto'
      where not exists (select 1 from internal_transfers x where x.user_id = p_user
                        and ((x.out_source = w.external_source and x.out_id = w.external_id)
                          or (x.in_source = hit.external_source and x.in_id = hit.external_id)))
      on conflict do nothing;
      if hit.authorized_on is null and to_char(hit.tx_date at time zone 'UTC', 'HH24:MI') <> '00:00' then
        update bank_transactions c
        set authorized_at = hit.tx_date, authorized_approx = false,
            authorized_on = nullif((hit.tx_date at time zone 'UTC')::date, (c.tx_date at time zone 'UTC')::date)
        where c.id = w.id and (c.authorized_at is null or c.authorized_approx);
      end if;
      continue;
    end if;

    -- the bank's records are a week past it: not waiting for it any more
    continue when exists (
      select 1 from bank_transactions b
      where b.user_id = p_user and b.account = w.account and not b.synthetic
        and left(coalesce(b.external_source, ''), 9) <> 'estimate_'
        and coalesce(b.external_source, '') not in ('receipt_csv', 'openbanking_revolut_invest')
        and b.tx_date::date >= w.day + 7);

    keep := keep || w.external_id;
    insert into bank_transactions as t (user_id, account, tx_date, description, amount, currency, balance_after,
                                        synthetic, amount_approximate, note, external_source, external_id)
    values (p_user, w.account, w.at, 'ESTIMATED: cash deposit', w.amount, w.ccy, 0, false, false,
            'ESTIMATED: a cash deposit in the cash ledger, until the bank has it -- ' || coalesce(w.note, ''),
            'estimate_cash:deposits', w.external_id)
    on conflict (user_id, external_source, external_id) do update
      set account = excluded.account, tx_date = excluded.tx_date, amount = excluded.amount,
          currency = excluded.currency, note = excluded.note
      where (t.account, t.tx_date, t.amount, t.currency, t.note)
        is distinct from (excluded.account, excluded.tx_date, excluded.amount, excluded.currency, excluded.note);
    insert into internal_transfers (user_id, out_source, out_id, in_source, in_id, amount, currency, out_at, in_at, matched_by)
    select p_user, w.external_source, w.external_id, 'estimate_cash:deposits', w.external_id, w.amount, w.ccy, w.tx_date, w.at, 'auto'
    where not exists (select 1 from internal_transfers x where x.user_id = p_user
                      and x.out_source = w.external_source and x.out_id = w.external_id)
    on conflict do nothing;
  end loop;

  delete from bank_transactions
  where user_id = p_user and external_source = 'estimate_cash:deposits' and not (external_id = any (keep));

  -- the source's own running sum, per account and currency
  update bank_transactions b set balance_after = r.bal
  from (select id, sum(amount) over (partition by account, upper(currency) order by tx_date, id) as bal
        from bank_transactions where user_id = p_user and external_source = 'estimate_cash:deposits') r
  where b.id = r.id and b.balance_after is distinct from r.bal;

  return coalesce(array_length(keep, 1), 0);
end $$;

revoke all on function public.refresh_cash_deposit_estimates(uuid) from public, anon, authenticated;

-- run after the withdrawals' (...281), before the pairs are matched
do $mig$
declare
  d text := pg_get_functiondef('public.run_capital_refresh_step()'::regprocedure);
  a text := $t$      perform refresh_cash_withdrawal_estimates(q.user_id);  -- migration ...281
$t$;
begin
  if position('migration ...354' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'run_capital_refresh_step: the withdrawals step not found'; end if;
  execute replace(d, a, a || $t$      perform refresh_cash_deposit_estimates(q.user_id);  -- migration ...354
$t$);
end $mig$;

-- a deposit already in the ledger gets its stand-in now
select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.capital_refresh_queue) q;
