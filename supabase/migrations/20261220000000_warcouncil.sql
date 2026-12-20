-- WarCouncil v0.6: one versioned snapshot per guild.
-- Run once in Supabase SQL Editor (project dedicated to WarCouncil).
create table if not exists public.warcouncil_guilds (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.warcouncil_memberships (
  guild_id uuid not null references public.warcouncil_guilds(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'officer')),
  primary key (guild_id, user_id)
);
create index if not exists warcouncil_memberships_user_idx on public.warcouncil_memberships(user_id, guild_id);
create table if not exists public.warcouncil_snapshots (
  guild_id uuid primary key references public.warcouncil_guilds(id) on delete cascade,
  state jsonb not null default '{"members":[],"raids":{}}'::jsonb,
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

alter table public.warcouncil_guilds enable row level security;
alter table public.warcouncil_memberships enable row level security;
alter table public.warcouncil_snapshots enable row level security;

-- Clients can only read their guild, and cannot write directly to tables.
revoke all on public.warcouncil_guilds, public.warcouncil_memberships, public.warcouncil_snapshots from anon, authenticated;
grant select on public.warcouncil_guilds, public.warcouncil_memberships, public.warcouncil_snapshots to authenticated;

drop policy if exists warcouncil_own_membership on public.warcouncil_memberships;
create policy warcouncil_own_membership on public.warcouncil_memberships for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists warcouncil_guild_read on public.warcouncil_guilds;
create policy warcouncil_guild_read on public.warcouncil_guilds for select to authenticated
  using (exists (select 1 from public.warcouncil_memberships m where m.guild_id = public.warcouncil_guilds.id and m.user_id = (select auth.uid())));
drop policy if exists warcouncil_snapshot_read on public.warcouncil_snapshots;
create policy warcouncil_snapshot_read on public.warcouncil_snapshots for select to authenticated
  using (exists (select 1 from public.warcouncil_memberships m where m.guild_id = public.warcouncil_snapshots.guild_id and m.user_id = (select auth.uid())));

create or replace function public.warcouncil_create_guild(p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if p_name is null or char_length(trim(p_name)) not between 2 and 80 then raise exception 'INVALID_GUILD_NAME'; end if;
  insert into public.warcouncil_guilds(name,owner_id) values (trim(p_name), v_uid) returning id into v_id;
  insert into public.warcouncil_memberships(guild_id,user_id,role) values (v_id,v_uid,'owner');
  insert into public.warcouncil_snapshots(guild_id,updated_by) values (v_id,v_uid);
  return v_id;
end; $$;

create or replace function public.warcouncil_add_officer(p_guild_id uuid, p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_new uuid;
begin
  if v_uid is null or not exists (
    select 1 from public.warcouncil_memberships m where m.guild_id=p_guild_id and m.user_id=v_uid and m.role='owner'
  ) then raise exception 'OWNER_REQUIRED'; end if;
  select u.id into v_new from auth.users u where lower(u.email) = lower(trim(p_email)) limit 1;
  if v_new is null then raise exception 'OFFICER_ACCOUNT_NOT_FOUND'; end if;
  insert into public.warcouncil_memberships(guild_id,user_id,role) values (p_guild_id,v_new,'officer')
    on conflict (guild_id,user_id) do nothing;
end; $$;

create or replace function public.warcouncil_save_snapshot(
  p_guild_id uuid, p_expected_revision bigint, p_state jsonb
)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_revision bigint;
begin
  if v_uid is null or not exists (
    select 1 from public.warcouncil_memberships m where m.guild_id=p_guild_id and m.user_id=v_uid
  ) then raise exception 'ACCESS_DENIED'; end if;
  if p_state is null or jsonb_typeof(p_state) <> 'object'
    or jsonb_typeof(p_state->'members') <> 'array'
    or jsonb_typeof(p_state->'raids') <> 'object'
    or pg_column_size(p_state) > 4000000
  then raise exception 'INVALID_SNAPSHOT'; end if;
  update public.warcouncil_snapshots
    set state=p_state, revision=revision+1, updated_at=now(), updated_by=v_uid
    where guild_id=p_guild_id and revision=p_expected_revision
    returning revision into v_revision;
  if v_revision is null then raise exception 'REVISION_CONFLICT'; end if;
  return v_revision;
end; $$;

revoke all on function public.warcouncil_create_guild(text) from public, anon;
revoke all on function public.warcouncil_add_officer(uuid,text) from public, anon;
revoke all on function public.warcouncil_save_snapshot(uuid,bigint,jsonb) from public, anon;
grant execute on function public.warcouncil_create_guild(text) to authenticated;
grant execute on function public.warcouncil_add_officer(uuid,text) to authenticated;
grant execute on function public.warcouncil_save_snapshot(uuid,bigint,jsonb) to authenticated;
