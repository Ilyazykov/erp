-- The Stock quality tab's "To check by hand" (03.12.2026): a signal (a filing, a news headline, a
-- margin falling, a stale number) once looked at and acted on is marked reviewed on the page, so it
-- doesn't show again. Kept here, not in the browser: the same on both computers. The key is the
-- page's own (ticker | kind | the link or the text): a signal whose numbers change is a new one.
create table if not exists public.quality_signal_reviews (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  signal_key text not null,
  reviewed_at timestamptz not null default now(),
  primary key (user_id, signal_key)
);
alter table public.quality_signal_reviews enable row level security;
drop policy if exists "own signal reviews" on public.quality_signal_reviews;
create policy "own signal reviews" on public.quality_signal_reviews for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, delete on public.quality_signal_reviews to authenticated;
