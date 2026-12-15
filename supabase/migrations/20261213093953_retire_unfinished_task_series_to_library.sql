-- Recovered from the development migration ledger; already applied to BrazenMalice BE.
-- Proposed backend contract for the shared Supabase backend owner to review and deploy.
-- Keep this transaction atomic. Do not deploy the client before this RPC is available.

create or replace function public.bm_remove_unfinished_occurrence(occurrence_id uuid, feedback text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  o public.bm_habit_occurrences;
  h public.bm_habits;
  rid uuid;
  me uuid := auth.uid();
  note text := coalesce(btrim(feedback), '');
  label text;
begin
  if me is null then raise exception 'Sign in first' using errcode='42501'; end if;
  select relationship_id into rid from public.bm_habit_occurrences where id=occurrence_id;
  if rid is null or bm_private.engine_of(rid) is distinct from 2 or bm_private.role_in(rid) is null then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  perform bm_private.lock_relationship(rid);
  select * into o from public.bm_habit_occurrences where id=occurrence_id for update;
  select * into h from public.bm_habits where id=o.habit_id and relationship_id=rid for update;
  if not found or bm_private.task_giver(h) is distinct from me then
    raise exception 'Only the task giver can approve removal' using errcode='42501';
  end if;
  if not h.active and h.library_entry_id=h.id and o.state='skipped' and o.outcome='not_completed' then return; end if;
  if not h.active or o.state is distinct from 'submitted' or o.outcome is distinct from 'not_completed' or o.completed_at is not null then
    raise exception 'This report is no longer awaiting a Not Completed decision' using errcode='22023';
  end if;
  if length(note)>2000 then raise exception 'Keep feedback under 2000 characters' using errcode='22023'; end if;
  -- Never silently discard a separate submitted completion, existing penalty, petition, or active lock.
  if exists(select 1 from public.bm_habit_occurrences x where x.habit_id=h.id and (x.state in ('penance_active','penance_submitted','approved_not_completed') or (x.state='submitted' and x.outcome is distinct from 'not_completed')))
     or exists(select 1 from public.bm_deadline_lock_sessions l join public.bm_habit_occurrences x on x.id=l.occurrence_id where x.habit_id=h.id and l.unlocked_at is null)
     or exists(select 1 from public.bm_petitions p join public.bm_habit_occurrences x on x.id=p.occurrence_id where x.habit_id=h.id and p.status='pending') then
    raise exception 'Resolve existing reviews, petitions, or locks for this task first' using errcode='22023';
  end if;
  -- A stable custom entry ID makes retries idempotent and identifies series retired to the library.
  -- Keep the private template; omit submission content, photos, or personal feedback.
  label := case when h.assigned_to=bm_private.member_with_role(rid,'wife') then 'her' when h.assigned_to=bm_private.member_with_role(rid,'husband') then 'him' else 'both' end;
  insert into public.bm_library_entries(id,relationship_id,section,category,name,description,intensity,for_whom,suggested_points,suggested_repeat,created_by)
  values(h.id,rid,'demand_ideas','Saved tasks',left(btrim(h.title),120),left(concat_ws(E'\n', nullif(h.description,''), 'Original schedule: ' || h.frequency || case when h.frequency='custom' then ' (' || coalesce(h.interval_days,1) || ' days)' else '' end, 'Original points: ' || h.points, 'Original time zone: ' || h.timezone, 'Original start: ' || h.due_at::text),4000),1,label,least(h.points,100000),case when h.frequency in ('once','daily','weekly') then h.frequency else 'once' end,me);
  -- Retain minimal skipped records for history and referential integrity; setting review_status
  -- approved prevents the existing habit_ice trigger from removing these tombstones on retirement.
  -- No ledger entry is written and completed dates are not modified.
  update public.bm_habit_occurrences x set state='skipped',outcome='not_completed',review_status='approved',
    reviewed_at=now(),reviewed_by=me,review_feedback=case when x.id=o.id then note else '' end
    where x.habit_id=h.id and x.completed_at is null and (x.state='open' or (x.state='submitted' and x.outcome='not_completed'));
  update public.bm_habits set active=false,library_entry_id=h.id where id=h.id;
  update public.bm_notifications n set read_at=coalesce(n.read_at,now())
    where n.relationship_id=rid and n.user_id=me and n.kind='review_requested' and n.item_type='habit'
      and n.item_id in (select x.id from public.bm_habit_occurrences x where x.habit_id=h.id and x.state='skipped' and x.outcome='not_completed');
  -- Delete unused dates outright. Keep the reviewed occurrence and any referenced
  -- history so completed work, ledger entries, older reviews and safety records stay intact.
  delete from public.bm_habit_occurrences x
    where x.habit_id=h.id and x.id<>o.id and x.state='skipped' and x.outcome='not_completed'
      and x.completed_at is null and x.reviewed_at=now()
      and not exists (select 1 from public.bm_points_ledger l where l.occurrence_id=x.id)
      and not exists (select 1 from public.bm_petitions p where p.occurrence_id=x.id)
      and not exists (select 1 from public.bm_punishments p where p.source_occurrence=x.id)
      and not exists (select 1 from public.bm_deadline_lock_sessions l where l.occurrence_id=x.id)
      and not exists (select 1 from public.bm_task_submissions t where t.occurrence_id=x.id)
      and not exists (select 1 from public.bm_notifications n where n.item_type='habit' and n.item_id=x.id);
  perform bm_private.emit(rid, 'task_removed_to_library', 'habit', h.id,
    jsonb_build_object('title', h.title, 'occurrence_id', o.id, 'library_entry_id', h.id));
  perform bm_private.notify_upsert(rid,o.assigned_to,'review_result','habit',o.id,'Not Completed approved: task deleted',h.title || ' and its future repeats were removed. A reusable copy is in your shared library.');
end;
$$;
revoke all on function public.bm_remove_unfinished_occurrence(uuid,text) from public, anon;
grant execute on function public.bm_remove_unfinished_occurrence(uuid,text) to authenticated;
-- Old app versions must not restore a series that has been retired to the library.
-- The reusable copy is a separate assignment when explicitly assigned again.
create or replace function bm_private.guard_retired_task()
returns trigger language plpgsql security invoker set search_path = ''
as $guard$
begin
  if not old.active and old.library_entry_id=old.id
    and (new.active or new.library_entry_id is distinct from old.library_entry_id) then
    raise exception 'This task was retired. Assign a new copy from the library.' using errcode='22023';
  end if;
  return new;
end;
$guard$;
revoke all on function bm_private.guard_retired_task() from public, anon, authenticated;
drop trigger if exists bm_guard_retired_task on public.bm_habits;
create trigger bm_guard_retired_task before update of active, library_entry_id on public.bm_habits
for each row execute function bm_private.guard_retired_task();
