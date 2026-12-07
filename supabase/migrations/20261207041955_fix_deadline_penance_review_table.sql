create or replace function public.bm_deadline_lock_sync()
returns jsonb language plpgsql security definer set search_path = public
as $$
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
  from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id
  where m.user_id=auth.uid() and r.closed_at is null
  order by m.joined_at desc limit 1;
  if v_rid is null or v_role <> 'wife' then return null; end if;

  select user_id into v_husband from public.bm_members
  where relationship_id=v_rid and role='husband' limit 1;

  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_own_opt
  from public.bm_couple_preferences where relationship_id=v_rid and user_id=auth.uid();
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_partner_opt
  from public.bm_couple_preferences where relationship_id=v_rid and user_id=v_husband;
  if not coalesce(v_own_opt,false) or not coalesce(v_partner_opt,false) then return null; end if;

  select * into v_session from public.bm_deadline_lock_sessions
  where relationship_id=v_rid and locked_user_id=auth.uid() and unlocked_at is null
  order by locked_at desc limit 1;
  if found then
    return jsonb_build_object('id',v_session.id,'task_title',v_session.task_title,
      'deadline_at',v_session.deadline_at,'locked_at',v_session.locked_at,'lock_source',v_session.lock_source);
  end if;

  select o.id as occurrence_id,h.title,o.due_at
    into v_task
  from public.bm_habit_occurrences o
  join public.bm_habits h on h.id=o.habit_id and h.relationship_id=o.relationship_id
  where o.relationship_id=v_rid
    and coalesce(o.assigned_to,h.assigned_to)=auth.uid()
    and h.active=true and h.deadline_enabled=true
    and o.completed_at is null and o.due_at <= now()
    and not exists (
      select 1 from public.bm_deadline_lock_sessions prior
      where prior.occurrence_id=o.id and prior.unlocked_at is not null
    )
  order by o.due_at asc limit 1;

  if found then
    insert into public.bm_deadline_lock_sessions
      (relationship_id,locked_user_id,occurrence_id,task_title,deadline_at,lock_source)
    values (v_rid,auth.uid(),v_task.occurrence_id,v_task.title,v_task.due_at,'deadline')
    returning * into v_session;
  else
    -- Engine v2 stores penance verdicts in bm_penance_reviews; legacy engine v1 used bm_notes.
    select p.id as punishment_id,p.title,p.due_at
      into v_task
    from public.bm_punishments p
    where p.relationship_id=v_rid
      and p.assigned_to=auth.uid()
      and p.active=true
      and p.due_at is not null
      and p.due_at <= now()
      and (
        not exists (
          select 1 from public.bm_punishment_completions c
          where c.punishment_id=p.id
        )
        or case
          when exists (
            select 1 from public.bm_relationships r
            where r.id=v_rid and r.engine_version >= 2
          ) then coalesce((
            select n.verdict
            from public.bm_penance_reviews n
            where n.relationship_id=v_rid
              and n.author_id=v_husband
              and n.punishment_id=p.id
            order by n.created_at desc limit 1
          ),'') <> 'accepted'
          else coalesce((
            select substring(n.body from '"verdict":"([^"]+)"')
            from public.bm_notes n
            where n.relationship_id=v_rid
              and n.author_id=v_husband
              and n.body like '%"type":"penance-review"%'
              and n.body like '%"punishment_id":"' || p.id::text || '"%'
            order by n.created_at desc limit 1
          ),'') <> 'accepted'
        end
      )
      and not exists (
        select 1 from public.bm_deadline_lock_sessions prior
        where prior.punishment_id=p.id and prior.unlocked_at is not null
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
$$;
revoke all on function public.bm_deadline_lock_sync() from public, anon;
grant execute on function public.bm_deadline_lock_sync() to authenticated;
