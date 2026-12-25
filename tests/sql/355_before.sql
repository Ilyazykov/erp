-- tx_key_referenced and reattach_moved_rows as migration ...306 made them, for 355_ride_legs_follow_rows.test.sql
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
