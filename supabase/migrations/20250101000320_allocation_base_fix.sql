-- The stock basket's month base, fixed after a purchase (12.12.2026). The base steps toward the quality
-- selection's base a month at a time (valuation.js, baseStep); after buying, the user fixes it for 30 days so
-- the next buys that month go by the same base. kind: 'ru' or 'us'; base: {ticker: percent}.
create table if not exists public.allocation_base_fix (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('ru', 'us')),
  fixed_on date not null default current_date,
  base jsonb not null,
  primary key (user_id, kind)
);
alter table public.allocation_base_fix enable row level security;
drop policy if exists "own base fix" on public.allocation_base_fix;
create policy "own base fix" on public.allocation_base_fix for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.allocation_base_fix to authenticated;
