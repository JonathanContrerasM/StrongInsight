-- StrongLog schema. Run once in the Supabase SQL editor (safe to run again).
--
-- Every table but one (push_config, for the server only) holds rows owned by one user. Row-level security is on for all of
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

-- ---------------------------------------------------------------------------
-- "Rest over" notifications. These need the Edge Function in
-- functions/rest-alert as well; without it, everything here just stays idle.
--
-- A rest in progress is one row, removed the moment its notification is sent,
-- or when the rest is skipped. While there is such a row, and only then, the
-- database looks every five seconds for rests about to end and hands them to
-- the function, which waits for the exact moment and sends.
-- ---------------------------------------------------------------------------
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.rest_alerts (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- Where the browser's push service reaches the device. Only the known services: the server posts to it.
  endpoint   text not null,
  ends_at    timestamptz not null,
  -- Set once handed to the function; back to null when the rest is moved.
  claimed_at timestamptz
);
alter table public.rest_alerts drop constraint if exists rest_alerts_endpoint;
alter table public.rest_alerts add  constraint rest_alerts_endpoint check (
  char_length(endpoint) <= 1000 and endpoint ~
  '^https://([a-z0-9-]+\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)/'
) not valid;

alter table public.rest_alerts enable row level security;
drop policy if exists "own rest alert" on public.rest_alerts;
create policy "own rest alert" on public.rest_alerts
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.rest_alerts from anon;
grant select, insert, update, delete on public.rest_alerts to authenticated, service_role;

-- One row the function fills in on its first call: its address and its keys.
-- Row-level security with no policy: no signed-in user can read it.
create table if not exists public.push_config (
  id          integer primary key default 1 check (id = 1),
  secret      text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  url         text,
  public_key  text,
  private_key jsonb,
  tokens      jsonb not null default '{}'::jsonb
);
insert into public.push_config (id) values (1) on conflict (id) do nothing;
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
grant select, update on public.push_config to service_role;

-- Starts the five-second job when a rest is stored. send_due_rest_alerts stops
-- it again once there are none, so nothing runs while nobody is training.
--
-- Both take the same lock before looking. Without it, a rest stored just as the
-- job decides to stop could be left with no job to send it.
create or replace function public.watch_rest_alerts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('stronglog-rest-alerts'));
  if not exists (select 1 from cron.job where jobname = 'stronglog-rest-alerts') then
    perform cron.schedule('stronglog-rest-alerts', '5 seconds', 'select public.send_due_rest_alerts()');
  end if;
  return null;
end;
$$;
revoke all on function public.watch_rest_alerts() from public, anon, authenticated;

drop trigger if exists watch_rest_alerts on public.rest_alerts;
create trigger watch_rest_alerts
  after insert or update of ends_at on public.rest_alerts
  for each statement execute function public.watch_rest_alerts();

create or replace function public.send_due_rest_alerts()
returns void
language plpgsql
set search_path = ''
as $$
declare
  config public.push_config;
  due    jsonb;
begin
  -- Left over from a send that failed. A rest this old helps nobody.
  delete from public.rest_alerts where ends_at < now() - interval '5 minutes';

  perform pg_advisory_xact_lock(hashtext('stronglog-rest-alerts'));
  if not exists (select 1 from public.rest_alerts) then
    perform cron.unschedule(jobid) from cron.job where jobname = 'stronglog-rest-alerts';
    return;
  end if;

  select * into config from public.push_config where id = 1;
  if config.url is null then
    return;
  end if;
  with claimed as (
    update public.rest_alerts set claimed_at = now()
    where claimed_at is null and ends_at <= now() + interval '8 seconds'
    returning user_id, ends_at
  )
  select jsonb_agg(jsonb_build_object('user_id', user_id, 'ends_at', ends_at)) into due from claimed;
  if due is not null then
    perform net.http_post(
      url     := config.url,
      body    := jsonb_build_object('alerts', due),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-alert-secret', config.secret),
      timeout_milliseconds := 10000
    );
  end if;
end;
$$;
revoke all on function public.send_due_rest_alerts() from public, anon, authenticated;

-- Scheduling under a name that exists replaces it, so this is safe to run again.
-- The first one stops itself on its first run if no rest is stored.
select cron.schedule('stronglog-rest-alerts', '5 seconds', 'select public.send_due_rest_alerts()');
-- pg_cron logs every run; keep one day of it. Matched by command, because the
-- job above gets a new id each time it starts.
select cron.schedule('stronglog-rest-alerts-log', '17 3 * * *', $$
  delete from cron.job_run_details
  where end_time < now() - interval '1 day'
    and command like '%send_due_rest_alerts%'
$$);

-- Tell the API (PostgREST) to re-read the tables now, so a column added above
-- -- routines.folder, say -- is usable straight away rather than after its
-- schema cache next refreshes.
notify pgrst, 'reload schema';
