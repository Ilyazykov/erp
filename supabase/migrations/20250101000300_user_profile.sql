-- The user's own data the pages fill in (07.12.2026). ge_ie_id: the Georgian individual entrepreneur's
-- identification number (rs.ge, the treasury payer); the tax banners' hints say {ie_id} for it.
create table if not exists public.user_profile (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  ge_ie_id text,
  updated_at timestamptz not null default now()
);
alter table public.user_profile enable row level security;
drop policy if exists "own profile" on public.user_profile;
create policy "own profile" on public.user_profile for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.user_profile to authenticated;

insert into public.user_profile (user_id, ge_ie_id)
select distinct user_id, '345733147' from public.tax_reminders
on conflict (user_id) do update set ge_ie_id = excluded.ge_ie_id, updated_at = now();

update public.tax_reminders set hint = replace(hint, '345733147', '{ie_id}') where hint like '%345733147%';
