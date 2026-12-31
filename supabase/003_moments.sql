-- Daydoo, part 1b: moments, moment types and private photo storage. Safe to run twice. Changes no existing entries.

create table if not exists public.moment_types (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  icon text not null default '⭐',
  color text not null default 'teal',
  sort_order integer not null default 0,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create table if not exists public.moments (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  title text not null,
  date date not null,
  end_date date check (end_date >= date),
  type_id text,
  place text not null default '',
  people text[] not null default '{}',
  tags text[] not null default '{}',
  rating integer check (rating between 1 and 5),
  note text not null default '',
  journal text not null default '',
  cover_photo_id text,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, type_id) references public.moment_types (user_id, id)
);
-- The files are in the "photos" bucket as <user_id>/<id>.jpg and <user_id>/<id>-thumb.jpg.
create table if not exists public.photos (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  moment_id text not null,
  sort_order integer not null default 0,
  width integer not null,
  height integer not null,
  size integer not null,
  purged boolean not null default false,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, moment_id) references public.moments (user_id, id)
);
alter table public.moment_types enable row level security;
alter table public.moments enable row level security;
alter table public.photos enable row level security;

do $$
declare t text;
begin
  foreach t in array array['moment_types', 'moments', 'photos'] loop
    execute format('create index if not exists %I on public.%I (user_id, updated_at)', t || '_sync', t);
    execute format('create or replace trigger touch before insert or update on public.%I for each row execute function public.touch_updated_at()', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'owner_only') then
      execute format('create policy owner_only on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    end if;
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 3145728, array['image/jpeg'])
on conflict (id) do nothing;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'daydoo_photos_owner_only') then
    create policy daydoo_photos_owner_only on storage.objects for all to authenticated
      using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
      with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
  end if;
end $$;

notify pgrst, 'reload schema';
