-- Run this in Supabase: SQL Editor > New query > paste > Run

create table if not exists public.app_data (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.app_data enable row level security;

-- TESTING ONLY: lets anyone with your anon key read and write.
-- Your app has its own login, so Supabase cannot tell users apart yet.
-- Do not use this with real customer or staff data until login is moved
-- to Supabase Auth.
create policy "testing anon read"   on public.app_data for select to anon using (true);
create policy "testing anon insert" on public.app_data for insert to anon with check (true);
create policy "testing anon update" on public.app_data for update to anon using (true) with check (true);
