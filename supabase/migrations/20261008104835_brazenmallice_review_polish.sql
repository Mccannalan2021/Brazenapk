-- Clear the Husband's "Review: …" inbox item once he decides, and expose the pending-review count.
create or replace function public.bm_review_habit(occurrence_id uuid, approve boolean, feedback text) returns public.bm_habit_occurrences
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
  update public.bm_notifications set read_at=coalesce(read_at,now())
    where user_id=auth.uid() and kind='review_requested' and item_type='habit' and item_id=o.id;
  return o;
end $$;

create or replace function public.bm_dashboard() returns jsonb language plpgsql stable security definer set search_path='' as $$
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
    'habits_awaiting_review',(select count(*) from public.bm_habit_occurrences o where o.relationship_id=rid and o.review_status='pending'),
    'habits_overdue',(select count(*) from public.bm_habit_occurrences o join public.bm_habits h on h.id=o.habit_id where o.relationship_id=rid and h.active and o.completed_at is null and o.due_at<now()),
    'active_rewards',(select count(*) from public.bm_rewards r where r.relationship_id=rid and r.active and r.assigned_to is not null and (r.availability_limit is null or (select count(*) from public.bm_reward_claims c where c.reward_id=r.id)<r.availability_limit)),
    'outstanding_punishments',(select count(*) from public.bm_punishments p where p.relationship_id=rid and p.active and p.assigned_to is not null and not exists(select 1 from public.bm_punishment_completions c where c.punishment_id=p.id)),
    'recent_activity',coalesce((select jsonb_agg(to_jsonb(a)) from (select * from public.bm_activity where relationship_id=rid order by created_at desc,id desc limit 20) a),'[]'::jsonb)
  ) into result;
  return result;
end $$;
