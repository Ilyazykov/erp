-- A row an upload replaces under another key keeps what was set on it by hand (08.12.2026).
--
-- A statement covering old days, a pending hold turning into the booked row, the Open Banking
-- row giving way to the statement's: the old row is deleted and a new one comes with another
-- key (the description, the time, the balance or the source differ). save_manual_category kept
-- the old row's labels under the old key only, so they came back only to a row with that very
-- key: 62 such snapshots never came back ("каша и чай", ALOHA -25 GEL, 04.11.2026). And what
-- points at a row by its key -- a receipt, a transfer pair set or rejected by hand, a refund of
-- a shared bill (refund_of), a person, a chain, an exclusion -- was left pointing at nothing;
-- match_receipts then dropped the receipt's link, and a receipt of a shared bill (my part of
-- it) found no payment of its total and became a new '<unknown>' expense.
--
-- Now:
--  * the snapshot of a deleted row also keeps refund_of, refund_manual, amount_approximate and
--    what the row was (account, day, time, amount, currency, description), and it is taken
--    when anything points at the row too, labelled or not;
--  * reattach_moved_rows: a snapshot whose key no row has after an upload finds the row that
--    took its place -- the same account, currency and amount, 3 days apart at most, the same
--    description first, then the nearest day and time; a tie is left alone -- gives it the
--    labels it lacks and moves every reference from the old key to it. It runs before
--    match_receipts unlinks a receipt and before each refresh's expenses;
--  * match_receipts doesn't unlink a receipt of a shared bill (bill_total set: linked by hand),
--    nor, for 7 days, one whose payment was deleted by an upload (its row may come later).

alter table public.manual_categories
  add column if not exists refund_of text,
  add column if not exists refund_manual boolean,
  add column if not exists amount_approximate boolean,
  add column if not exists account text,
  add column if not exists tx_day date,
  add column if not exists tx_at timestamptz,
  add column if not exists amount numeric,
  add column if not exists currency text,
  add column if not exists description text;

-- the lookups the snapshot trigger makes for each deleted row
create index if not exists internal_transfers_user_out on public.internal_transfers (user_id, out_source, out_id);
create index if not exists bank_transactions_refund_of on public.bank_transactions (user_id, refund_of) where refund_of is not null;

-- what points at a row by its key
create or replace function public.tx_key_referenced(p_user uuid, p_src text, p_id text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from internal_transfers t where t.user_id = p_user and t.out_source = p_src and t.out_id in (p_id, 'pending:' || p_id))
      or exists (select 1 from internal_transfers t where t.user_id = p_user and t.in_source = p_src and t.in_id in (p_id, 'pending:' || p_id))
      or exists (select 1 from receipts r where r.user_id = p_user and r.tx_source = p_src and r.tx_external_id in (p_id, 'pending:' || p_id))
      or exists (select 1 from bank_transactions b where b.user_id = p_user and b.refund_of in (p_src || '|' || p_id, p_src || '|pending:' || p_id))
      or exists (select 1 from person_transactions x where x.user_id = p_user and x.external_source = p_src and x.external_id in (p_id, 'pending:' || p_id))
      or exists (select 1 from expense_chains x where x.user_id = p_user and x.external_source = p_src and x.external_id in (p_id, 'pending:' || p_id))
      or exists (select 1 from holding_exclusions x where x.user_id = p_user and x.external_source = p_src and x.external_id in (p_id, 'pending:' || p_id))
$$;

create or replace function public.save_manual_category()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  k text := regexp_replace(old.external_id, '^pending:', '');
begin
  -- receipts' own rows and the estimates have their own ways back (receipt_make_transaction, archive_estimate)
  if old.external_source = 'receipt_csv' or old.external_source like 'estimate%' then return old; end if;
  if not (coalesce(old.expense_manual, false) or coalesce(old.income_manual, false) or old.expense_note is not null
          or old.fx_rate is not null or old.place_id is not null or old.delivery_place_id is not null
          or old.authorized_at is not null or old.expense_spread_months is not null
          or old.refund_of is not null or coalesce(old.refund_manual, false))
     and not tx_key_referenced(old.user_id, old.external_source, k) then
    return old;
  end if;
  insert into manual_categories (user_id, external_source, external_id, expense_category, expense_manual, expense_note,
                                 expense_spread_months, expense_spread_from, income_category, income_manual, fx_rate, place_id,
                                 delivery_place_id, authorized_at, authorized_approx, refund_of, refund_manual, amount_approximate,
                                 account, tx_day, tx_at, amount, currency, description)
  values (old.user_id, old.external_source, k,
          old.expense_category, old.expense_manual, old.expense_note, old.expense_spread_months, old.expense_spread_from,
          old.income_category, old.income_manual, old.fx_rate, old.place_id, old.delivery_place_id, old.authorized_at, old.authorized_approx,
          old.refund_of, old.refund_manual, old.amount_approximate,
          old.account, coalesce(old.authorized_on, (old.tx_date at time zone 'UTC')::date), old.tx_date, old.amount, old.currency, old.description)
  on conflict (user_id, external_source, external_id) do update set
    expense_category = excluded.expense_category, expense_manual = excluded.expense_manual, expense_note = excluded.expense_note,
    expense_spread_months = excluded.expense_spread_months, expense_spread_from = excluded.expense_spread_from,
    income_category = excluded.income_category, income_manual = excluded.income_manual, fx_rate = excluded.fx_rate,
    place_id = excluded.place_id, delivery_place_id = excluded.delivery_place_id,
    authorized_at = excluded.authorized_at, authorized_approx = excluded.authorized_approx,
    refund_of = excluded.refund_of, refund_manual = excluded.refund_manual, amount_approximate = excluded.amount_approximate,
    account = excluded.account, tx_day = excluded.tx_day, tx_at = excluded.tx_at, amount = excluded.amount,
    currency = excluded.currency, description = excluded.description, saved_at = now();
  return old;
end $$;

-- every deleted row with a key: the function decides (a row something points at counts too)
drop trigger if exists bank_save_manual_category on public.bank_transactions;
create trigger bank_save_manual_category after delete on public.bank_transactions
  for each row when (old.external_source is not null and old.external_id is not null)
  execute function public.save_manual_category();

-- the same key back: everything back (as before, and refund_of, refund_manual, amount_approximate)
create or replace function public.restore_manual_category()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  m manual_categories;
begin
  delete from manual_categories
  where user_id = new.user_id and external_source = new.external_source
    and external_id = regexp_replace(new.external_id, '^pending:', '')
  returning * into m;
  if m.user_id is null then return new; end if;
  if m.expense_manual and not coalesce(new.expense_manual, false) then
    new.expense_category := m.expense_category;
    new.expense_manual := true;
    new.expense_spread_months := coalesce(new.expense_spread_months, m.expense_spread_months);
    new.expense_spread_from := coalesce(new.expense_spread_from, m.expense_spread_from);
  end if;
  if m.income_manual and not coalesce(new.income_manual, false) then
    new.income_category := m.income_category;
    new.income_manual := true;
  end if;
  new.expense_note := coalesce(new.expense_note, m.expense_note);
  new.fx_rate := coalesce(new.fx_rate, m.fx_rate);
  new.place_id := coalesce(new.place_id, m.place_id);
  new.delivery_place_id := coalesce(new.delivery_place_id, m.delivery_place_id);
  if new.authorized_at is null and m.authorized_at is not null then
    new.authorized_at := m.authorized_at;
    new.authorized_approx := m.authorized_approx;
  end if;
  if new.refund_of is null and m.refund_of is not null then
    new.refund_of := m.refund_of;
    new.refund_manual := coalesce(m.refund_manual, false);
  end if;
  new.amount_approximate := coalesce(new.amount_approximate, false) or coalesce(m.amount_approximate, false);
  return new;
end $$;

-- A snapshot whose key no row has: the row that took its place gets its labels and links.
create or replace function public.reattach_moved_rows(p_user uuid)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  m manual_categories;
  c record;
  taken uuid[] := '{}';
  refs boolean;
  labels boolean;
  old_ids text[];
  moved integer := 0;
begin
  for m in
    select * from manual_categories mc
    where mc.user_id = p_user and mc.account is not null and mc.amount is not null and mc.tx_day is not null
      and not exists (select 1 from bank_transactions x where x.user_id = p_user and x.external_source = mc.external_source
                      and x.external_id in (mc.external_id, 'pending:' || mc.external_id))
    order by mc.saved_at
  loop
    old_ids := array[m.external_id, 'pending:' || m.external_id];
    refs := tx_key_referenced(p_user, m.external_source, m.external_id);
    labels := coalesce(m.expense_manual, false) or coalesce(m.income_manual, false) or m.expense_note is not null
      or m.fx_rate is not null or m.place_id is not null or m.delivery_place_id is not null or m.authorized_at is not null
      or m.expense_spread_months is not null or m.refund_of is not null;
    if not refs and not labels then
      delete from manual_categories where user_id = p_user and external_source = m.external_source and external_id = m.external_id;
      continue;
    end if;

    -- labels already on a row of that day and money (import-bank-csv's carryLabels moved them
    -- itself) and nothing points at the old key: done -- not copied onto a second row
    if not refs and exists (
      select 1 from bank_transactions x
      where x.user_id = p_user and x.account = m.account and x.currency = m.currency and x.amount = m.amount
        and abs(coalesce(x.authorized_on, (x.tx_date at time zone 'UTC')::date) - m.tx_day) <= 3
        and x.expense_note is not distinct from coalesce(m.expense_note, x.expense_note)
        and (not coalesce(m.expense_manual, false) or (x.expense_manual and x.expense_category is not distinct from m.expense_category))
        and (not coalesce(m.income_manual, false) or (x.income_manual and x.income_category is not distinct from m.income_category))
        and x.refund_of is not distinct from coalesce(m.refund_of, x.refund_of)
        and x.fx_rate is not distinct from coalesce(m.fx_rate, x.fx_rate)
    ) then
      delete from manual_categories where user_id = p_user and external_source = m.external_source and external_id = m.external_id;
      continue;
    end if;

    -- the row that took its place: same account, currency, amount; 3 days apart at most;
    -- the same description first, then the nearest day, then the nearest time
    select q.* into c from (
      select x.id, x.external_source, x.external_id, x.expense_note, x.expense_manual, x.expense_category,
             x.income_manual, x.income_category, x.refund_of,
             count(*) over (partition by s.same_desc, s.dd, s.dt) as ties,
             row_number() over (order by s.same_desc desc, s.dd, s.dt) as rn
      from bank_transactions x
      cross join lateral (select (x.description is not distinct from m.description) as same_desc,
             abs(coalesce(x.authorized_on, (x.tx_date at time zone 'UTC')::date) - m.tx_day) as dd,
             abs(extract(epoch from (x.tx_date - coalesce(m.tx_at, x.tx_date)))) as dt) s
      where x.user_id = p_user and x.account = m.account and x.currency = m.currency and x.amount = m.amount
        and not coalesce(x.synthetic, false) and x.external_source <> 'receipt_csv' and x.external_source not like 'estimate%'
        and not (x.external_source = m.external_source and x.external_id = any(old_ids))
        and not (x.id = any(taken))
        and abs(coalesce(x.authorized_on, (x.tx_date at time zone 'UTC')::date) - m.tx_day) <= 3
    ) q where q.rn = 1;
    if not found then continue; end if;
    if c.ties > 1 then continue; end if;  -- two rows alike: not guessed


    update bank_transactions x set
      expense_category = case when m.expense_manual and not coalesce(x.expense_manual, false) then m.expense_category else x.expense_category end,
      expense_manual = coalesce(x.expense_manual, false) or coalesce(m.expense_manual, false),
      expense_spread_months = coalesce(x.expense_spread_months, m.expense_spread_months),
      expense_spread_from = coalesce(x.expense_spread_from, m.expense_spread_from),
      income_category = case when m.income_manual and not coalesce(x.income_manual, false) then m.income_category else x.income_category end,
      income_manual = coalesce(x.income_manual, false) or coalesce(m.income_manual, false),
      expense_note = coalesce(x.expense_note, m.expense_note),
      fx_rate = coalesce(x.fx_rate, m.fx_rate),
      place_id = coalesce(x.place_id, m.place_id),
      delivery_place_id = coalesce(x.delivery_place_id, m.delivery_place_id),
      authorized_at = coalesce(x.authorized_at, m.authorized_at),
      authorized_approx = case when x.authorized_at is null then m.authorized_approx else x.authorized_approx end,
      refund_of = coalesce(x.refund_of, m.refund_of),
      refund_manual = case when x.refund_of is null then coalesce(m.refund_manual, false) else x.refund_manual end,
      amount_approximate = coalesce(x.amount_approximate, false) or coalesce(m.amount_approximate, false)
    where x.id = c.id;

    if refs then
      -- a pair set or rejected by hand goes over; an automatic one is matched again by itself
      delete from internal_transfers t where t.user_id = p_user and t.matched_by = 'auto'
        and ((t.out_source = m.external_source and t.out_id = any(old_ids)) or (t.in_source = m.external_source and t.in_id = any(old_ids)));
      if exists (select 1 from internal_transfers t where t.user_id = p_user and t.matched_by <> 'auto'
                 and ((t.out_source = m.external_source and t.out_id = any(old_ids)) or (t.in_source = m.external_source and t.in_id = any(old_ids)))) then
        delete from internal_transfers t where t.user_id = p_user and t.matched_by = 'auto'
          and ((t.out_source = c.external_source and t.out_id = c.external_id) or (t.in_source = c.external_source and t.in_id = c.external_id));
        begin
          update internal_transfers t set out_source = c.external_source, out_id = c.external_id
          where t.user_id = p_user and t.out_source = m.external_source and t.out_id = any(old_ids);
          update internal_transfers t set in_source = c.external_source, in_id = c.external_id
          where t.user_id = p_user and t.in_source = m.external_source and t.in_id = any(old_ids);
        exception when unique_violation then
          raise warning 'reattach_moved_rows: % % has a pair by hand already', c.external_source, c.external_id;
        end;
      end if;
      update receipts r set tx_source = c.external_source, tx_external_id = c.external_id, updated_at = now()
      where r.user_id = p_user and r.tx_source = m.external_source and r.tx_external_id = any(old_ids);
      update bank_transactions b set refund_of = c.external_source || '|' || c.external_id
      where b.user_id = p_user and b.refund_of in (m.external_source || '|' || m.external_id, m.external_source || '|pending:' || m.external_id);
      begin
        update person_transactions x set external_source = c.external_source, external_id = c.external_id
        where x.user_id = p_user and x.external_source = m.external_source and x.external_id = any(old_ids);
      exception when unique_violation then null;
      end;
      begin
        update expense_chains x set external_source = c.external_source, external_id = c.external_id
        where x.user_id = p_user and x.external_source = m.external_source and x.external_id = any(old_ids);
      exception when unique_violation then null;
      end;
      begin
        update holding_exclusions x set external_source = c.external_source, external_id = c.external_id
        where x.user_id = p_user and x.external_source = m.external_source and x.external_id = any(old_ids);
      exception when unique_violation then null;
      end;
    end if;

    delete from manual_categories where user_id = p_user and external_source = m.external_source and external_id = m.external_id;
    taken := taken || c.id;
    moved := moved + 1;
  end loop;
  return moved;
end $$;

-- match_receipts: the links moved first; a shared bill's receipt and one whose payment an
-- upload has just deleted are not unlinked
do $mig$
declare
  def text := pg_get_functiondef('public.match_receipts'::regproc);
  a text := $x$  update public.receipts set match_state = 'waiting', tx_source = null, tx_external_id = null, updated_at = now()
  where user_id = v_user and match_state = 'linked' and source <> 'apple'
$x$;
  b text := $x$  perform public.reattach_moved_rows(v_user);  -- migration ...306

  update public.receipts set match_state = 'waiting', tx_source = null, tx_external_id = null, updated_at = now()
  where user_id = v_user and match_state = 'linked' and source <> 'apple'
    -- a shared bill's receipt was linked by hand; a payment an upload deleted may come back
    -- under another key: reattach_moved_rows moves the link then (migration ...306)
    and bill_total is null
    and not exists (
      select 1 from public.manual_categories mc
      where mc.user_id = v_user and mc.external_source = receipts.tx_source
        and mc.external_id = regexp_replace(receipts.tx_external_id, '^pending:', '')
        and mc.saved_at > now() - interval '7 days'
    )
$x$;
begin
  if position('migration ...306' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 then
    raise exception 'match_receipts: the unlinking block not found exactly once';
  end if;
  execute replace(def, a, b);
end
$mig$;

-- each refresh: the links moved before the expenses are worked out
do $mig$
declare
  def text := pg_get_functiondef('public.run_capital_refresh_step()'::regprocedure);
  a text := $x$      perform refresh_card_estimates(q.user_id);  -- migration ...275
$x$;
  b text := $x$      perform reattach_moved_rows(q.user_id);  -- migration ...306
      perform refresh_card_estimates(q.user_id);  -- migration ...275
$x$;
begin
  if position('migration ...306' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 then
    raise exception 'run_capital_refresh_step: the expenses block not found exactly once';
  end if;
  execute replace(def, a, b);
end
$mig$;
