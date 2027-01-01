-- Preserve the original statement columns and import keys. The calendar
-- date of a booking depends on the zone of the report being reconciled.
alter table public.revolut_payment_times add column booked_utc timestamptz;
alter table public.bank_transactions add column revolut_report_zone text;

update public.revolut_payment_times p
set booked_utc = (b.booked_at at time zone 'UTC') at time zone p.export_zone
from public.bank_transactions b
where b.user_id = p.user_id and b.external_source = 'revolut_csv'
  and b.external_id = p.external_id and b.booked_at is not null;

create or replace function public.merge_revolut_cash(p_user uuid, p_source text, p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = public set timezone = 'UTC' as $$
declare
  detail constant text := 'revolut_csv';
  report constant text := 'openbanking_revolut_report';
  api constant text := 'openbanking_revolut';
  r record;
  b bank_transactions%rowtype;
  used uuid[] := '{}';
  settled date;
  added int := 0;
  enriched int := 0;
  matched int := 0;
begin
  if p_user is null or (current_user <> 'service_role' and p_user is distinct from auth.uid())
     or p_source is null or p_source not in (detail, report) then
    raise exception 'Invalid Revolut import';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('revolut:' || p_user, 0));
  for r in
    select t.*, count(*) over (partition by currency, amount, coalesce(booked_at, tx_date)::date, lower(description)) as occurrences
    from jsonb_to_recordset(p_rows) as t(external_id text, tx_date timestamptz,
      booked_at timestamptz, currency text, amount numeric, description text, category text,
      balance_after numeric, note text, report_zone text, booked_utc timestamptz)
    order by tx_date, booked_at, external_id
  loop
    settled := coalesce(r.booked_at, r.tx_date)::date;
    -- Each occurrence in the file needs a separate counterpart. Never
    -- collapse two detailed payments just because the amounts match.
    select x.* into b from bank_transactions x
    left join revolut_payment_times pt on x.external_source = detail
      and pt.user_id = x.user_id and pt.external_id = x.external_id
    -- Compare the instant in the calendar of the date-only statement,
    -- regardless of which statement arrived first.
    cross join lateral (select case
      when p_source = report and x.external_source = detail and r.report_zone is not null and pt.booked_utc is not null
        then (pt.booked_utc at time zone r.report_zone)::date - settled
      when p_source = detail and x.external_source = report and x.revolut_report_zone is not null and r.booked_utc is not null
        then coalesce(x.booked_at,x.tx_date)::date - (r.booked_utc at time zone x.revolut_report_zone)::date
      else coalesce(x.booked_at,x.tx_date)::date - settled end as day_gap) cmp
    where x.user_id = p_user and x.account = 'Revolut' and x.external_source in (detail, report, api)
      and x.currency = r.currency and x.amount = r.amount and x.id <> all(used)
      and (
        (x.external_source = p_source and x.external_id = r.external_id)
        or (report in (x.external_source, p_source) and x.external_source <> api
          and abs(cmp.day_gap) <=
            case when x.external_source = p_source then 0 else 1 end
          and (r.balance_after = case when x.external_source = detail then x.balance_after else x.revolut_report_balance end
            -- The same day's charges can be displayed in another order in
            -- the summary. Only fall back to a unique merchant match.
            or (x.external_source <> p_source and r.occurrences = 1
              and cmp.day_gap = 0 and lower(x.description) = lower(r.description)
              and not exists (select from bank_transactions other
                where other.user_id = p_user and other.account = 'Revolut' and other.id <> x.id
                  and other.external_source = x.external_source and other.currency = x.currency
                  and other.amount = x.amount and lower(other.description) = lower(x.description)
                  and case when other.external_source = detail and r.report_zone is not null then
                    coalesce((select (op.booked_utc at time zone r.report_zone)::date from revolut_payment_times op
                      where op.user_id = other.user_id and op.external_id = other.external_id), coalesce(other.booked_at,other.tx_date)::date) = settled
                  else coalesce(other.booked_at,other.tx_date)::date = coalesce(x.booked_at,x.tx_date)::date end))
            or (x.external_source = report and x.revolut_report_balance is null
              and lower(x.description) = lower(r.description))))
        -- Open Banking often uses a different merchant label. Compare
        -- authorization to Started Date, allowing for the export timezone.
        -- For summaries only settlement is known (up to a week later).
        or (x.external_source = api and (
          (p_source = report and settled - x.tx_date::date between -1 and 7)
          or (p_source = detail and (abs(coalesce(x.authorized_on,x.tx_date::date) - r.tx_date::date) <= 1
            or x.tx_date::date = settled))))
      )
    order by (x.external_source = p_source and x.external_id = r.external_id) desc nulls last,
      (x.external_source = api),
      (cmp.day_gap = 0) desc nulls last,
      (r.balance_after = case when x.external_source = detail then x.balance_after else x.revolut_report_balance end) desc nulls last,
      case when x.external_source = api then abs(coalesce(x.authorized_on,x.tx_date::date) - r.tx_date::date)
           else abs(cmp.day_gap) end,
      (lower(x.description) = lower(r.description)) desc, x.tx_date, x.id
    limit 1 for update of x;

    if not found then
      insert into bank_transactions(user_id, account, external_source, external_id, tx_date, booked_at,
        currency, amount, description, category, balance_after, revolut_report_balance, note, revolut_report_zone)
      values(p_user, 'Revolut', p_source, r.external_id, r.tx_date, r.booked_at, r.currency, r.amount,
        r.description, r.category, case when p_source = detail then r.balance_after else 0 end,
        case when p_source = report then r.balance_after end, r.note, case when p_source = report then r.report_zone end)
      returning id into b.id;
      added := added + 1;
    elsif p_source = detail and b.external_source <> detail then
      -- Only the bank fields change. Keep the UUID, annotations, FX and
      -- manual overrides. The key trigger moves ticket and other references.
      update bank_transactions set external_source = detail, external_id = r.external_id,
        tx_date = r.tx_date, booked_at = coalesce(r.booked_at, b.booked_at),
        description = r.description, category = coalesce(b.category, r.category),
        balance_after = coalesce(r.balance_after, b.revolut_report_balance),
        revolut_report_balance = null, revolut_report_zone = null,
        note = case when b.external_source = report and b.note like 'from Revolut''s combined report%' then null else b.note end
      where id = b.id;
      update receipts set tx_source = detail, tx_external_id = r.external_id, updated_at = now()
        where user_id = p_user and tx_source = b.external_source and tx_external_id = b.external_id;
      update internal_transfers set out_source = detail, out_id = r.external_id
        where user_id = p_user and out_source = b.external_source and out_id = b.external_id;
      update internal_transfers set in_source = detail, in_id = r.external_id
        where user_id = p_user and in_source = b.external_source and in_id = b.external_id;
      update holding_exclusions set external_source = detail, external_id = r.external_id
        where user_id = p_user and external_source = b.external_source and external_id = b.external_id;
      enriched := enriched + 1;
    else
      if b.external_source = detail and ((b.balance_after is null and r.balance_after is not null)
         or (p_source = detail and b.booked_at is null and r.booked_at is not null)) then
        update bank_transactions set balance_after = coalesce(balance_after, r.balance_after),
          booked_at = coalesce(booked_at, case when p_source = detail then r.booked_at end)
        where id = b.id;
        enriched := enriched + 1;
      elsif b.external_source = report and b.revolut_report_balance is null and r.balance_after is not null then
        update bank_transactions set revolut_report_balance = r.balance_after where id = b.id;
        enriched := enriched + 1;
      else
        matched := matched + 1;
      end if;
    end if;
    if p_source = report and r.report_zone is not null and b.external_source = report and b.revolut_report_zone is null then
      update bank_transactions set revolut_report_zone = r.report_zone where id = b.id;
    end if;
    used := array_append(used, b.id);
  end loop;

  -- A missing older payment is history, already included in the latest
  -- statement's balance. Later payments still contribute to today's cash.
  with ends as (
    select currency, max(coalesce(booked_at, tx_date)) as last_at
    from bank_transactions where user_id = p_user and external_source = detail group by currency
  ), balances as (
    select x.id, sum(case when x.booked_at <= e.last_at then 0 else x.amount end) over
      (partition by x.external_source, x.currency order by x.booked_at, x.tx_date, x.id) as total
    from bank_transactions x left join ends e using(currency)
    where x.user_id = p_user and x.external_source in (report, api)
  )
  update bank_transactions x set balance_after = balances.total from balances
    where x.id = balances.id and x.balance_after is distinct from balances.total;
  return jsonb_build_object('added',added,'enriched',enriched,'matched',matched);
end $$;

create or replace function public.merge_revolut_statement(p_user uuid, p_rows jsonb, p_zone text)
returns jsonb language plpgsql security invoker set search_path = public set timezone = 'UTC' as $$
declare result jsonb;
begin

  if p_zone is not null then
    if not exists(select from pg_timezone_names where name = p_zone) then
      raise exception 'Invalid export time zone';
    end if;
    -- Use original Completed Date before the importer's duplicate-key
    -- shift. The UTC offsets at authorization and booking may differ.
    select coalesce(jsonb_agg(j || jsonb_build_object('booked_utc',
      (j->>'completed_wall')::timestamp at time zone p_zone)), '[]'::jsonb)
      into p_rows from jsonb_array_elements(p_rows) j;
  end if;
  result := public.merge_revolut_cash(p_user, 'revolut_csv', p_rows);
  if p_zone is not null then
    insert into public.revolut_payment_times(user_id,external_id,started_utc,export_zone,booked_utc)
    select b.user_id,b.external_id,r.started_wall at time zone p_zone,p_zone,r.booked_utc
    from jsonb_to_recordset(p_rows) r(external_id text, started_wall timestamp, booked_utc timestamptz)
    join public.bank_transactions b on b.user_id = p_user and b.external_source = 'revolut_csv'
      and b.external_id = r.external_id
    where r.started_wall is not null
    on conflict do nothing;
  end if;
  return result;
end $$;
