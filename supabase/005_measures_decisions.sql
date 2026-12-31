-- Daydoo: measurements (such as weight) and decisions. Safe to run twice. Changes no existing entries.

create table if not exists public.measures (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  unit text not null default '',
  sort_order integer not null default 0,
  status text not null default 'active' check (status in ('active', 'archived')),
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
-- The id is <measure_id>:<date>, so there is one value per day on all devices.
create table if not exists public.measure_logs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  measure_id text not null,
  date date not null,
  value numeric not null,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, measure_id) references public.measures (user_id, id)
);
create table if not exists public.decisions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  title text not null,
  notes text not null default '',
  options text[] not null default '{}',
  decide_by date,
  thoughts jsonb not null default '[]',
  status text not null default 'open' check (status in ('open', 'decided')),
  choice text not null default '',
  reason text not null default '',
  decided_on date,
  look_back_on date,
  outcome text not null default '',
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.measures enable row level security;
alter table public.measure_logs enable row level security;
alter table public.decisions enable row level security;

do $$
declare t text;
begin
  foreach t in array array['measures', 'measure_logs', 'decisions'] loop
    execute format('create index if not exists %I on public.%I (user_id, updated_at)', t || '_sync', t);
    execute format('create or replace trigger touch before insert or update on public.%I for each row execute function public.touch_updated_at()', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'owner_only') then
      execute format('create policy owner_only on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    end if;
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
