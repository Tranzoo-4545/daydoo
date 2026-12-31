-- Daydoo, part 1c: goals, and links from moments to goals. Safe to run twice. Changes no existing entries.

create table if not exists public.goals (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  title text not null,
  type text not null check (type in ('counted', 'long', 'one')),
  why text not null default '',
  area text not null default '',
  start_date date,
  target_date date,
  status text not null default 'active' check (status in ('active', 'done', 'paused', 'dropped')),
  drop_reason text not null default '',
  done_on date,
  target_value numeric check (target_value > 0),
  unit text not null default '',
  count_what text not null default 'times' check (count_what in ('times', 'amount')),
  manual_count numeric not null default 0,
  habit_ids text[] not null default '{}',
  type_ids text[] not null default '{}',
  tags text[] not null default '{}',
  steps jsonb not null default '[]',
  next_step_id text,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.goals enable row level security;
create index if not exists goals_sync on public.goals (user_id, updated_at);
create or replace trigger touch before insert or update on public.goals
  for each row execute function public.touch_updated_at();
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'goals' and policyname = 'owner_only') then
    create policy owner_only on public.goals for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
end $$;
revoke all on public.goals from anon, authenticated;
grant select, insert, update, delete on public.goals to authenticated;

alter table public.moments add column if not exists goal_ids text[] not null default '{}';

notify pgrst, 'reload schema';
