-- WarCouncil: one raid-roster workspace, not a game guild creation feature.
-- Requires exactly one pre-existing Supabase Auth user for initial ownership.
create unique index if not exists warcouncil_single_workspace_idx
  on public.warcouncil_guilds ((true));
do $$
declare v_user_id uuid; v_user_count integer; v_workspace uuid;
begin
  select count(*) into v_user_count from auth.users;
  if v_user_count <> 1 then raise exception 'Expected one existing Officer Auth account; found %',v_user_count; end if;
  select id into v_user_id from auth.users order by created_at asc limit 1;
  select id into v_workspace from public.warcouncil_guilds limit 1;
  if v_workspace is null then
    insert into public.warcouncil_guilds(name,owner_id)
       values('WarCouncil',v_user_id) returning id into v_workspace;
  elsif not exists(select 1 from public.warcouncil_guilds where id=v_workspace and owner_id=v_user_id) then
    raise exception 'Workspace exists but belongs to another account';
  end if;
  insert into public.warcouncil_memberships(guild_id,user_id,role)
       values(v_workspace,v_user_id,'owner') on conflict(guild_id,user_id) do nothing;
  insert into public.warcouncil_snapshots(guild_id,state,revision,updated_by)
       values(v_workspace,'{"members":[],"raids":{}}'::jsonb,0,v_user_id) on conflict(guild_id) do nothing;
end $$;
revoke execute on function public.warcouncil_create_guild(text) from authenticated;
drop function public.warcouncil_create_guild(text);
