-- Daydoo: extra emojis for a day, and a small table for preferences that sync between devices.
-- Paste all of this into Supabase > SQL Editor and press Run. Safe to run twice. Changes no existing entries.

alter table public.day_entries add column if not exists vibes text[] not null default '{}';

create table if not exists public.app_settings (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  value jsonb not null,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.app_settings enable row level security;
create index if not exists app_settings_sync on public.app_settings (user_id, updated_at);
create or replace trigger touch before insert or update on public.app_settings
  for each row execute function public.touch_updated_at();
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'app_settings' and policyname = 'owner_only') then
    create policy owner_only on public.app_settings for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
end $$;
revoke all on public.app_settings from anon, authenticated;
grant select, insert, update, delete on public.app_settings to authenticated;

notify pgrst, 'reload schema';
