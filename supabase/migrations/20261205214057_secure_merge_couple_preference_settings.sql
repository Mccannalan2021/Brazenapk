revoke all on table public.bm_couple_preferences from public, anon, authenticated;
grant select on table public.bm_couple_preferences to authenticated;

drop policy if exists "couple preferences own member" on public.bm_couple_preferences;
create policy "couple preferences own member"
  on public.bm_couple_preferences
  for select
  to authenticated
  using (
    user_id = auth.uid()
    and exists (
      select 1
      from public.bm_members m
      join public.bm_relationships r on r.id = m.relationship_id
      where m.relationship_id = bm_couple_preferences.relationship_id
        and m.user_id = auth.uid()
        and r.closed_at is null
    )
  );

create or replace function public.bm_couple_preferences_merge(
  p_relationship_id uuid,
  p_user_id uuid,
  p_settings jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_role text := coalesce(auth.role(), '');
  v_key text;
  v_result jsonb;
  v_client_keys text[] := array[
    'stages',
    'stageOrder',
    'sessionMinutes',
    'deadlineLockEnabled',
    'deadlineWarningsEnabled',
    'deadlineWarnings',
    'quietStart',
    'quietEnd',
    'voiceGreetingEnabled',
    'notifications'
  ];
begin
  if p_relationship_id is null or p_user_id is null then
    raise exception 'Relationship and user are required';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Settings patch must be a JSON object';
  end if;

  if v_actor_role <> 'service_role' then
    if auth.uid() is null or auth.uid() <> p_user_id then
      raise exception 'You may only update your own preferences';
    end if;
    for v_key in select jsonb_object_keys(p_settings) loop
      if not (v_key = any(v_client_keys)) then
        raise exception 'This preference key is server-managed: %', v_key;
      end if;
    end loop;
  end if;

  if not exists (
    select 1
    from public.bm_members m
    join public.bm_relationships r on r.id = m.relationship_id
    where m.relationship_id = p_relationship_id
      and m.user_id = p_user_id
      and r.closed_at is null
  ) then
    raise exception 'An active relationship membership is required';
  end if;

  insert into public.bm_couple_preferences (relationship_id, user_id, settings, updated_at)
  values (p_relationship_id, p_user_id, p_settings, now())
  on conflict (relationship_id, user_id)
  do update set
    settings = coalesce(public.bm_couple_preferences.settings, '{}'::jsonb) || excluded.settings,
    updated_at = now()
  returning settings into v_result;

  return v_result;
end;
$$;

revoke all on function public.bm_couple_preferences_merge(uuid, uuid, jsonb) from public, anon;
grant execute on function public.bm_couple_preferences_merge(uuid, uuid, jsonb) to authenticated, service_role;
