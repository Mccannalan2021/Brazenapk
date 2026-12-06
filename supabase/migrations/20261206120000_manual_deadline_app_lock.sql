-- Manual app-only deadline lock. Safe, relationship-scoped, and opt-in on both accounts.
alter table public.bm_deadline_lock_sessions alter column occurrence_id drop not null;
alter table public.bm_deadline_lock_sessions
  add column if not exists lock_source text not null default 'deadline'
  check (lock_source in ('deadline','manual'));

create or replace function public.bm_deadline_lock_manual()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_rid uuid;
  v_wife uuid;
  v_husband_opt boolean := false;
  v_wife_opt boolean := false;
  v_session public.bm_deadline_lock_sessions;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id into v_rid
  from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id
  where m.user_id=auth.uid() and m.role='husband' and r.closed_at is null
  order by m.joined_at desc limit 1;
  if v_rid is null then raise exception 'Only the linked husband account can manually activate this lock'; end if;
  select user_id into v_wife from public.bm_members
  where relationship_id=v_rid and role='wife' limit 1;
  if v_wife is null then raise exception 'Partner has not joined'; end if;
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_husband_opt
  from public.bm_couple_preferences where relationship_id=v_rid and user_id=auth.uid();
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_wife_opt
  from public.bm_couple_preferences where relationship_id=v_rid and user_id=v_wife;
  if not coalesce(v_husband_opt,false) or not coalesce(v_wife_opt,false) then
    raise exception 'Both partners must opt in before app lockdown can be used';
  end if;
  select * into v_session from public.bm_deadline_lock_sessions
  where relationship_id=v_rid and locked_user_id=v_wife and unlocked_at is null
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
$$;
revoke all on function public.bm_deadline_lock_manual() from public, anon;
grant execute on function public.bm_deadline_lock_manual() to authenticated;
