-- Run after schema.sql. The one-time copy preserves existing UUIDs and
-- bcrypt password hashes; new passwords use the app's scrypt implementation.
begin;

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique
    check (username ~ '^[a-z0-9_]{3,20}$'),
  password_hash text,
  password_salt text,
  password_scheme text
    check (password_scheme in ('scrypt', 'bcrypt') or password_scheme is null),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (password_scheme = 'scrypt' and password_hash is not null and password_salt is not null)
    or (password_scheme = 'bcrypt' and password_hash is not null and password_salt is null)
    or (password_scheme is null and password_hash is null and password_salt is null)
  )
);

insert into public.app_users (id, username, password_hash, password_scheme)
select
  p.id,
  p.username,
  case when u.encrypted_password like '$2%' then u.encrypted_password else null end,
  case when u.encrypted_password like '$2%' then 'bcrypt' else null end
from public.profiles p
left join auth.users u on u.id = p.id
on conflict (id) do nothing;

create table if not exists public.app_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users (id) on delete cascade,
  token_hash text not null unique check (length(token_hash) = 64),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists app_sessions_user_id_idx on public.app_sessions (user_id);
create index if not exists app_sessions_expires_at_idx on public.app_sessions (expires_at);

create table if not exists public.auth_rate_limits (
  bucket text primary key check (length(bucket) = 64),
  window_started_at timestamptz not null,
  attempts integer not null check (attempts > 0)
);
create index if not exists auth_rate_limits_window_started_at_idx
  on public.auth_rate_limits (window_started_at);

alter table public.profiles drop constraint if exists profiles_id_fkey;
alter table public.profiles
  add constraint profiles_id_app_users_fkey
  foreign key (id) references public.app_users (id) on delete cascade;

alter table public.states drop constraint if exists states_user_id_fkey;
alter table public.states
  add constraint states_user_id_app_users_fkey
  foreign key (user_id) references public.app_users (id) on delete cascade;

alter table public.plans drop constraint if exists plans_user_id_fkey;
alter table public.plans
  add constraint plans_user_id_app_users_fkey
  foreign key (user_id) references public.app_users (id) on delete cascade;

alter table public.app_users enable row level security;
alter table public.app_sessions enable row level security;
alter table public.auth_rate_limits enable row level security;

revoke all on public.app_users, public.app_sessions, public.auth_rate_limits,
  public.profiles, public.states, public.friendships, public.plans
  from anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.create_profile_for_new_user();
drop function if exists public.add_friend(text);
drop function if exists public.accept_friend(uuid);

commit;
