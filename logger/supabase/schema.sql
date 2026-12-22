-- StrongLog schema. Run once in the Supabase SQL editor (safe to run again).
--
-- Five tables, each row owned by one user. Row-level security is on for all of
-- them and every policy is "your own rows only": the publishable key in the
-- browser bundle can do nothing without a signed-in user's token, and with one
-- it can only reach that user's rows.

create table if not exists public.profiles (
  id           uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  display_name text not null default '',
  unit         text not null default 'kg' check (unit in ('kg', 'lb')),
  updated_at   timestamptz not null default now()
);

-- One workout is one document: its exercises and sets live in `exercises` as
-- JSON, so a save is atomic and a sync conflict is settled per workout.
create table if not exists public.workouts (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title      text not null default '',
  started_at timestamptz not null,
  ended_at   timestamptz,
  notes      text not null default '',
  exercises  jsonb not null default '[]'::jsonb,
  source     text not null default 'logged' check (source in ('logged', 'import')),
  updated_at timestamptz not null default now()
);

create index if not exists workouts_user_started on public.workouts (user_id, started_at);

-- Exercises the user created or corrected. The built-in catalogue ships with the app.
create table if not exists public.exercises (
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null,
  equipment      text not null default 'unknown',
  primary_muscle text not null default 'unknown',
  primary key (user_id, name)
);

alter table public.profiles add column if not exists rest_seconds integer not null default 120;

-- A planned session: exercises and their set layout, no weights.
create table if not exists public.routines (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null,
  exercises  jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- One weigh-in per day.
create table if not exists public.bodyweight (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date    date not null,
  kg      numeric(6, 2) not null check (kg > 0),
  primary key (user_id, date)
);

alter table public.routines add column if not exists folder text not null default '';

-- Account deletion. The browser key cannot remove a user, so this function does
-- it for the caller and only for the caller: it deletes the row whose id is the
-- signed-in user's own. Every table above references that row with ON DELETE
-- CASCADE, so the user's data goes with it.
create or replace function public.delete_account()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.users where id = (select auth.uid());
$$;

revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;

-- Size limits. Row-level security decides whose rows a request may touch; it
-- says nothing about how big they are, so without these a signed-in user could
-- store megabytes in one note and use up the project's storage. The limits are
-- far above anything the app writes (a long workout is a few kilobytes).
--
-- NOT VALID: the rule applies to every insert and update from now on, but rows
-- already stored are not re-checked, so this cannot fail on existing data.
alter table public.profiles   drop constraint if exists profiles_size;
alter table public.profiles   add  constraint profiles_size check (
  char_length(display_name) <= 100 and rest_seconds between 0 and 3600
) not valid;

alter table public.workouts   drop constraint if exists workouts_size;
alter table public.workouts   add  constraint workouts_size check (
  char_length(title) <= 200 and char_length(notes) <= 10000 and octet_length(exercises::text) <= 262144
) not valid;

alter table public.exercises  drop constraint if exists exercises_size;
alter table public.exercises  add  constraint exercises_size check (
  char_length(name) between 1 and 200 and char_length(equipment) <= 50 and char_length(primary_muscle) <= 50
) not valid;

alter table public.routines   drop constraint if exists routines_size;
alter table public.routines   add  constraint routines_size check (
  char_length(name) <= 200 and char_length(folder) <= 100 and octet_length(exercises::text) <= 262144
) not valid;

alter table public.bodyweight drop constraint if exists bodyweight_size;
alter table public.bodyweight add  constraint bodyweight_size check (kg < 1000) not valid;

alter table public.profiles  enable row level security;
alter table public.routines   enable row level security;
alter table public.bodyweight enable row level security;
alter table public.workouts  enable row level security;
alter table public.exercises enable row level security;

drop policy if exists "own profile"   on public.profiles;
drop policy if exists "own workouts"  on public.workouts;
drop policy if exists "own exercises" on public.exercises;
drop policy if exists "own routines"   on public.routines;
drop policy if exists "own bodyweight" on public.bodyweight;

create policy "own profile" on public.profiles
  for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "own workouts" on public.workouts
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "own exercises" on public.exercises
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "own routines" on public.routines
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "own bodyweight" on public.bodyweight
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update, delete
  on public.profiles, public.workouts, public.exercises, public.routines, public.bodyweight
  to authenticated;
revoke all
  on public.profiles, public.workouts, public.exercises, public.routines, public.bodyweight
  from anon;

-- Tell the API (PostgREST) to re-read the tables now, so a column added above
-- -- routines.folder, say -- is usable straight away rather than after its
-- schema cache next refreshes.
notify pgrst, 'reload schema';
