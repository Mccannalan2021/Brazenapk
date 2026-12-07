-- Husband reviews each completed habit occurrence; points are awarded only on approval.
alter table public.bm_habit_occurrences
  add column review_status text check (review_status in ('pending','approved','returned')),
  add column review_feedback text check (length(review_feedback)<=2000),
  add column reviewed_at timestamptz,
  add column reviewed_by uuid references auth.users(id) on delete set null;
-- Legacy completions already have ledger points.
update public.bm_habit_occurrences set review_status='approved' where completed_at is not null;
create index on public.bm_habit_occurrences(relationship_id) where review_status='pending';

-- Re-raises the same notification row (unread, newest) on every round of submit/review.
create function bm_private.notify_upsert(rid uuid, recipient uuid, event text, kind text, item uuid, heading text, message text)
returns void language sql security definer set search_path='' as $$
  insert into public.bm_notifications(relationship_id,user_id,kind,item_type,item_id,title,body)
  select rid,recipient,event,kind,item,left(heading,200),left(coalesce(message,''),2000) where recipient is not null and
    coalesce((select in_app_notifications from public.bm_profiles where user_id=recipient),true)
  on conflict(user_id,kind,item_type,item_id) do update
    set title=excluded.title,body=excluded.body,created_at=now(),read_at=null
$$;

create or replace function public.bm_complete_habit(occurrence_id uuid) returns public.bm_habit_occurrences language plpgsql security definer set search_path='' as $$
declare o public.bm_habit_occurrences; rid uuid; h public.bm_habits; husband uuid;
begin
  select relationship_id into rid from public.bm_habit_occurrences where id=occurrence_id;
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid,'wife');
  select * into o from public.bm_habit_occurrences where id=occurrence_id for update;
  if o.assigned_to is distinct from auth.uid() then raise exception 'Not your assignment' using errcode='42501'; end if;
  if o.review_status in ('pending','approved') or (o.completed_at is not null and o.review_status is null) then return o; end if;
  select * into h from public.bm_habits where id=o.habit_id;
  if not h.active then raise exception 'Habit is inactive' using errcode='22023'; end if;
  if (o.due_at at time zone h.timezone)::date>(now() at time zone h.timezone)::date then raise exception 'This occurrence is scheduled for a future day' using errcode='22023'; end if;
  -- Keep review_feedback so a returned item shows the last note until it is re-reviewed.
  update public.bm_habit_occurrences set completed_at=now(),completed_by=auth.uid(),review_status='pending',reviewed_at=null,reviewed_by=null
    where id=o.id returning * into o;
  perform bm_private.emit(rid,'habit_submitted','habit',o.habit_id,jsonb_build_object('title',h.title,'occurrence_id',o.id,'points',o.points));
  select user_id into husband from public.bm_members where relationship_id=rid and role='husband';
  perform bm_private.notify_upsert(rid,husband,'review_requested','habit',o.id,'Review: '||h.title,'She says it’s done. Your verdict?');
  return o;
end $$;

create function public.bm_review_habit(occurrence_id uuid, approve boolean, feedback text) returns public.bm_habit_occurrences
language plpgsql security definer set search_path='' as $$
declare o public.bm_habit_occurrences; rid uuid; h public.bm_habits; note text:=trim(feedback);
begin
  select relationship_id into rid from public.bm_habit_occurrences where id=occurrence_id;
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid,'husband');
  if approve is null then raise exception 'Choose approve or send back' using errcode='22023'; end if;
  if note is null or length(note) not between 1 and 2000 then raise exception 'Feedback is required' using errcode='22023'; end if;
  select * into o from public.bm_habit_occurrences where id=occurrence_id for update;
  if approve and o.review_status='approved' then return o; end if;
  if o.review_status is distinct from 'pending' then raise exception 'Nothing to review' using errcode='22023'; end if;
  select * into h from public.bm_habits where id=o.habit_id;
  if approve then
    update public.bm_habit_occurrences set review_status='approved',review_feedback=note,reviewed_at=now(),reviewed_by=auth.uid()
      where id=o.id returning * into o;
    -- UNIQUE(occurrence_id) on the ledger guarantees a single award.
    insert into public.bm_points_ledger(relationship_id,user_id,amount,reason,occurrence_id) values(rid,o.completed_by,o.points,'habit_completed',o.id);
    perform bm_private.emit(rid,'habit_completed','habit',o.habit_id,jsonb_build_object('title',h.title,'occurrence_id',o.id,'points',o.points));
    perform bm_private.emit(rid,'points_earned','points',o.id,jsonb_build_object('amount',o.points,'habit_id',o.habit_id));
    perform bm_private.emit(rid,'habit_approved','habit',o.habit_id,jsonb_build_object('title',h.title,'feedback',note));
    perform bm_private.notify_upsert(rid,o.completed_by,'review_result','habit',o.id,'Approved: '||h.title||' (+'||o.points||' points)',note);
  else
    update public.bm_habit_occurrences set review_status='returned',review_feedback=note,reviewed_at=now(),reviewed_by=auth.uid(),
      completed_at=null,completed_by=null where id=o.id returning * into o;
    perform bm_private.emit(rid,'habit_returned','habit',o.habit_id,jsonb_build_object('title',h.title,'feedback',note));
    perform bm_private.notify_upsert(rid,o.assigned_to,'review_result','habit',o.id,'Sent back: '||h.title,note);
  end if;
  return o;
end $$;

revoke all on function bm_private.notify_upsert(uuid,uuid,text,text,uuid,text,text) from public,anon,authenticated;
revoke all on function public.bm_review_habit(uuid,boolean,text) from public,anon;
grant execute on function public.bm_review_habit(uuid,boolean,text) to authenticated;
