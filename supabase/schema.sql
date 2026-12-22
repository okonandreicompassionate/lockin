create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique
    check (username ~ '^[a-z0-9_]{3,20}$'),
  pct integer not null default 0 check (pct between 0 and 100),
  streak integer not null default 0 check (streak >= 0),
  stats jsonb not null default '{}'::jsonb
);

create table public.states (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.friendships (
  from_id uuid not null references public.profiles (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  from_name text not null,
  to_name text not null,
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);

create index friendships_to_id_idx on public.friendships (to_id);

create table public.plans (
  user_id uuid primary key references auth.users (id) on delete cascade,
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.states enable row level security;
alter table public.friendships enable row level security;
alter table public.plans enable row level security;

create policy "Users can read their own and friends' profiles"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.friendships f
      where f.accepted
        and (
          (f.from_id = (select auth.uid()) and f.to_id = profiles.id)
          or (f.to_id = (select auth.uid()) and f.from_id = profiles.id)
        )
    )
  );

create policy "Users can update their own profile stats"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "Users can read their own state"
  on public.states for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users can create their own state"
  on public.states for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "Users can update their own state"
  on public.states for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users can read their own and friends' plans"
  on public.plans for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.friendships f
      where f.accepted
        and (
          (f.from_id = (select auth.uid()) and f.to_id = plans.user_id)
          or (f.to_id = (select auth.uid()) and f.from_id = plans.user_id)
        )
    )
  );

create policy "Users can create their own plan"
  on public.plans for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "Users can update their own plan"
  on public.plans for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users can delete their own plan"
  on public.plans for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Users can read friendship requests involving them"
  on public.friendships for select to authenticated
  using (
    from_id = (select auth.uid()) or to_id = (select auth.uid())
  );

revoke all on public.profiles, public.states, public.friendships, public.plans
  from anon, authenticated;
grant usage on schema public to authenticated;
grant select on public.profiles, public.friendships, public.states, public.plans
  to authenticated;
grant update (pct, streak, stats) on public.profiles to authenticated;
grant insert, update on public.states to authenticated;
grant insert, update, delete on public.plans to authenticated;

create function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_username text;
begin
  new_username := lower(btrim(new.raw_user_meta_data ->> 'username'));
  if new_username is null or new_username !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'Choose a username containing 3-20 lowercase letters, numbers, or underscores.';
  end if;

  insert into public.profiles (id, username)
  values (new.id, new_username);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.create_profile_for_new_user();

create function public.add_friend(name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  requester_id uuid := auth.uid();
  requester_name text;
  recipient_id uuid;
  recipient_name text;
begin
  if requester_id is null then
    raise exception 'Sign in before sending a friend request.';
  end if;

  select p.username into requester_name
  from public.profiles p where p.id = requester_id;

  select p.id, p.username into recipient_id, recipient_name
  from public.profiles p where p.username = lower(btrim(name));

  if recipient_id is null then
    raise exception 'No user found with that username.';
  end if;
  if recipient_id = requester_id then
    raise exception 'You cannot add yourself.';
  end if;
  if exists (
    select 1 from public.friendships f
    where f.accepted
      and (
        (f.from_id = requester_id and f.to_id = recipient_id)
        or (f.from_id = recipient_id and f.to_id = requester_id)
      )
  ) then
    raise exception 'You are already friends.';
  end if;

  insert into public.friendships (from_id, to_id, from_name, to_name)
  values (requester_id, recipient_id, requester_name, recipient_name)
  on conflict (from_id, to_id) do nothing;
end;
$$;

create function public.accept_friend(friend_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in before accepting a friend request.';
  end if;

  update public.friendships
  set accepted = true
  where from_id = friend_id
    and to_id = auth.uid()
    and not accepted;

  if not found then
    raise exception 'That friend request is no longer available.';
  end if;
end;
$$;

revoke all on function public.create_profile_for_new_user() from public, anon, authenticated;
revoke all on function public.add_friend(text) from public, anon;
revoke all on function public.accept_friend(uuid) from public, anon;
grant execute on function public.add_friend(text) to authenticated;
grant execute on function public.accept_friend(uuid) to authenticated;
