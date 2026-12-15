-- Recovered from the development migration ledger; already applied to BrazenMalice BE.
-- REVIEW CANDIDATE, not applied or included in the active migration inventory.
-- Prepare a timestamped migration with the Supabase CLI after integration testing.
-- Based on the inspected BrazenMalice BE definitions. Preserve existing function ACLs.

alter table public.bm_habits add column reward_currency text not null default 'points'
  check (reward_currency in ('points','tokens'));
alter table public.bm_habit_occurrences add column reward_currency text not null default 'points'
  check (reward_currency in ('points','tokens'));
alter table public.bm_library_entries add column suggested_currency text not null default 'points'
  check (suggested_currency in ('points','tokens'));
alter table public.bm_pet_token_ledger drop constraint bm_pet_token_ledger_reason_check,
  add constraint bm_pet_token_ledger_reason_check check (reason in ('reminder','paw_coins','pet_purchase','pet_reward','adjustment','task_completed'));

-- Reuse the existing authorized assignment guard; no extra privileges or exposed functions.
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
    if tg_table_name='bm_habits' and to_jsonb(new)->>'reward_currency'='tokens' and new.assigned_to is not null
      and new.assigned_to is distinct from bm_private.member_with_role(new.relationship_id,'wife') then
      raise exception 'Pet Tokens are only available for tasks assigned to the wife' using errcode='42501';
    end if;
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

CREATE OR REPLACE FUNCTION bm_private.materialize(hid uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare h public.bm_habits; step_days integer; first_n integer; last_n integer;
begin
  select * into h from public.bm_habits where id=hid;
  if not found or not h.active or h.assigned_to is null then return; end if;
  if h.frequency='once' then
    insert into public.bm_habit_occurrences(relationship_id,habit_id,assigned_to,due_at,points,reward_currency)
    values(h.relationship_id,h.id,h.assigned_to,h.due_at,h.points,h.reward_currency) on conflict(habit_id,due_at) do nothing;
  else
    step_days:=case h.frequency when 'daily' then 1 when 'weekdays' then 1 when 'weekends' then 1 when 'weekly' then 7 else h.interval_days end;
    first_n:=greatest(0,floor(((now() at time zone h.timezone)::date-(h.due_at at time zone h.timezone)::date)::numeric/step_days)::integer-1);
    last_n:=greatest(-1,floor((((now() at time zone h.timezone)::date+90)-(h.due_at at time zone h.timezone)::date)::numeric/step_days)::integer);
    insert into public.bm_habit_occurrences(relationship_id,habit_id,assigned_to,due_at,points,reward_currency)
    select h.relationship_id,h.id,h.assigned_to,((h.due_at at time zone h.timezone)+n*step_days*interval '1 day') at time zone h.timezone,h.points,h.reward_currency
    from generate_series(first_n,last_n) n
    where h.frequency not in ('weekdays','weekends')
       or (h.frequency='weekdays') = (extract(isodow from ((h.due_at at time zone h.timezone)+n*step_days*interval '1 day')) between 1 and 5)
    on conflict(habit_id,due_at) do nothing;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION bm_private.assignment_events()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare kind text:=substr(tg_table_name,4,length(tg_table_name)-4);
begin
  if current_setting('bm.syncing', true) = 'on' then return new; end if;
  if exists(select 1 from public.bm_relationships where id=new.relationship_id and closed_at is not null) then return new; end if;
  perform bm_private.emit(new.relationship_id,kind||case tg_op when 'INSERT' then '_created' else '_updated' end,kind,new.id,jsonb_build_object('title',new.title,'active',new.active));
  if new.assigned_to is not null and (tg_op='INSERT' or old.assigned_to is distinct from new.assigned_to) then
    perform bm_private.emit(new.relationship_id,kind||'_assigned',kind,new.id,jsonb_build_object('title',new.title,'assigned_to',new.assigned_to));
    perform bm_private.notify(new.relationship_id,new.assigned_to,'assigned',kind,new.id,new.title);
  end if;
  if tg_table_name='bm_habits' then
    if tg_op='UPDATE' and (to_jsonb(new)->'due_at',to_jsonb(new)->'frequency',to_jsonb(new)->'interval_days',to_jsonb(new)->'timezone',new.assigned_to) is distinct from
      (to_jsonb(old)->'due_at',to_jsonb(old)->'frequency',to_jsonb(old)->'interval_days',to_jsonb(old)->'timezone',old.assigned_to) then
      delete from public.bm_habit_occurrences where habit_id=new.id and completed_at is null and state='open' and review_status is distinct from 'pending';
    end if;
    if tg_op='UPDATE' and (to_jsonb(new)->'points',to_jsonb(new)->'reward_currency') is distinct from
      (to_jsonb(old)->'points',to_jsonb(old)->'reward_currency') then
      update public.bm_habit_occurrences set points=(to_jsonb(new)->>'points')::integer,
        reward_currency=to_jsonb(new)->>'reward_currency'
        where habit_id=new.id and relationship_id=new.relationship_id and state='open'
          and completed_at is null and review_status is distinct from 'pending' and review_status is distinct from 'approved';
    end if;
    perform bm_private.materialize(new.id);
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.bm_task_submit(occurrence_id uuid)
 RETURNS bm_habit_occurrences
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.bm_habit_occurrences; rid uuid; h public.bm_habits; who text;
begin
  select relationship_id into rid from public.bm_habit_occurrences where id=occurrence_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  select * into o from public.bm_habit_occurrences where id=occurrence_id for update;
  if o.assigned_to is distinct from auth.uid() then raise exception 'Not your assignment' using errcode='42501'; end if;
  if o.review_status in ('pending','approved') or (o.completed_at is not null and o.review_status is null) then return o; end if;
  select * into h from public.bm_habits where id=o.habit_id;
  if not h.active then raise exception 'Habit is inactive' using errcode='22023'; end if;
  if (o.due_at at time zone h.timezone)::date>(now() at time zone h.timezone)::date then raise exception 'This occurrence is scheduled for a future day' using errcode='22023'; end if;
  update public.bm_habit_occurrences set completed_at=now(),completed_by=auth.uid(),review_status='pending',reviewed_at=null,reviewed_by=null
    where id=o.id returning * into o;
  perform bm_private.emit(rid,'habit_submitted','habit',o.habit_id,jsonb_build_object('title',h.title,'occurrence_id',o.id,'amount',o.points,'currency',o.reward_currency,'points',case when o.reward_currency='points' then o.points else 0 end,'tokens',case when o.reward_currency='tokens' then o.points else 0 end));
  who := case bm_private.role_in(rid) when 'wife' then 'She says' else 'He says' end;
  perform bm_private.notify_upsert(rid,bm_private.task_giver(h),'review_requested','habit',o.id,'Review: '||h.title,who||' it’s done. Your verdict?');
  return o;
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
          o.assigned_to is distinct from bm_private.member_with_role(rid,'wife') then
          raise exception 'Pet Token tasks must belong to the wife' using errcode='42501';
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

CREATE OR REPLACE FUNCTION public.bm_needs_approval()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid := auth.uid(); rid uuid; role text; out jsonb := '[]'::jsonb;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  role := bm_private.role_in(rid);
  if role is null then raise exception 'Please set up a relationship' using errcode = '42501'; end if;
  out := out || coalesce((select jsonb_agg(jsonb_build_object('type','task_submission','id',o.id,'title',h.title,'points',o.points,'currency',o.reward_currency,
      'outcome',coalesce(o.outcome,'done'),'penance_title',h.penance_title,'penance_tier',h.penance_tier,
      'at',coalesce(o.completed_at, o.due_at),'route','/approvals?item='||o.id) order by o.completed_at)
    from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id
    where o.relationship_id = rid and o.review_status = 'pending' and bm_private.task_giver(h) = me), '[]');
  out := out || coalesce((select jsonb_agg(jsonb_build_object('type','reward_claim','id',c.id,'title',r.title,'cost',c.cost,'currency',c.currency,
      'stage',c.status,'note',case c.status when 'requested' then c.request_note else c.done_note end,
      'at',case c.status when 'requested' then c.claimed_at else c.done_at end,'route','/approvals?item='||c.id)
      order by case c.status when 'requested' then c.claimed_at else c.done_at end)
    from public.bm_reward_claims c join public.bm_rewards r on r.id = c.reward_id
    where c.relationship_id = rid and c.status in ('requested','done') and bm_private.reward_giver(r) = me), '[]');
  -- A new reward someone asked for: the giver decides it; a counter-offer waits on the one who asked.
  out := out || coalesce((select jsonb_agg(jsonb_build_object('type','reward_proposal','id',p.id,'title',p.title,'cost',p.cost,
      'currency',p.currency,'stage',p.status,'note',case p.status when 'pending' then p.note else p.decision_note end,
      'at',p.updated_at,'route','/approvals?item='||p.id) order by p.updated_at)
    from public.bm_reward_proposals p
    where p.relationship_id = rid and ((p.status = 'pending' and p.giver = me) or (p.status = 'countered' and p.requested_by = me))), '[]');
  -- Part B Phase 7: a permission request waits on the other partner's answer, whoever asked.
  out := out || coalesce((select jsonb_agg(jsonb_build_object('type','permission','id',q.id,'act',q.act,'message',q.message,
      'title',bm_private.title_of(rid, bm_private.member_role(rid, q.author_id)) || ' asks '
        || bm_private.permission_ask_line(q.act, bm_private.member_role(rid, q.author_id)),
      'at',q.created_at,'route','/approvals?item='||q.id) order by q.created_at)
    from public.bm_permission_requests q
    where q.relationship_id = rid and q.author_id is not null and q.author_id <> me
      and not exists(select 1 from public.bm_permission_answers a where a.request_id = q.id)), '[]');
  if role = 'husband' then
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','penance_review','id',p.id,'title',p.title,
        'at',greatest(pc.completed_at, (select max(s.created_at) from public.bm_penance_submissions s where s.punishment_id = p.id)),
        'route','/approvals?item='||p.id))
      from public.bm_punishments p join public.bm_punishment_completions pc on pc.punishment_id = p.id
      where p.relationship_id = rid and p.active and coalesce((select v.verdict from public.bm_penance_reviews v where v.punishment_id = p.id
          and v.author_id = me order by v.created_at desc limit 1), '') <> 'accepted'
        and coalesce((select max(v.created_at) from public.bm_penance_reviews v where v.punishment_id = p.id and v.author_id = me), '-infinity')
          < greatest(pc.completed_at, coalesce((select max(s.created_at) from public.bm_penance_submissions s where s.punishment_id = p.id), '-infinity'))), '[]');
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','reminder_approval','id',y.id,'title',y.title,
        'at',y.updated_at,'route','/approvals?item='||y.id))
      from public.bm_reminders y
      where y.relationship_id = rid and y.author_id = bm_private.member_with_role(rid, 'wife') and y.status = 'active'
        and not exists(select 1 from bm_private.reminder_approval_v2(rid, y.id) a where a.id is not null and a.rev = y.rev)), '[]');
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','contraception','id',c.id,'title','Contraception plan',
        'at',c.submitted_at,'route','/approvals?item='||c.id))
      from public.bm_contraception_proposals c where c.relationship_id = rid and c.status = 'pending'), '[]');
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','petition','id',p.id,'kind',p.kind,'note',p.note,
        'title',coalesce((select h.title from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id where o.id = p.occurrence_id),
                         (select x.title from public.bm_punishments x where x.id = p.punishment_id),
                         (select x.title from public.bm_rewards x where x.id = p.reward_id)),
        'requested_due',p.requested_due,'at',p.created_at,'route','/approvals?item='||p.id) order by p.created_at)
      from public.bm_petitions p where p.relationship_id = rid and p.status = 'pending'), '[]');
    -- Part B Phase 7: his report back after she said yes (touching only needs none).
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','permission_report','id',q.id,'act',q.act,
        'title','Report back to ' || bm_private.her_title(rid),'at',a.created_at,'route','/approvals?item='||q.id) order by a.created_at)
      from public.bm_permission_requests q join public.bm_permission_answers a on a.request_id = q.id and a.decision = 'approved'
      where q.relationship_id = rid and q.author_id = me and q.act <> 'touch'
        and not exists(select 1 from public.bm_permission_reports p where p.request_id = q.id)), '[]');
  end if;
  return out;
end $function$;

CREATE OR REPLACE FUNCTION public.bm_task_list(scope text DEFAULT 'mine'::text, filter text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rid uuid; me uuid := auth.uid(); paused boolean;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if scope not in ('mine','given','hers','his') or filter not in ('all','today','overdue','awaiting_review','upcoming','completed') then
    raise exception 'Unknown list' using errcode = '22023';
  end if;
  paused := bm_private.paused(rid);
  return coalesce((select jsonb_agg(row_data order by sort_at) from (
    select jsonb_build_object('occurrence_id', o.id, 'habit_id', h.id, 'title', h.title, 'description', h.description, 'points', o.points,'currency',o.reward_currency,
      'due_at', o.due_at, 'deadline', d.deadline, 'deadline_enabled', h.deadline_enabled,
      'state', o.state, 'outcome', o.outcome, 'review_status', o.review_status, 'assigned_to', o.assigned_to, 'giver', bm_private.task_giver(h),
      'penance', case when h.penance_title is not null then jsonb_build_object('title', h.penance_title, 'instructions', h.penance_instructions, 'tier', h.penance_tier) end,
      'penance_id', o.penance_id, 'paused', paused, 'bucket', b.bucket) row_data, coalesce(d.deadline, o.due_at + o.deadline_shift, o.due_at) sort_at
    from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id
    cross join lateral (select bm_private.member_tz(rid, o.assigned_to) tz) z
    -- Midnight ending the due day, or later with more time / a safeword hold; null without a deadline.
    cross join lateral (select bm_private.occurrence_deadline(o.due_at, o.deadline_shift, h.deadline_enabled, h.timezone) deadline) d
    cross join lateral (select case
        when o.review_status = 'pending' or o.state = 'penance_submitted' then 'awaiting_review'
        when o.state in ('approved_done','penance_approved','skipped') then 'completed'
        when o.state = 'approved_not_completed' or o.state = 'penance_active' then 'penance'
        when d.deadline is not null and not paused and d.deadline < now() then 'overdue'
        when (o.due_at at time zone z.tz)::date = (now() at time zone z.tz)::date then 'today'
        when (o.due_at at time zone z.tz)::date > (now() at time zone z.tz)::date then 'upcoming'
        else 'today' end bucket) b
    where o.relationship_id = rid and h.active
      and case scope when 'mine' then o.assigned_to = me when 'given' then bm_private.task_giver(h) = me
        when 'hers' then o.assigned_to = bm_private.member_with_role(rid, 'wife') else o.assigned_to = bm_private.member_with_role(rid, 'husband') end
      and (filter = 'all' or b.bucket = filter or (filter = 'today' and b.bucket in ('today','penance')))
      -- Keep the menus readable: completed days from the last 60 days, upcoming within 14.
      and not (b.bucket = 'completed' and coalesce(o.reviewed_at, o.completed_at, o.due_at) < now() - interval '60 days')
      and not (b.bucket = 'upcoming' and o.due_at > now() + interval '14 days')
  ) s), '[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION public.bm_remove_unfinished_occurrence(occurrence_id uuid, feedback text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  insert into public.bm_library_entries(id,relationship_id,section,category,name,description,intensity,for_whom,suggested_points,suggested_repeat,suggested_currency,created_by)
  values(h.id,rid,'demand_ideas','Saved tasks',left(btrim(h.title),120),left(concat_ws(E'\n', nullif(h.description,''), 'Original schedule: ' || h.frequency || case when h.frequency='custom' then ' (' || coalesce(h.interval_days,1) || ' days)' else '' end, 'Original reward: ' || h.points || case when h.reward_currency='tokens' then ' Pet Tokens' else ' Points' end, 'Original time zone: ' || h.timezone, 'Original start: ' || h.due_at::text),4000),1,label,least(h.points,100000),case when h.frequency in ('once','daily','weekly') then h.frequency else 'once' end,h.reward_currency,me);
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
$function$;

CREATE OR REPLACE FUNCTION public.bm_library_prefill(entry_id uuid, target text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c record; e public.bm_library_entries; body text;
begin
  select * into c from bm_private.library_caller();
  if bm_library_prefill.target is null or bm_library_prefill.target not in ('demand','task','reward','favour','penance','fantasy') then
    raise exception 'Choose Demand, Task, Reward, Favour, Penance or Fantasy.' using errcode = '22023';
  end if;
  select * into e from public.bm_library_entries x where x.id = bm_library_prefill.entry_id;
  if not found or not bm_private.library_visible(e, c.rid) then raise exception 'That idea is gone.' using errcode = '22023'; end if;
  body := concat_ws(E'\n\n', nullif(e.description, ''),
    case when cardinality(e.steps) > 0 then (select string_agg(i || '. ' || s, E'\n' order by i) from unnest(e.steps) with ordinality as t(s, i)) end,
    case when e.safety <> '' then 'Safety: ' || e.safety end);
  return case bm_library_prefill.target
    when 'demand' then jsonb_build_object('target', 'demand', 'set_by', 'husband', 'title', e.name, 'description', left(body, 2000),
      'points', coalesce(e.suggested_points, e.intensity * 5), 'reward_currency', e.suggested_currency, 'frequency', coalesce(e.suggested_repeat, 'once'), 'library_entry_id', e.id)
    when 'task' then jsonb_build_object('target', 'task', 'set_by', 'wife', 'title', e.name, 'description', left(body, 2000),
      'points', coalesce(e.suggested_points, e.intensity * 5), 'reward_currency', e.suggested_currency, 'frequency', coalesce(e.suggested_repeat, 'once'), 'library_entry_id', e.id)
    when 'reward' then jsonb_build_object('target', 'reward', 'set_by', 'either', 'title', e.name, 'description', left(body, 2000),
      'cost', greatest(1, coalesce(e.suggested_points, e.intensity * 10)), 'stream', 'life')
    when 'favour' then jsonb_build_object('target', 'favour', 'set_by', 'wife', 'title', e.name, 'description', left(body, 2000),
      'cost', greatest(1, coalesce(e.suggested_points, e.intensity * 10)), 'stream', 'life')
    when 'penance' then jsonb_build_object('target', 'penance', 'set_by', 'husband', 'title', e.name, 'instructions', left(body, 2000),
      'tier', case when e.intensity <= 2 then 'light' when e.intensity = 3 then 'firm' else 'severe' end)
    when 'fantasy' then jsonb_build_object('target', 'fantasy', 'set_by', 'either', 'title', e.name, 'body', left(body, 4000),
      'location', null, 'people', '[]'::jsonb, 'words', '[]'::jsonb,
      'acts', case when e.section in ('toys_gear', 'acts', 'dom_scenes', 'sub_plays') then jsonb_build_array(left(e.name, 60)) else '[]'::jsonb end,
      'positions', case when e.section = 'positions' then jsonb_build_array(left(e.name, 60)) else '[]'::jsonb end)
    else null end
    || jsonb_build_object('source', jsonb_build_object('id', e.id, 'name', e.name, 'section', e.section));
end $function$;
