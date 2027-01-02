-- Non-monetary events on a prepaid mobile line. Keep the printed precision.
-- Repeated identical sessions within one minute retain their occurrence number.
create table public.mobile_data_events (
  user_id uuid not null default auth.uid(),
  card_id bigint not null,
  occurred_at timestamptz not null,
  kind text not null check (kind in ('package','messengers','renewal','statement')),
  volume numeric not null check (volume >= 0),
  unit text not null check (unit in ('KB','MB','GB')),
  occurrence integer not null default 1 check (occurrence > 0),
  period_start date,
  period_end date,
  check (case when kind = 'statement'
    then period_start is not null and period_end is not null and period_start <= period_end
    else period_start is null and period_end is null end),
  foreign key (user_id, card_id) references public.transit_cards(user_id, id) on delete cascade,
  primary key (user_id, card_id, occurred_at, kind, unit, volume, occurrence)
);
comment on column public.mobile_data_events.occurred_at is
  'Session or renewal time, or report creation time for a statement total. Never add totals or renewals to usage.';
alter table public.mobile_data_events enable row level security;
revoke all on public.mobile_data_events from public, anon, authenticated;
grant select on public.mobile_data_events to authenticated;
create policy own_mobile_data on public.mobile_data_events
  for select to authenticated using (user_id = (select auth.uid()));
