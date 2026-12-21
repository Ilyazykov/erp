-- A stock to buy at a price (21.12.2026), watched by a banner over the tabs: at buy_below or
-- under -- whatever the report; at buy_below_good_report or under -- only with a good report for a
-- period after report_after. Good is told by the page from the last quarter's figures ("reports" in
-- quality_rating.json, from the SEC): revenue of min_revenue_bln at least, the operating income and
-- the free cash flow above zero; the net loss isn't looked at (the notes' revaluation).
-- report_seen: the period whose verdict was read ("понятно"). It goes once the stock is held or
-- done_at is set. The first: Anthropic -- one whole share, 100 USD, or 125 after a good annual
-- report (125: with SPCX the loss-making companies stay within 10% of the single stocks);
-- 21.8 bn: the analysts' forecast of the fourth quarter's revenue.
create table if not exists public.price_watch (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  ticker text not null,
  name text not null,
  buy_below numeric not null,
  buy_below_good_report numeric,
  report_after date,
  min_revenue_bln numeric,
  report_seen date,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, ticker)
);
alter table public.price_watch enable row level security;
create policy "own price watch" on public.price_watch for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.price_watch to authenticated;
grant usage on sequence public.price_watch_id_seq to authenticated;

insert into public.price_watch (user_id, ticker, name, buy_below, buy_below_good_report, report_after, min_revenue_bln)
select u.user_id, 'ANT', 'Anthropic', 100, 125, '2026-09-30', 21.8
from (select distinct user_id from public.capital_refresh_queue) u
on conflict (user_id, ticker) do nothing;
