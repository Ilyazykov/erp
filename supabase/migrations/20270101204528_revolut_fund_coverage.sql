-- A fund's statement can end with several days of no distributions.
create table public.revolut_fund_coverage (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  ticker text not null,
  from_day date not null,
  to_day date not null check (to_day >= from_day),
  primary key (user_id, ticker, from_day, to_day)
);
alter table public.revolut_fund_coverage enable row level security;
revoke all on public.revolut_fund_coverage from anon;
grant select, insert on public.revolut_fund_coverage to authenticated;
create policy own_coverage on public.revolut_fund_coverage for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- A concurrent or older sync must not recreate an estimate inside a report.
create function public.guard_revolut_estimate() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (select from revolut_fund_coverage c where c.user_id = new.user_id
    and c.ticker = new.ticker and new.trade_date between c.from_day and c.to_day)
  then return null; end if;
  return new;
end $$;
create trigger guard_revolut_estimate before insert or update on public.trades
  for each row when (new.external_source = 'openbanking_revolut_fund' and new.estimated
    and new.side = 'dividend' and new.external_id like 'est:%')
  execute function public.guard_revolut_estimate();
