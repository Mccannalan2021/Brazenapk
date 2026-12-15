CREATE OR REPLACE FUNCTION bm_private.assignment_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare wife uuid; partner uuid;
begin
  if current_setting('bm.syncing', true) = 'on' then return new; end if;
  if tg_op='UPDATE' and exists(select 1 from public.bm_relationships where id=old.relationship_id and closed_at is not null)
    and (to_jsonb(new)-array['assigned_to','created_by'])=(to_jsonb(old)-array['assigned_to','created_by'])
    and (new.assigned_to is not distinct from old.assigned_to or (new.assigned_to is null and not exists(select 1 from auth.users where id=old.assigned_to)))
    and (new.created_by is not distinct from old.created_by or (new.created_by is null and not exists(select 1 from auth.users where id=old.created_by))) then return new; end if;
  perform bm_private.lock_relationship(new.relationship_id);
  if tg_table_name in ('bm_habits','bm_rewards') and bm_private.engine_of(new.relationship_id) = 2 then
    if bm_private.role_in(new.relationship_id) is null then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
    if tg_op='UPDATE' then
      if old.created_by is distinct from auth.uid() then raise exception 'Only the one who set it can change it' using errcode='42501'; end if;
      if (new.id,new.relationship_id,new.created_by,new.created_at,new.assigned_to) is distinct from (old.id,old.relationship_id,old.created_by,old.created_at,old.assigned_to) then
        raise exception 'Assignment identity is immutable' using errcode='42501';
      end if;
    else
      new.created_by:=auth.uid(); new.created_at:=now();
      partner:=bm_private.partner_of(new.relationship_id, auth.uid());
      if partner is null then raise exception 'Your partner has not joined yet' using errcode='22023'; end if;
      if new.assigned_to is null then new.assigned_to:=partner; end if;
      if new.assigned_to is distinct from partner then raise exception 'Tasks and rewards are set for your partner' using errcode='42501'; end if;
    end if;
    if tg_table_name='bm_habits' and not exists(select 1 from pg_timezone_names where name=to_jsonb(new)->>'timezone') then raise exception 'Invalid IANA timezone' using errcode='22023'; end if;

    new.updated_at:=now(); return new;
  end if;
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
  if tg_table_name='bm_habits' and to_jsonb(new)->>'reward_currency'='tokens' and new.assigned_to is not null
      and new.assigned_to is distinct from bm_private.member_with_role(new.relationship_id,'wife') then
      raise exception 'Pet Tokens are only available for tasks assigned to the wife' using errcode='42501';
    end if;
    new.updated_at:=now(); return new;
end $function$;

CREATE OR REPLACE FUNCTION public.bm_task_review(occurrence_id uuid, approve boolean, feedback text)
 RETURNS bm_habit_occurrences
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.bm_habit_occurrences; rid uuid; h public.bm_habits; note text:=trim(feedback);
begin
  select relationship_id into rid from public.bm_habit_occurrences where id=occurrence_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  select * into h from public.bm_habits where id=(select habit_id from public.bm_habit_occurrences where id=occurrence_id);
  if bm_private.task_giver(h) is distinct from auth.uid() then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  if approve is null then raise exception 'Choose approve or send back' using errcode='22023'; end if;
  if note is null or length(note) not between 1 and 2000 then raise exception 'Feedback is required' using errcode='22023'; end if;
  select * into o from public.bm_habit_occurrences where id=occurrence_id for update;
  if o.outcome = 'not_completed' then raise exception 'She said Not Completed: give your verdict on the demand.' using errcode='22023'; end if;
  if approve and o.review_status='approved' then return o; end if;
  if o.review_status is distinct from 'pending' then raise exception 'Nothing to review' using errcode='22023'; end if;
  if approve then
    update public.bm_habit_occurrences set review_status='approved',review_feedback=note,reviewed_at=now(),reviewed_by=auth.uid()
      where id=o.id returning * into o;
    if o.points > 0 then
      if o.reward_currency='tokens' then
        if o.completed_by is distinct from o.assigned_to or
          o.assigned_to is null or o.assigned_to is distinct from bm_private.partner_of(rid,auth.uid()) then
          raise exception 'Pet Tokens require completion by the assigned partner' using errcode='42501';
        end if;
        perform bm_private.token_post(rid,o.completed_by,o.points,'task_completed','award:'||o.id,auth.uid(),left('Task completed: '||h.title,300),o.id);
      else
        perform bm_private.ledger_post(rid,o.completed_by,o.points,'habit_completed','award:'||o.id,auth.uid(),o.id);
        perform bm_private.emit(rid,'points_earned','points',o.id,jsonb_build_object('amount',o.points,'habit_id',o.habit_id));
      end if;
    end if;
    perform bm_private.emit(rid,'habit_completed','habit',o.habit_id,jsonb_build_object('title',h.title,'occurrence_id',o.id,'amount',o.points,'currency',o.reward_currency,'points',case when o.reward_currency='points' then o.points else 0 end,'tokens',case when o.reward_currency='tokens' then o.points else 0 end));
    perform bm_private.emit(rid,'habit_approved','habit',o.habit_id,jsonb_build_object('title',h.title,'feedback',note));
    perform bm_private.notify_upsert(rid,o.completed_by,'review_result','habit',o.id,'Approved: '||h.title||case when o.points=0 then ' (no reward)' else ' (+'||o.points||case when o.reward_currency='tokens' then ' Pet Tokens)' else ' Points)' end end,note);
  else
    update public.bm_habit_occurrences set review_status='returned',review_feedback=note,reviewed_at=now(),reviewed_by=auth.uid(),
      completed_at=null,completed_by=null where id=o.id returning * into o;
    perform bm_private.emit(rid,'habit_returned','habit',o.habit_id,jsonb_build_object('title',h.title,'feedback',note));
    perform bm_private.notify_upsert(rid,o.assigned_to,'review_result','habit',o.id,'Sent back: '||h.title,note);
  end if;
  update public.bm_notifications set read_at=coalesce(read_at,now())
    where user_id=auth.uid() and kind='review_requested' and item_type='habit' and item_id=o.id;
  return o;
end $function$;
