-- A cash withdrawal's charge on the bank account, estimated until the bank has it (01.12.2026, the
-- user: the cash file must be uploadable without waiting for the statement). The cash ledger has a
-- withdrawal at once, from the ATM's receipt ("Cash withdrawn from Revolut (ATM)" +400 USD), its
-- bank's row only with the next sync or statement, so till then the money counted twice. Now each
-- withdrawal of the ledger with no row of it in the bank yet has stand-in rows on that account,
-- source estimate_cash:withdrawals (as estimate_card:cryptocom, ...275), with their own running
-- minus as the balance: the sum, which pairs with the cash, and the ATM's fee by itself. Worked
-- out on every capital refresh (an upload and a sync ask for one); only what changed is written.
-- They go once the account has, from the day before to 6 days after:
--   - the sum with the fee, to the cent, in the same currency (not a transfer or an exchange); or
--   - a row that reads like a withdrawal or names the ATM's bank: the sum to the cent, or up to 5%
--     off the sum with the fee in dollars (charged in another currency);
-- or once its own records run 7 days past the withdrawal: whatever the bank's row looks like, it's
-- in by then. The bank's row is paired with the cash here: match_internal_transfers pairs equal
-- sums only, and 407.20 for 400 in cash would be 407.20 spent.
-- Where a fee is from (asked the same day): it's a row of Fees of its own, named by the ATM's bank
-- and the withdrawal -- "Bank of Georgia ATM fee (400 USD withdrawal)" -- in the stand-ins and once
-- the bank has it (add_withdrawal_fees). The fee and the bank are the ledger row's note's:
-- "Bank of Georgia ATM10954, ...: 400 USD + 7.20 USD commission".
-- Only withdrawals from 30.11.2026 on: the bank's side of those before is in.

create or replace function public.cash_withdrawal_fee(p_note text, p_ccy text)
returns numeric language sql immutable set search_path = public as $$
  select coalesce((regexp_match(p_note, '\+ ([0-9]+(?:\.[0-9]+)?) ' || upper(p_ccy) || ' commission'))[1]::numeric, 0)
$$;
create or replace function public.cash_withdrawal_atm(p_note text)
returns text language sql immutable set search_path = public as $$
  select (regexp_match(p_note, '^([^,:"]{2,40}) ATM[0-9]*\y'))[1]
$$;
create or replace function public.cash_withdrawal_fee_name(p_note text, p_amount numeric, p_ccy text)
returns text language sql immutable set search_path = public as $$
  select coalesce(cash_withdrawal_atm(p_note) || ' ', '') || 'ATM fee (' || trim_scale(p_amount) || ' ' || upper(p_ccy) || ' withdrawal)'
$$;

create or replace function public.refresh_cash_withdrawal_estimates(p_user uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  w record;
  hit record;
  used uuid[] := '{}';
  keep text[] := '{}';
  usd numeric;
begin
  for w in
    select c.external_source, c.external_id, c.tx_date, c.tx_date::date as day, c.amount, upper(c.currency) as ccy, c.note,
           (regexp_match(c.description, '^Cash withdrawn from (.+) \(ATM\)$'))[1] as account,
           cash_withdrawal_fee(c.note, c.currency) as fee,
           lower(cash_withdrawal_atm(c.note)) as atm
    from bank_transactions c
    where c.user_id = p_user and c.account = 'cash' and c.external_source = 'cash_csv:on_hand'
      and not c.synthetic and c.amount > 0 and c.tx_date >= '2026-11-30'
      and c.description ~ '^Cash withdrawn from .+ \(ATM\)$'
    order by c.tx_date, c.external_id
  loop
    -- an account the bank rows don't know (a misspelt one): no stand-in
    continue when not exists (
      select 1 from bank_transactions b
      where b.user_id = p_user and b.account = w.account and left(coalesce(b.external_source, ''), 9) <> 'estimate_');

    usd := (w.amount + w.fee) * usd_per_unit_on(w.ccy, w.day);
    select b.id, b.external_source, b.external_id, b.tx_date into hit
    from bank_transactions b
    cross join lateral (
      select b.description ~* '\yatm[0-9]*\y|cash withdraw|withdraw.*\ycash\y|^cash at |para çekme|gotovinska isplata|снятие налич'
        or coalesce(position(w.atm in lower(b.description)) > 0, false) as reads
    ) d
    where b.user_id = p_user and b.account = w.account and b.amount < 0 and not b.synthetic
      and b.external_id is not null and left(coalesce(b.external_source, ''), 9) <> 'estimate_'
      and coalesce(b.authorized_on, b.tx_date::date) between w.day - 1 and w.day + 6
      and not (b.id = any (used))
      and ((w.fee > 0 and upper(b.currency) = w.ccy and abs(-b.amount - w.amount - w.fee) < 0.005
            and b.description !~* '^(pending: )?(to|exchanged|transfer)\y')
        or (d.reads and upper(b.currency) = w.ccy and abs(-b.amount - w.amount) < 0.005)
        or (d.reads and abs(-b.amount * usd_per_unit_on(b.currency, b.tx_date::date) - usd) <= usd * 0.05))
    order by (upper(b.currency) = w.ccy) desc, d.reads desc,
      abs(coalesce(b.authorized_on, b.tx_date::date) - w.day), b.tx_date, b.id
    limit 1;
    if found then
      used := used || hit.id;
      -- the cash paired with it, in place of its stand-in (a pair the user set or rejected stays)
      delete from internal_transfers
      where user_id = p_user and matched_by = 'auto' and in_source = w.external_source and in_id = w.external_id
        and out_source = 'estimate_cash:withdrawals';
      insert into internal_transfers (user_id, out_source, out_id, in_source, in_id, amount, currency, out_at, in_at, matched_by)
      select p_user, hit.external_source, hit.external_id, w.external_source, w.external_id, w.amount, w.ccy, hit.tx_date, w.tx_date, 'auto'
      where not exists (select 1 from internal_transfers x where x.user_id = p_user
                        and x.out_source = hit.external_source and x.out_id = hit.external_id)
      on conflict do nothing;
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
    if w.fee > 0 then keep := keep || (w.external_id || ':fee'); end if;
    insert into bank_transactions as t (user_id, account, tx_date, description, amount, currency, balance_after,
                                        synthetic, amount_approximate, note, external_source, external_id)
    select p_user, w.account, w.tx_date, 'ESTIMATED: ' || v.descr, -v.amount, w.ccy, 0, false, true,
           'ESTIMATED: the charge of a cash withdrawal in the cash ledger, until the bank has it -- ' || coalesce(w.note, ''),
           'estimate_cash:withdrawals', v.xid
    from (values ('cash withdrawal', w.amount, w.external_id),
                 (cash_withdrawal_fee_name(w.note, w.amount, w.ccy), w.fee, w.external_id || ':fee')) v(descr, amount, xid)
    where v.amount > 0
    on conflict (user_id, external_source, external_id) do update
      set account = excluded.account, tx_date = excluded.tx_date, description = excluded.description,
          amount = excluded.amount, currency = excluded.currency, note = excluded.note
      where (t.account, t.tx_date, t.description, t.amount, t.currency, t.note)
        is distinct from (excluded.account, excluded.tx_date, excluded.description, excluded.amount, excluded.currency, excluded.note);
  end loop;

  delete from bank_transactions
  where user_id = p_user and external_source = 'estimate_cash:withdrawals' and not (external_id = any (keep));

  -- the source's own running minus, per account and currency
  update bank_transactions b set balance_after = r.bal
  from (select id, sum(amount) over (partition by account, upper(currency) order by tx_date, external_id) as bal
        from bank_transactions where user_id = p_user and external_source = 'estimate_cash:withdrawals') r
  where b.id = r.id and b.balance_after is distinct from r.bal;

  return coalesce(array_length(keep, 1), 0);
end $$;

-- The fees of the withdrawals the bank has, as rows of Fees (in refresh_expenses, after the
-- exchanges' losses):
--   - charged with the sum (407.20 for 400): the ATM's fee, and what's over it -- the bank's own;
--   - charged in another currency: the ATM's fee, out of that pair's "Lost on the exchange" row;
--   - charged by itself: the bank's row is there already, its description says whose fee it is
create or replace function public.add_withdrawal_fees(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  p record;
  over numeric;
  atm numeric;
  lost numeric;
begin
  for p in
    select o.account, o.external_source, o.external_id, coalesce(o.authorized_on, o.tx_date::date) as day,
           -o.amount as out_amount, upper(o.currency) as out_ccy, c.amount, upper(c.currency) as ccy, c.tx_date::date as cash_day,
           cash_withdrawal_fee(c.note, c.currency) as fee,
           cash_withdrawal_fee_name(c.note, c.amount, c.currency) as fee_name
    from internal_transfers it
    join bank_transactions c on c.user_id = it.user_id and c.external_source = it.in_source and c.external_id = it.in_id
    join bank_transactions o on o.user_id = it.user_id and o.external_source = it.out_source and o.external_id = it.out_id
    where it.user_id = p_user and it.matched_by <> 'rejected' and it.kind = 'transfer'
      and c.account = 'cash' and c.external_source = 'cash_csv:on_hand' and c.tx_date >= '2026-11-30'
      and c.description ~ '^Cash withdrawn from .+ \(ATM\)$'
      and o.amount < 0 and left(o.external_source, 9) <> 'estimate_'
  loop
    if p.out_ccy = p.ccy then
      over := p.out_amount - p.amount;
      continue when over > p.amount / 3;
      atm := greatest(0, least(over, p.fee));
      insert into expenses (user_id, day, paid_day, account, external_source, external_id, description, amount, currency, usd, category, counted)
      select p_user, p.day, p.day, p.account, p.external_source, p.external_id, v.descr, v.amount, p.ccy,
             v.amount * usd_per_unit_on(p.ccy, p.day), 'Fees', true
      from (values (p.fee_name, atm),
                   (p.account || ' withdrawal fee (' || trim_scale(p.amount) || ' ' || p.ccy || ' withdrawal)', over - atm)) v(descr, amount)
      where v.amount >= 0.005;
      if over < 0.005 and p.fee > 0 then
        update expenses set description = description || ' -- ' || p.fee_name
        where id = (
          select e.id from expenses e
          where e.user_id = p_user and e.account = p.account and e.currency = p.ccy and e.category = 'Fees' and e.counted
            and abs(e.amount - p.fee) < 0.005 and e.day between p.cash_day - 1 and p.cash_day + 6
            and left(e.external_source, 9) <> 'estimate_' and position('ATM fee (' in e.description) = 0
            and e.description ~* '\yfees?\y|commission|\yatm'
          order by abs(e.day - p.cash_day), e.id limit 1);
      end if;
    elsif p.fee > 0 then
      atm := p.fee * usd_per_unit_on(p.ccy, p.day);
      select e.usd into lost from expenses e
      where e.user_id = p_user and e.external_source = p.external_source and e.external_id = p.external_id
        and e.description like 'Lost on the exchange: %';
      if lost > atm + 0.005 then
        update expenses set amount = amount * (1 - atm / lost), usd = usd - atm
        where user_id = p_user and external_source = p.external_source and external_id = p.external_id
          and description like 'Lost on the exchange: %';
      else
        delete from expenses
        where user_id = p_user and external_source = p.external_source and external_id = p.external_id
          and description like 'Lost on the exchange: %';
      end if;
      insert into expenses (user_id, day, paid_day, account, external_source, external_id, description, amount, currency, usd, category, counted)
      values (p_user, p.day, p.day, p.account, p.external_source, p.external_id, p.fee_name, p.fee, p.ccy, atm, 'Fees', true);
    end if;
  end loop;
end $$;

revoke all on function public.refresh_cash_withdrawal_estimates(uuid) from public, anon, authenticated;
revoke all on function public.add_withdrawal_fees(uuid) from public, anon, authenticated;

-- the stand-ins: run with the card's estimates (...275), before the pairs are matched
do $mig$
declare
  d text := pg_get_functiondef('public.run_capital_refresh_step()'::regprocedure);
  a text := $t$      perform refresh_card_estimates(q.user_id);  -- migration ...275
$t$;
begin
  if position('migration ...281' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'run_capital_refresh_step: the card estimates step not found'; end if;
  execute replace(d, a, a || $t$      perform refresh_cash_withdrawal_estimates(q.user_id);  -- migration ...281
$t$);
end $mig$;

-- the fees: in refresh_expenses, after step 3
do $mig$
declare
  d text := pg_get_functiondef('public.refresh_expenses(uuid)'::regprocedure);
  a text := '  -- 3b. an exchange within a bank';
begin
  if position('migration ...281' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'refresh_expenses: step 3b not found'; end if;
  execute replace(d, a, $t$  -- 3a. the fees of cash withdrawals
  perform add_withdrawal_fees(p_user);  -- migration ...281

$t$ || a);
end $mig$;

-- a withdrawal uploaded before this gets its stand-in now
select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.capital_refresh_queue) q;
