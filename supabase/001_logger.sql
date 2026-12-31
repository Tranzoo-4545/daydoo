-- Daydoo, part 1a: habits, habit logs and day entries.
-- Paste all of this into Supabase > SQL Editor and press Run. Safe to run twice.

create table if not exists public.habits (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  icon text not null default '⭐',
  color text not null default 'teal',
  sort_order integer not null default 0,
  kind text not null default 'tick' check (kind in ('tick', 'amount')),
  unit text not null default '',
  usual_amount numeric,
  mode text not null default 'target' check (mode in ('target', 'record')),
  target_type text not null default 'days' check (target_type in ('days', 'amount')),
  target_value numeric not null default 3 check (target_value > 0),
  target_period text not null default 'week' check (target_period in ('week', 'month')),
  season integer[] not null default '{}',
  status text not null default 'active' check (status in ('active', 'paused', 'archived')),
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.habit_logs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  habit_id text not null,
  date date not null,
  amount numeric,
  note text not null default '',
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, habit_id) references public.habits (user_id, id)
);

-- The id of a day entry is its date, so two devices can never create two entries for one day.
create table if not exists public.day_entries (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  date date not null,
  best text not null default '',
  mood integer check (mood between 1 and 5),
  journal text not null default '',
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['habits', 'habit_logs', 'day_entries'] loop
    execute format('create index if not exists %I on public.%I (user_id, updated_at)', t || '_sync', t);
    execute format('drop trigger if exists touch on public.%I', t);
    execute format('create trigger touch before insert or update on public.%I for each row execute function public.touch_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_only on public.%I', t);
    execute format('create policy owner_only on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Used by the scheduled keep-alive job. Reveals nothing but the time.
create or replace function public.keepalive() returns timestamptz
language sql volatile set search_path = '' as $$ select now() $$;
revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;

notify pgrst, 'reload schema';
