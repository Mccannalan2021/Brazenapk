CREATE OR REPLACE FUNCTION public.bm_couple_preferences_merge(p_relationship_id uuid, p_user_id uuid, p_settings jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  v_actor_role text := coalesce(auth.role(), '');
  v_key text;
  v_result jsonb;
  v_client_keys text[] := array[
    'stages','stageOrder','sessionMinutes','deadlineLockEnabled',
    'deadlineWarningsEnabled','deadlineWarnings','quietStart','quietEnd',
    'voiceGreetingEnabled','notifications'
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

  insert into public.bm_couple_preferences (relationship_id, user_id, settings, updated_at)
  values (p_relationship_id, p_user_id, p_settings, now())
  on conflict (relationship_id, user_id)
  do update set
    settings = coalesce(public.bm_couple_preferences.settings, '{}'::jsonb) || excluded.settings,
    updated_at = now()
  returning settings into v_result;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.bm_deadline_code_generate()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  v_rid uuid;
  v_wife uuid;
  v_code text;
  v_husband_opt boolean;
  v_wife_opt boolean;
  v_session uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id into v_rid
  from public.bm_members m
  join public.bm_relationships r on r.id = m.relationship_id
  where m.user_id = auth.uid() and m.role = 'husband' and r.closed_at is null
  limit 1;
  if v_rid is null then raise exception 'Only the husband account can generate this code'; end if;
  select user_id into v_wife from public.bm_members
  where relationship_id = v_rid and role = 'wife' limit 1;
  if v_wife is null then raise exception 'Partner has not joined'; end if;
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_husband_opt
  from public.bm_couple_preferences where relationship_id = v_rid and user_id = auth.uid();
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_wife_opt
  from public.bm_couple_preferences where relationship_id = v_rid and user_id = v_wife;
  if not coalesce(v_husband_opt,false) or not coalesce(v_wife_opt,false) then
    raise exception 'Both partners must opt in before deadline lock can be used';
  end if;
  select id into v_session from public.bm_deadline_lock_sessions
  where relationship_id = v_rid and locked_user_id = v_wife and unlocked_at is null
  order by locked_at desc limit 1;
  if v_session is null then raise exception 'There is no active deadline lock'; end if;
  v_code := lpad((mod(
    get_byte(extensions.gen_random_bytes(4),0)::bigint * 16777216 +
    get_byte(extensions.gen_random_bytes(4),1)::bigint * 65536 +
    get_byte(extensions.gen_random_bytes(4),2)::bigint * 256 +
    get_byte(extensions.gen_random_bytes(4),3)::bigint,
    1000000
  ))::text,6,'0');
  update public.bm_deadline_lock_codes set used_at = coalesce(used_at,now())
  where relationship_id = v_rid and locked_user_id = v_wife and used_at is null;
  insert into public.bm_deadline_lock_codes
    (relationship_id,locked_user_id,lock_session_id,code_hash,expires_at)
  values (v_rid,v_wife,v_session,encode(extensions.digest(v_code,'sha256'),'hex'),now()+interval '5 minutes');
  return v_code;
end;
$function$;

CREATE OR REPLACE FUNCTION public.bm_deadline_code_verify(p_code text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  v_rid uuid;
  v_row public.bm_deadline_lock_codes;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id into v_rid
  from public.bm_members m
  join public.bm_relationships r on r.id = m.relationship_id
  where m.user_id = auth.uid() and m.role = 'wife' and r.closed_at is null
  limit 1;
  if v_rid is null then return false; end if;
  select * into v_row from public.bm_deadline_lock_codes
  where relationship_id = v_rid and locked_user_id = auth.uid()
    and used_at is null and expires_at > now()
  order by created_at desc limit 1 for update;
  if not found or v_row.attempts >= 5 then return false; end if;
  if v_row.code_hash = encode(extensions.digest(coalesce(p_code,''),'sha256'),'hex') then
    update public.bm_deadline_lock_codes set used_at = now() where id = v_row.id;
    update public.bm_deadline_lock_sessions
    set unlocked_at = now(), unlock_reason = 'code'
    where id = v_row.lock_session_id and unlocked_at is null;
    return true;
  end if;
  update public.bm_deadline_lock_codes set attempts = attempts + 1 where id = v_row.id;
  return false;
end;
$function$;

CREATE OR REPLACE FUNCTION public.bm_deadline_lock_emergency_exit()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare v_rid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id into v_rid
  from public.bm_members m
  join public.bm_relationships r on r.id = m.relationship_id
  where m.user_id = auth.uid() and r.closed_at is null
  limit 1;
  if v_rid is null then return false; end if;
  update public.bm_deadline_lock_sessions
  set unlocked_at = now(), unlock_reason = 'emergency'
  where relationship_id = v_rid and locked_user_id = auth.uid() and unlocked_at is null;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.bm_deadline_lock_manual()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  v_rid uuid;
  v_wife uuid;
  v_husband_opt boolean := false;
  v_wife_opt boolean := false;
  v_session public.bm_deadline_lock_sessions;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id into v_rid
  from public.bm_members m
  join public.bm_relationships r on r.id = m.relationship_id
  where m.user_id = auth.uid() and m.role = 'husband' and r.closed_at is null
  order by m.joined_at desc limit 1;
  if v_rid is null then raise exception 'Only the linked husband account can manually activate this lock'; end if;
  select user_id into v_wife from public.bm_members
  where relationship_id = v_rid and role = 'wife' limit 1;
  if v_wife is null then raise exception 'Partner has not joined'; end if;
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_husband_opt
  from public.bm_couple_preferences where relationship_id = v_rid and user_id = auth.uid();
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_wife_opt
  from public.bm_couple_preferences where relationship_id = v_rid and user_id = v_wife;
  if not coalesce(v_husband_opt,false) or not coalesce(v_wife_opt,false) then
    raise exception 'Both partners must opt in before app lockdown can be used';
  end if;
  select * into v_session from public.bm_deadline_lock_sessions
  where relationship_id = v_rid and locked_user_id = v_wife and unlocked_at is null
  order by locked_at desc limit 1;
  if not found then
    insert into public.bm_deadline_lock_sessions
      (relationship_id,locked_user_id,occurrence_id,task_title,deadline_at,lock_source)
    values (v_rid,v_wife,null,'Manual app lockdown',now(),'manual')
    returning * into v_session;
  end if;
  return jsonb_build_object('id',v_session.id,'task_title',v_session.task_title,
    'deadline_at',v_session.deadline_at,'locked_at',v_session.locked_at,'lock_source',v_session.lock_source);
end;
$function$;

CREATE OR REPLACE FUNCTION public.bm_deadline_lock_sync()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  v_rid uuid;
  v_role text;
  v_husband uuid;
  v_own_opt boolean := false;
  v_partner_opt boolean := false;
  v_session public.bm_deadline_lock_sessions;
  v_task record;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;

  select m.relationship_id,m.role into v_rid,v_role
  from public.bm_members m
  join public.bm_relationships r on r.id = m.relationship_id
  where m.user_id = auth.uid() and r.closed_at is null
  order by m.joined_at desc limit 1;
  if v_rid is null or v_role <> 'wife' then return null; end if;

  select user_id into v_husband from public.bm_members
  where relationship_id = v_rid and role = 'husband' limit 1;
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_own_opt
  from public.bm_couple_preferences where relationship_id = v_rid and user_id = auth.uid();
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_partner_opt
  from public.bm_couple_preferences where relationship_id = v_rid and user_id = v_husband;
  if not coalesce(v_own_opt,false) or not coalesce(v_partner_opt,false) then return null; end if;

  select * into v_session from public.bm_deadline_lock_sessions
  where relationship_id = v_rid and locked_user_id = auth.uid() and unlocked_at is null
  order by locked_at desc limit 1;
  if found then
    return jsonb_build_object('id',v_session.id,'task_title',v_session.task_title,
      'deadline_at',v_session.deadline_at,'locked_at',v_session.locked_at,'lock_source',v_session.lock_source);
  end if;

  select o.id as occurrence_id,h.title,o.due_at into v_task
  from public.bm_habit_occurrences o
  join public.bm_habits h on h.id = o.habit_id and h.relationship_id = o.relationship_id
  where o.relationship_id = v_rid
    and coalesce(o.assigned_to,h.assigned_to) = auth.uid()
    and h.active = true and h.deadline_enabled = true
    and o.completed_at is null and o.due_at <= now()
    and not exists (
      select 1 from public.bm_deadline_lock_sessions prior
      where prior.occurrence_id = o.id and prior.unlocked_at is not null
    )
  order by o.due_at asc limit 1;

  if found then
    insert into public.bm_deadline_lock_sessions
      (relationship_id,locked_user_id,occurrence_id,task_title,deadline_at,lock_source)
    values (v_rid,auth.uid(),v_task.occurrence_id,v_task.title,v_task.due_at,'deadline')
    returning * into v_session;
  else
    select p.id as punishment_id,p.title,p.due_at into v_task
    from public.bm_punishments p
    where p.relationship_id = v_rid and p.assigned_to = auth.uid()
      and p.active = true and p.due_at is not null and p.due_at <= now()
      and (
        not exists (select 1 from public.bm_punishment_completions c where c.punishment_id = p.id)
        or case
          when exists (select 1 from public.bm_relationships r where r.id = v_rid and r.engine_version >= 2)
          then coalesce((
            select n.verdict from public.bm_penance_reviews n
            where n.relationship_id = v_rid and n.author_id = v_husband and n.punishment_id = p.id
            order by n.created_at desc limit 1
          ),'') <> 'accepted'
          else coalesce((
            select substring(n.body from '"verdict":"([^"]+)"')
            from public.bm_notes n
            where n.relationship_id = v_rid and n.author_id = v_husband
              and n.body like '%"type":"penance-review"%'
              and n.body like '%"punishment_id":"' || p.id::text || '"%'
            order by n.created_at desc limit 1
          ),'') <> 'accepted'
        end
      )
      and not exists (
        select 1 from public.bm_deadline_lock_sessions prior
        where prior.punishment_id = p.id and prior.unlocked_at is not null
      )
    order by p.due_at asc limit 1;
    if not found then return null; end if;
    insert into public.bm_deadline_lock_sessions
      (relationship_id,locked_user_id,punishment_id,task_title,deadline_at,lock_source)
    values (v_rid,auth.uid(),v_task.punishment_id,v_task.title,v_task.due_at,'penance')
    returning * into v_session;
  end if;

  return jsonb_build_object('id',v_session.id,'task_title',v_session.task_title,
    'deadline_at',v_session.deadline_at,'locked_at',v_session.locked_at,'lock_source',v_session.lock_source);
end;
$function$;

CREATE OR REPLACE FUNCTION public.bm_position_proposal_create(p_position_id text, p_position_name text, p_category text)
RETURNS public.bm_position_proposals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare v_rid uuid; v_row public.bm_position_proposals;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id into v_rid
  from public.bm_members m join public.bm_relationships r on r.id = m.relationship_id
  where m.user_id = auth.uid() and r.closed_at is null
  order by m.joined_at desc limit 1;
  if v_rid is null then raise exception 'An active partner connection is required'; end if;
  if coalesce(length(trim(p_position_id)),0) = 0 or coalesce(length(trim(p_position_name)),0) = 0 then
    raise exception 'Choose a position first';
  end if;
  if exists (select 1 from public.bm_position_proposals where relationship_id = v_rid and position_id = p_position_id and status = 'unlocked') then
    raise exception 'That position is already unlocked';
  end if;
  insert into public.bm_position_proposals(relationship_id,position_id,position_name,category,proposed_by)
  values (v_rid,trim(p_position_id),left(trim(p_position_name),120),left(trim(p_category),40),auth.uid())
  returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Finish the current position proposal before drawing another';
end;
$function$;

CREATE OR REPLACE FUNCTION public.bm_position_proposal_current()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare v_rid uuid; v_row public.bm_position_proposals;
begin
  select m.relationship_id into v_rid
  from public.bm_members m join public.bm_relationships r on r.id = m.relationship_id
  where m.user_id = auth.uid() and r.closed_at is null
  order by m.joined_at desc limit 1;
  if v_rid is null then return null; end if;
  select * into v_row from public.bm_position_proposals
  where relationship_id = v_rid and status = 'pending'
  order by created_at desc limit 1;
  if not found then return null; end if;
  return jsonb_build_object(
    'id',v_row.id,'position_id',v_row.position_id,'position_name',v_row.position_name,
    'category',v_row.category,'status',v_row.status,'created_at',v_row.created_at,
    'my_response',case when exists(
      select 1 from public.bm_members
      where relationship_id = v_rid and user_id = auth.uid() and role = 'husband'
    ) then v_row.husband_response else v_row.wife_response end
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.bm_position_proposal_respond(p_proposal_id uuid, p_decision text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare v_rid uuid; v_role text; v_row public.bm_position_proposals;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if p_decision not in ('yes','no') then raise exception 'Choose yes or no'; end if;
  select m.relationship_id,m.role into v_rid,v_role
  from public.bm_members m join public.bm_relationships r on r.id = m.relationship_id
  where m.user_id = auth.uid() and r.closed_at is null
  order by m.joined_at desc limit 1;
  if v_rid is null or v_role not in ('husband','wife') then raise exception 'Active partner connection required'; end if;
  select * into v_row from public.bm_position_proposals
  where id = p_proposal_id and relationship_id = v_rid for update;
  if not found or v_row.status <> 'pending' then raise exception 'This proposal is no longer active'; end if;
  if v_role = 'husband' then
    update public.bm_position_proposals set husband_response = p_decision where id = p_proposal_id returning * into v_row;
  else
    update public.bm_position_proposals set wife_response = p_decision where id = p_proposal_id returning * into v_row;
  end if;
  if v_row.husband_response = 'no' or v_row.wife_response = 'no' then
    update public.bm_position_proposals set status = 'declined',resolved_at = now() where id = p_proposal_id;
    return jsonb_build_object('status','declined','message','Not a mutual match this time');
  end if;
  if v_row.husband_response = 'yes' and v_row.wife_response = 'yes' then
    update public.bm_position_proposals set status = 'unlocked',resolved_at = now() where id = p_proposal_id returning * into v_row;
    insert into public.bm_notes(id,relationship_id,author_id,title,body)
    values(
      pg_catalog.gen_random_uuid(),v_rid,auth.uid(),v_row.position_name,
      jsonb_build_object('type','position-unlock','version',1,'position_id',v_row.position_id,'name',v_row.position_name,'category',v_row.category,'proposal_id',v_row.id)::text
    );
    return jsonb_build_object('status','unlocked','message','You both agreed. The position is now unlocked.');
  end if;
  return jsonb_build_object('status','pending','message','Waiting for both partners');
end;
$function$;
