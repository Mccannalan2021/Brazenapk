CREATE OR REPLACE FUNCTION public.bm_couple_preferences_merge(p_relationship_id uuid, p_user_id uuid, p_settings jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor_role text := coalesce(auth.role(), '');
  v_key text;
  v_result jsonb;
  v_client_keys text[] := array[
    'stages','stageOrder','sessionMinutes','deadlineLockEnabled',
    'deadlineWarningsEnabled','deadlineWarnings','quietStart','quietEnd',
    'voiceGreetingEnabled','notifications','livePlayPrompts','livePlaySequences','livePlayFavourites'
  ];
begin
  if p_relationship_id is null or p_user_id is null then
    raise exception 'Relationship and user are required';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Settings patch must be a JSON object';
  end if;

  if v_actor_role = 'service_role' then
    if not exists (
      select 1 from public.bm_members m
      where m.relationship_id = p_relationship_id and m.user_id = p_user_id
    ) and not exists (
      select 1 from public.bm_couple_preferences p
      where p.relationship_id = p_relationship_id and p.user_id = p_user_id
    ) then
      raise exception 'A matching relationship member or existing preference row is required';
    end if;
  else
    if auth.uid() is null or auth.uid() <> p_user_id then
      raise exception 'You may only update your own preferences';
    end if;
    for v_key in select jsonb_object_keys(p_settings) loop
      if not (v_key = any(v_client_keys)) then
        raise exception 'This preference key is server-managed: %', v_key;
      end if;
    end loop;
    if not exists (
      select 1 from public.bm_members m
      join public.bm_relationships r on r.id = m.relationship_id
      where m.relationship_id = p_relationship_id
        and m.user_id = p_user_id and r.closed_at is null
    ) then
      raise exception 'An active relationship membership is required';
    end if;
  end if;

  if p_settings ? 'livePlayPrompts' then
    if jsonb_typeof(p_settings->'livePlayPrompts') <> 'array' then raise exception 'Prompt collection must be an array'; end if;
    if jsonb_array_length(p_settings->'livePlayPrompts') > 100 or octet_length((p_settings->'livePlayPrompts')::text) > 140000 then raise exception 'Prompt collection exceeds its size limit'; end if;
  end if;
  if p_settings ? 'livePlaySequences' then
    if jsonb_typeof(p_settings->'livePlaySequences') <> 'array' then raise exception 'Sequence collection must be an array'; end if;
    if jsonb_array_length(p_settings->'livePlaySequences') > 20 or octet_length((p_settings->'livePlaySequences')::text) > 500000 then raise exception 'Sequence collection exceeds its size limit'; end if;
  end if;
  if p_settings ? 'livePlayFavourites' then
    if jsonb_typeof(p_settings->'livePlayFavourites') <> 'array' then raise exception 'Favourites must be an array'; end if;
    if jsonb_array_length(p_settings->'livePlayFavourites') > 400 or octet_length((p_settings->'livePlayFavourites')::text) > 50000 then raise exception 'Favourite collection exceeds its size limit'; end if;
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
$function$
;
revoke all on function public.bm_couple_preferences_merge(uuid,uuid,jsonb) from public, anon;
grant execute on function public.bm_couple_preferences_merge(uuid,uuid,jsonb) to authenticated, service_role;
