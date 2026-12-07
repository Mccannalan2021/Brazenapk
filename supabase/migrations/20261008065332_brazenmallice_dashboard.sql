-- Explicit deny policy documents the intentionally inaccessible code hashes.
create policy no_client_access on public.bm_partner_codes for all to authenticated using (false) with check (false);

create function public.bm_dashboard() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rid uuid; zone text; today date; result jsonb;
begin
  select m.relationship_id,coalesce(p.timezone,'UTC') into rid,zone from public.bm_members m
    left join public.bm_profiles p on p.user_id=m.user_id where m.user_id=auth.uid();
  if rid is null or bm_private.role_in(rid) is null then raise exception 'Please set up a relationship' using errcode='42501'; end if;
  today:=(now() at time zone zone)::date;
  select jsonb_build_object(
    'context',public.bm_relationship_context(),'points_balance',public.bm_points_balance(),
    'habits_due_today',(select count(*) from public.bm_habit_occurrences o join public.bm_habits h on h.id=o.habit_id where o.relationship_id=rid and h.active and (o.due_at at time zone zone)::date=today),
    'habits_completed_today',(select count(*) from public.bm_habit_occurrences o where o.relationship_id=rid and (o.completed_at at time zone zone)::date=today),
    'habits_overdue',(select count(*) from public.bm_habit_occurrences o join public.bm_habits h on h.id=o.habit_id where o.relationship_id=rid and h.active and o.completed_at is null and o.due_at<now()),
    'active_rewards',(select count(*) from public.bm_rewards r where r.relationship_id=rid and r.active and r.assigned_to is not null and (r.availability_limit is null or (select count(*) from public.bm_reward_claims c where c.reward_id=r.id)<r.availability_limit)),
    'outstanding_punishments',(select count(*) from public.bm_punishments p where p.relationship_id=rid and p.active and p.assigned_to is not null and not exists(select 1 from public.bm_punishment_completions c where c.punishment_id=p.id)),
    'recent_activity',coalesce((select jsonb_agg(to_jsonb(a)) from (select * from public.bm_activity where relationship_id=rid order by created_at desc,id desc limit 20) a),'[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function public.bm_dashboard() from public,anon;
grant execute on function public.bm_dashboard() to authenticated;

-- Allow only Auth's FK cleanup to anonymize assignments/notes in already closed relationships.
-- Old identities must be absent from auth.users, so clients cannot imitate this transition.
create or replace function bm_private.assignment_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare wife uuid;
begin
  if tg_op='UPDATE' and exists(select 1 from public.bm_relationships where id=old.relationship_id and closed_at is not null)
    and (to_jsonb(new)-array['assigned_to','created_by'])=(to_jsonb(old)-array['assigned_to','created_by'])
    and (new.assigned_to is not distinct from old.assigned_to or (new.assigned_to is null and not exists(select 1 from auth.users where id=old.assigned_to)))
    and (new.created_by is not distinct from old.created_by or (new.created_by is null and not exists(select 1 from auth.users where id=old.created_by))) then return new; end if;
  perform bm_private.lock_relationship(new.relationship_id);
  if not (tg_op='UPDATE' and bm_private.role_in(new.relationship_id)='wife'
    and old.assigned_to is null and new.assigned_to=auth.uid()
    and (to_jsonb(new)-'assigned_to')=(to_jsonb(old)-'assigned_to')) then
    perform bm_private.require_role(new.relationship_id,'husband');
  end if;
  if tg_op='UPDATE' then
    if (new.id,new.relationship_id,new.created_by,new.created_at) is distinct from (old.id,old.relationship_id,old.created_by,old.created_at) then
      raise exception 'Assignment identity is immutable' using errcode='42501';
    end if;
  else new.created_by:=auth.uid(); new.created_at:=now(); end if;
  select user_id into wife from public.bm_members where relationship_id=new.relationship_id and role='wife';
  if new.assigned_to is null then new.assigned_to:=wife; end if;
  if new.assigned_to is not null and new.assigned_to is distinct from wife then raise exception 'Assignments must belong to the Wife' using errcode='42501'; end if;
  if tg_table_name='bm_habits' and not exists(select 1 from pg_timezone_names where name=to_jsonb(new)->>'timezone') then raise exception 'Invalid IANA timezone' using errcode='22023'; end if;
  new.updated_at:=now(); return new;
end $$;
create or replace function bm_private.note_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and new.author_id is null and not exists(select 1 from auth.users where id=old.author_id)
    and exists(select 1 from public.bm_relationships where id=old.relationship_id and closed_at is not null)
    and (to_jsonb(new)-'author_id')=(to_jsonb(old)-'author_id') then return new; end if;
  perform bm_private.lock_relationship(new.relationship_id);
  if bm_private.role_in(new.relationship_id) is null then raise exception 'Not authorized' using errcode='42501'; end if;
  if tg_op='INSERT' then new.author_id:=auth.uid(); new.created_at:=now();
  elsif old.author_id is distinct from auth.uid() or (new.id,new.relationship_id,new.author_id,new.created_at) is distinct from
    (old.id,old.relationship_id,old.author_id,old.created_at) then raise exception 'Only the author can edit this note' using errcode='42501'; end if;
  new.updated_at:=now(); return new;
end $$;
-- Skip internal anonymization events for closed relationships.
create or replace function bm_private.assignment_events() returns trigger language plpgsql security definer set search_path='' as $$
declare kind text:=substr(tg_table_name,4,length(tg_table_name)-4);
begin
  if exists(select 1 from public.bm_relationships where id=new.relationship_id and closed_at is not null) then return new; end if;
  perform bm_private.emit(new.relationship_id,kind||case tg_op when 'INSERT' then '_created' else '_updated' end,kind,new.id,jsonb_build_object('title',new.title,'active',new.active));
  if new.assigned_to is not null and (tg_op='INSERT' or old.assigned_to is distinct from new.assigned_to) then
    perform bm_private.emit(new.relationship_id,kind||'_assigned',kind,new.id,jsonb_build_object('title',new.title,'assigned_to',new.assigned_to));
    perform bm_private.notify(new.relationship_id,new.assigned_to,'assigned',kind,new.id,new.title);
  end if;
  if tg_table_name='bm_habits' then
    if tg_op='UPDATE' and (to_jsonb(new)->'due_at',to_jsonb(new)->'points',to_jsonb(new)->'frequency',to_jsonb(new)->'interval_days',to_jsonb(new)->'timezone',new.assigned_to) is distinct from
      (to_jsonb(old)->'due_at',to_jsonb(old)->'points',to_jsonb(old)->'frequency',to_jsonb(old)->'interval_days',to_jsonb(old)->'timezone',old.assigned_to) then
      delete from public.bm_habit_occurrences where habit_id=new.id and completed_at is null;
    end if;
    perform bm_private.materialize(new.id);
  end if;
  return new;
end $$;
create or replace function bm_private.note_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.bm_relationships where id=new.relationship_id and closed_at is not null) then return new; end if;
  perform bm_private.emit(new.relationship_id,case tg_op when 'INSERT' then 'note_created' else 'note_updated' end,'note',new.id,jsonb_build_object('title',new.title));
  return new;
end $$;
revoke all on all functions in schema bm_private from public,anon,authenticated;
grant execute on function bm_private.role_in(uuid) to authenticated;
