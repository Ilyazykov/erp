-- A transfer between one's own accounts that so far only Sber's debit card statement has (26.12.2026, the user:
-- 150 RUB from Ozon Bank through the debit card onto the credit card). Ozon still held them, the card's debt hadn't
-- moved, and the two rows read as income and as spending. Now the side whose statement isn't in yet has a stand-in,
-- source 'estimate_transfer:<the card's account number, or the bank>', paired with Sber's row (Own accounts):
--   - out to one's own credit card: "перевод на карту 2202****5874", the number its statement's rows end with;
--   - out to / in from one's own account at another bank: "Перевод в T-Bank", "Озон Банк (Ozon)". From another person
--     Sber writes the name ("Перевод от П. Светлана ..."). Money out of a bank with a savings account that holds it
--     leaves that account (a sell in trades), else its cash.
-- It goes once the other side has a row of the sum (from the day before to 3 days after), or its statements run 7 days
-- past the transfer. Worked out on every capital refresh, before the pairs are matched. From 24.12.2026 on: the other
-- side of those before is in. The other way round (the other bank has it, Sber not yet): import-bank-csv's sberStandIns.

create or replace function public.refresh_sber_transfer_estimates(p_user uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  w record;
  src text;
  target text;
  acct text;
  prod text;
  saving text;
  keep text[] := '{}';
begin
  for w in
    select b.external_source, b.external_id, b.tx_date, b.tx_date::date as day, b.amount, upper(b.currency) as ccy, b.description,
           (regexp_match(b.description, '(?:перевод на карту|transfer to card)\s+\d{4}\*{4}(\d{4})', 'i'))[1] as card,
           case (regexp_match(b.description, '^(?:Перевод (?:в|из) |Transfer (?:to|from) )?(Озон Банк|Ozon Bank|T-Bank|Alfa-Bank|Yandex)\y'))[1]
             when 'Озон Банк' then 'Ozon Bank' when 'Ozon Bank' then 'Ozon Bank' when 'T-Bank' then 'T-Bank'
             when 'Alfa-Bank' then 'Alfa' when 'Yandex' then 'Yandex Bank' end as bank
    from bank_transactions b
    where b.user_id = p_user and b.account = 'Sber' and b.product = 'debit_card' and b.external_source like 'sber_csv:%'
      and not b.synthetic and b.amount <> 0 and b.tx_date >= '2026-12-24'
    order by b.tx_date, b.external_id
  loop
    target := null;
    if w.card is not null and w.amount < 0 then
      select c.external_source into target from bank_transactions c
      where c.user_id = p_user and c.account = 'Sber' and c.product = 'credit_card' and c.external_source like 'sber_csv:%'
        and c.description ~ ('\*{4}' || w.card || '\.?$')
      order by c.tx_date desc limit 1;
      acct := 'Sber'; prod := 'credit_card';
    elsif w.bank is not null then
      select w.bank into target where exists (
        select 1 from bank_transactions c where c.user_id = p_user and c.account = w.bank and left(coalesce(c.external_source, ''), 9) <> 'estimate_');
      acct := w.bank; prod := 'current_account';
    end if;
    continue when target is null;
    src := 'estimate_transfer:' || regexp_replace(target, '^sber_csv:', '');

    -- paired with a real row, or the user said it's no transfer
    continue when exists (
      select 1 from internal_transfers x
      where x.user_id = p_user
        and ((x.out_source = w.external_source and x.out_id = w.external_id and x.in_source not like 'estimate_transfer:%')
          or (x.in_source = w.external_source and x.in_id = w.external_id and x.out_source not like 'estimate_transfer:%')
          or (x.matched_by = 'rejected' and (x.out_id = w.external_id or x.in_id = w.external_id))));

    -- the other side has it (match_internal_transfers pairs the two next)
    continue when exists (
      select 1 from bank_transactions c
      where c.user_id = p_user and c.account = acct and not c.synthetic and upper(c.currency) = w.ccy and abs(c.amount + w.amount) < 0.005
        and (prod <> 'credit_card' or c.external_source = target)
        and left(coalesce(c.external_source, ''), 9) <> 'estimate_' and c.tx_date::date between w.day - 1 and w.day + 3
        and not exists (select 1 from internal_transfers x where x.user_id = p_user and x.matched_by <> 'rejected'
                        and ((x.out_source = c.external_source and x.out_id = c.external_id)
                          or (x.in_source = c.external_source and x.in_id = c.external_id))));
    continue when prod <> 'credit_card' and exists (
      select 1 from trades t
      where t.user_id = p_user and t.account = acct and t.ticker like 'SAVINGS:%' and upper(t.currency) = w.ccy
        and t.side = case when w.amount > 0 then 'sell' else 'buy' end and abs(t.quantity * t.price - abs(w.amount)) < 0.005
        and left(coalesce(t.external_source, ''), 9) <> 'estimate_' and t.trade_date between w.day - 1 and w.day + 3
        and not exists (select 1 from internal_transfers x where x.user_id = p_user and x.matched_by <> 'rejected'
                        and ((x.out_source = t.external_source and x.out_id = t.external_id)
                          or (x.in_source = t.external_source and x.in_id = t.external_id))));

    -- its statements are a week past it: not waiting any more
    continue when exists (
      select 1 from statement_uploads u
      where u.user_id = p_user and u.account = acct and u.kind = 'bank_csv' and u.period_to >= w.day + 7
        and (prod <> 'credit_card' or position(split_part(target, ':', 2) in u.file_name) > 0));

    keep := keep || (src || '|' || w.external_id);
    saving := null;
    if w.amount > 0 then
      select t.ticker into saving from trades t
      where t.user_id = p_user and t.account = acct and t.ticker like 'SAVINGS:%' and upper(t.currency) = w.ccy
        and not (coalesce(t.external_source, '') = src and t.external_id = w.external_id)
      group by t.ticker
      having sum(case t.side when 'buy' then t.quantity when 'sell' then -t.quantity else 0 end) >= w.amount
      order by sum(case t.side when 'buy' then t.quantity when 'sell' then -t.quantity else 0 end) desc limit 1;
    end if;
    if saving is not null then
      insert into trades (user_id, ticker, side, quantity, price, trade_date, currency, account, note, external_source, external_id, estimated)
      select p_user, saving, 'sell', w.amount, 1, w.day, w.ccy, acct, 'ESTIMATED: transfer to Sber, until the statement', src, w.external_id, true
      where not exists (select 1 from trades t where t.user_id = p_user and t.external_source = src and t.external_id = w.external_id);
      delete from bank_transactions where user_id = p_user and external_source = src and external_id = w.external_id;
    else
      insert into bank_transactions (user_id, account, tx_date, description, amount, currency, balance_after, product,
                                     synthetic, amount_approximate, note, external_source, external_id)
      values (p_user, acct, w.tx_date, 'ESTIMATED: transfer ' || case when w.amount > 0 then 'to' else 'from' end || ' Sber', -w.amount, w.ccy, 0, prod,
              false, false, 'ESTIMATED: Sber''s debit card has it, until the statement', src, w.external_id)
      on conflict (user_id, external_source, external_id) do nothing;
      delete from trades where user_id = p_user and external_source = src and external_id = w.external_id;
    end if;
    insert into internal_transfers (user_id, out_source, out_id, in_source, in_id, amount, currency, out_at, in_at, matched_by)
    select p_user, case when w.amount < 0 then w.external_source else src end, w.external_id,
           case when w.amount < 0 then src else w.external_source end, w.external_id, abs(w.amount), w.ccy, w.tx_date, w.tx_date, 'auto'
    where not exists (select 1 from internal_transfers x where x.user_id = p_user
                      and ((x.out_source = w.external_source and x.out_id = w.external_id)
                        or (x.in_source = w.external_source and x.in_id = w.external_id)))
    on conflict do nothing;
  end loop;

  -- the ones the statements have by now, their pairs first: the real rows are free to be matched
  delete from internal_transfers x
  where x.user_id = p_user and x.matched_by = 'auto'
    and ((x.out_source like 'estimate_transfer:%' and not (x.out_source || '|' || x.out_id = any (keep)))
      or (x.in_source like 'estimate_transfer:%' and not (x.in_source || '|' || x.in_id = any (keep))));
  delete from bank_transactions b
  where b.user_id = p_user and b.external_source like 'estimate_transfer:%' and not (b.external_source || '|' || b.external_id = any (keep));
  delete from trades t
  where t.user_id = p_user and t.external_source like 'estimate_transfer:%' and not (t.external_source || '|' || t.external_id = any (keep));

  -- each source's own running sum
  update bank_transactions b set balance_after = r.bal
  from (select id, sum(amount) over (partition by external_source, upper(currency) order by tx_date, id) as bal
        from bank_transactions where user_id = p_user and external_source like 'estimate_transfer:%') r
  where b.id = r.id and b.balance_after is distinct from r.bal;

  return coalesce(array_length(keep, 1), 0);
end $$;

revoke all on function public.refresh_sber_transfer_estimates(uuid) from public, anon, authenticated;

-- run after the cash deposits' (...354), before the pairs are matched
do $mig$
declare
  d text := pg_get_functiondef('public.run_capital_refresh_step()'::regprocedure);
  a text := $t$      perform refresh_cash_deposit_estimates(q.user_id);  -- migration ...354
$t$;
begin
  if position('migration ...358' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'run_capital_refresh_step: the cash deposits step not found'; end if;
  execute replace(d, a, a || $t$      perform refresh_sber_transfer_estimates(q.user_id);  -- migration ...358
$t$);
end $mig$;

select public.request_capital_refresh(q.user_id) from (select distinct user_id from public.capital_refresh_queue) q;
