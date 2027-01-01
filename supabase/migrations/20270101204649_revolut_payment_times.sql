-- tx_date is an export wall clock and part of the legacy matching scheme.
-- Keep the instant separately, without moving the accounting/settlement day.
create table public.revolut_payment_times (
  user_id uuid not null references auth.users on delete cascade,
  external_id text not null,
  started_utc timestamptz not null,
  export_zone text not null,
  primary key (user_id, external_id)
);
alter table public.revolut_payment_times enable row level security;
revoke all on public.revolut_payment_times from anon;
grant select, insert on public.revolut_payment_times to authenticated;
create policy own_times on public.revolut_payment_times for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function public.merge_revolut_statement(p_user uuid, p_rows jsonb, p_zone text)
returns jsonb language plpgsql security invoker set search_path = public set timezone = 'UTC' as $$
declare result jsonb;
begin
  result := public.merge_revolut_cash(p_user, 'revolut_csv', p_rows);
  if p_zone is not null then
    if not exists(select from pg_timezone_names where name = p_zone) then
      raise exception 'Invalid export time zone';
    end if;
    insert into public.revolut_payment_times(user_id,external_id,started_utc,export_zone)
    select b.user_id,b.external_id,r.started_wall at time zone p_zone,p_zone
    from jsonb_to_recordset(p_rows) r(external_id text, started_wall timestamp)
    join public.bank_transactions b on b.user_id = p_user and b.external_source = 'revolut_csv'
      and b.external_id = r.external_id
    where r.started_wall is not null
    on conflict do nothing;
  end if;
  return result;
end $$;
revoke execute on function public.merge_revolut_statement(uuid,jsonb,text) from public,anon;
grant execute on function public.merge_revolut_statement(uuid,jsonb,text) to authenticated,service_role;
