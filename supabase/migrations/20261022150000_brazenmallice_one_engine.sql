-- Rebuild Part A Phase 5: one task / reward / points engine for both partners.
--
--   * One points service, bm_private.ledger_post: every award, reward charge, docking, bonus, correction and paw-coin
--     conversion writes one permanent ledger line through it, with a stable idempotency key, never below zero, stamped
--     with who authorised it. Balances are always ledger sums (bm_balances() for both partners).
--   * One task model (bm_habits / bm_habit_occurrences) and one reward model (bm_rewards / bm_reward_claims) with a giver
--     and an assignee. Whoever set a task approves it; whoever offers a reward delivers it. For couples on the current
--     app nothing changes (he sets her tasks and rewards); switched couples (engine_version 2) can also give him tasks
--     and rewards from her side: his Favours become a view on this same engine, and only she approves his tasks.
--   * bm_task_submit / bm_task_review / bm_reward_claim / bm_reward_deliver are the general RPCs. The old names
--     (bm_complete_habit, bm_review_habit, bm_claim_reward, bm_fulfill_reward) now call them, so the current app keeps
--     exactly its behaviour, amounts and messages (the existing SQL suites prove it).
--   * Pending rewards stay an explicit step: claimed → (giver delivers) fulfilled, both sides see it, no point change.
--   * bm_needs_approval(): everything waiting on the caller, each item pointing at the item itself.
--   * The per-couple switch gains a step: his Favours (tasks, completed days, favours, claims, gifts) move into the
--     engine with their ids, and his points are carried into the ledger so the balance equals the old Favours balance.
-- Amounts, multipliers and calibration values are untouched (they live in house settings and on each item).
-- Additive for data; replaced functions keep their signatures and grants. Rollback (new migration): restore the
-- replaced functions from the migrations named next to each one below.

-- ---------------------------------------------------------------------------------------------
-- 1) Points service
-- ---------------------------------------------------------------------------------------------
create function bm_private.ledger_post(rid uuid, member uuid, amount integer, reason text, key text, actor uuid,
  occurrence uuid default null, claim uuid default null, note text default null, source uuid default null)
returns public.bm_points_ledger language plpgsql security definer set search_path = '' as $$
declare l public.bm_points_ledger; bal bigint;
begin
  -- Callers hold the relationship lock, so the balance check and the insert can't race.
  if key is null or length(key) not between 3 and 120 then raise exception 'A stable idempotency key is required' using errcode = '22023'; end if;
  select * into l from public.bm_points_ledger x where x.relationship_id = rid and x.idempotency_key = key;
  if found then
    if l.amount <> ledger_post.amount or l.user_id is distinct from member then raise exception 'Key already used' using errcode = '22023'; end if;
    return l;
  end if;
  if amount < 0 then
    select coalesce(sum(x.amount), 0) into bal from public.bm_points_ledger x where x.relationship_id = rid and x.user_id = member;
    if bal + amount < 0 then raise exception 'Not enough points' using errcode = '22023'; end if;
  end if;
  insert into public.bm_points_ledger(relationship_id, user_id, amount, reason, note, idempotency_key, authorized_by, source_ref, occurrence_id, claim_id)
  values (rid, member, amount, reason, note, key, actor, source, occurrence, claim) returning * into l;
  return l;
end $$;

create function public.bm_balances() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(m.role, jsonb_build_object('user_id', m.user_id,
    'points', (select coalesce(sum(l.amount), 0) from public.bm_points_ledger l where l.relationship_id = m.relationship_id and l.user_id = m.user_id)))
  from public.bm_members m where m.relationship_id = (select x.relationship_id from public.bm_members x where x.user_id = auth.uid())
    and bm_private.role_in(m.relationship_id) is not null
$$;

-- Manual adjustments (from 20261015020938): same rules and messages, through the service.
create or replace function public.bm_points_adjust(
  relationship_id uuid, kind text, amount integer, note text, idempotency_key text, source_ref uuid default null)
returns public.bm_points_ledger
language plpgsql security definer set search_path = '' as $$
declare
  rid uuid := bm_points_adjust.relationship_id; r text; wife uuid; l public.bm_points_ledger;
  n text := nullif(trim(coalesce(bm_points_adjust.note, '')), '');
  k text := trim(coalesce(bm_points_adjust.idempotency_key, ''));
  heading text;
begin
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'husband');
  if length(k) not between 3 and 120 then raise exception 'A stable idempotency key is required' using errcode = '22023'; end if;
  select * into l from public.bm_points_ledger x where x.relationship_id = rid and x.idempotency_key = k;
  if found then
    if l.amount <> bm_points_adjust.amount then raise exception 'Key already used' using errcode = '22023'; end if;
    return l;
  end if;
  r := case bm_points_adjust.kind when 'bonus' then 'bonus' when 'penance' then 'penance_deduction'
       when 'correction' then 'correction' else null end;
  if r is null then raise exception 'Choose bonus, penance or correction' using errcode = '22023'; end if;
  if amount is null or amount = 0 or abs(amount) > 100000 then raise exception 'Choose an amount' using errcode = '22023'; end if;
  if r = 'bonus' and amount < 0 then raise exception 'A bonus adds points' using errcode = '22023'; end if;
  if r = 'penance_deduction' and amount > 0 then raise exception 'A penance deduction takes points away' using errcode = '22023'; end if;
  if r = 'correction' and n is null then raise exception 'Say why you are correcting the points' using errcode = '22023'; end if;
  if n is not null and length(n) > 300 then raise exception 'Keep the reason under 300 characters' using errcode = '22023'; end if;
  wife := bm_private.member_with_role(rid, 'wife');
  if wife is null then raise exception 'Your partner has not joined yet' using errcode = '22023'; end if;
  l := bm_private.ledger_post(rid, wife, amount, r, k, auth.uid(), null, null, n, bm_points_adjust.source_ref);
  perform bm_private.emit(rid, 'points_adjusted', 'points', coalesce(bm_points_adjust.source_ref, rid),
    jsonb_build_object('amount', amount, 'kind', r, 'note', n));
  heading := case r
    when 'bonus' then 'A bonus: +' || amount || ' points'
    when 'penance_deduction' then 'Penance: ' || amount || ' points'
    else 'Points corrected: ' || case when amount > 0 then '+' else '' end || amount end;
  perform bm_private.notify(rid, wife, 'points_adjusted', 'points', md5(rid::text || ':' || k)::uuid, heading);
  return l;
end $$;

-- Paw-coin conversion (from 20261021120000): same rules, through the service.
create or replace function public.bm_pet_convert(relationship_id uuid, amount integer, request_id uuid)
returns public.bm_points_ledger
language plpgsql security definer set search_path = '' as $$
declare rid uuid := bm_pet_convert.relationship_id; k text; l public.bm_points_ledger;
begin
  if bm_pet_convert.request_id is null then raise exception 'A stable request_id is required' using errcode = '22023'; end if;
  k := 'pet:' || bm_pet_convert.request_id;
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'wife');
  select * into l from public.bm_points_ledger x where x.relationship_id = rid and x.idempotency_key = k;
  if found then
    if l.reason <> 'pet_shop' or l.user_id is distinct from auth.uid() or l.amount <> -bm_pet_convert.amount then
      raise exception 'Request ID already used' using errcode = '22023';
    end if;
    return l;
  end if;
  if bm_pet_convert.amount is null or bm_pet_convert.amount not between 1 and 5000 then
    raise exception 'Choose between 1 and 5000 points' using errcode = '22023';
  end if;
  l := bm_private.ledger_post(rid, auth.uid(), -bm_pet_convert.amount, 'pet_shop', k, auth.uid(), null, null, 'Paw coins for her pet');
  perform bm_private.emit(rid, 'points_spent', 'points', bm_pet_convert.request_id,
    jsonb_build_object('amount', -bm_pet_convert.amount, 'kind', 'pet_shop'));
  return l;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2) Tasks and rewards in both directions
-- ---------------------------------------------------------------------------------------------
alter table public.bm_habits drop constraint if exists bm_habits_frequency_check;

alter table public.bm_habits add constraint bm_habits_frequency_check
  check (frequency in ('once','daily','weekly','custom','weekdays','weekends'));

alter table public.bm_habits add column if not exists auto_rule text check (auto_rule is null or length(auto_rule) <= 80),
  add column if not exists link text check (link is null or (left(link, 1) = '/' and length(link) <= 120));

-- Recurrence (from 20261008064956) plus weekday and weekend schedules.
create or replace function bm_private.materialize(hid uuid) returns void language plpgsql security definer set search_path='' as $$
declare h public.bm_habits; step_days integer; first_n integer; last_n integer;
begin
  select * into h from public.bm_habits where id=hid;
  if not found or not h.active or h.assigned_to is null then return; end if;
  if h.frequency='once' then
    insert into public.bm_habit_occurrences(relationship_id,habit_id,assigned_to,due_at,points)
    values(h.relationship_id,h.id,h.assigned_to,h.due_at,h.points) on conflict(habit_id,due_at) do nothing;
  else
    step_days:=case h.frequency when 'daily' then 1 when 'weekdays' then 1 when 'weekends' then 1 when 'weekly' then 7 else h.interval_days end;
    first_n:=greatest(0,floor(((now() at time zone h.timezone)::date-(h.due_at at time zone h.timezone)::date)::numeric/step_days)::integer-1);
    last_n:=greatest(-1,floor((((now() at time zone h.timezone)::date+90)-(h.due_at at time zone h.timezone)::date)::numeric/step_days)::integer);
    insert into public.bm_habit_occurrences(relationship_id,habit_id,assigned_to,due_at,points)
    select h.relationship_id,h.id,h.assigned_to,((h.due_at at time zone h.timezone)+n*step_days*interval '1 day') at time zone h.timezone,h.points
    from generate_series(first_n,last_n) n
    where h.frequency not in ('weekdays','weekends')
       or (h.frequency='weekdays') = (extract(isodow from ((h.due_at at time zone h.timezone)+n*step_days*interval '1 day')) between 1 and 5)
    on conflict(habit_id,due_at) do nothing;
  end if;
end $$;

-- The other member of a couple.
create function bm_private.partner_of(rid uuid, member uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select m.user_id from public.bm_members m where m.relationship_id = rid and m.user_id <> member limit 1
$$;

-- Who approves an occurrence / delivers a claim: the giver who set it (or, if that account is gone, the partner).
create function bm_private.task_giver(h public.bm_habits) returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce((select m.user_id from public.bm_members m where m.relationship_id = h.relationship_id and m.user_id = h.created_by),
                  bm_private.partner_of(h.relationship_id, h.assigned_to))
$$;

create function bm_private.reward_giver(r public.bm_rewards) returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce((select m.user_id from public.bm_members m where m.relationship_id = r.relationship_id and m.user_id = r.created_by),
                  bm_private.partner_of(r.relationship_id, r.assigned_to))
$$;

-- Assignment rules (from 20261008065332). Current-app couples: unchanged (he sets, she is assigned).
-- Switched couples: either partner sets tasks and rewards for the other; only the giver edits them.
-- Penance stays his to set for her. The engine's own copy step (bm.syncing) writes rows as they were.
create or replace function bm_private.assignment_guard() returns trigger language plpgsql security definer set search_path='' as $$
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
  new.updated_at:=now(); return new;
end $$;

-- Events (from 20261008065332): the engine's copy step adds history silently, then schedules explicitly.
create or replace function bm_private.assignment_events() returns trigger language plpgsql security definer set search_path='' as $$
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
    if tg_op='UPDATE' and (to_jsonb(new)->'due_at',to_jsonb(new)->'points',to_jsonb(new)->'frequency',to_jsonb(new)->'interval_days',to_jsonb(new)->'timezone',new.assigned_to) is distinct from
      (to_jsonb(old)->'due_at',to_jsonb(old)->'points',to_jsonb(old)->'frequency',to_jsonb(old)->'interval_days',to_jsonb(old)->'timezone',old.assigned_to) then
      delete from public.bm_habit_occurrences where habit_id=new.id and completed_at is null;
    end if;
    perform bm_private.materialize(new.id);
  end if;
  return new;
end $$;

-- Switched couples: either partner may write tasks and rewards they give (the guard above enforces the rest).
create policy giver_insert on public.bm_habits for insert to authenticated
  with check (created_by = (select auth.uid()) and bm_private.role_in(relationship_id) is not null and bm_private.engine_of(relationship_id) = 2);

create policy giver_update on public.bm_habits for update to authenticated
  using (created_by = (select auth.uid()) and bm_private.engine_of(relationship_id) = 2)
  with check (created_by = (select auth.uid()) and bm_private.role_in(relationship_id) is not null);

create policy giver_insert on public.bm_rewards for insert to authenticated
  with check (created_by = (select auth.uid()) and bm_private.role_in(relationship_id) is not null and bm_private.engine_of(relationship_id) = 2);

create policy giver_update on public.bm_rewards for update to authenticated
  using (created_by = (select auth.uid()) and bm_private.engine_of(relationship_id) = 2)
  with check (created_by = (select auth.uid()) and bm_private.role_in(relationship_id) is not null);

grant execute on function bm_private.engine_of(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3) The lifecycle: submit → approve (points once) → claim (one charge) → pending → delivered
-- ---------------------------------------------------------------------------------------------
create function public.bm_task_submit(occurrence_id uuid) returns public.bm_habit_occurrences
language plpgsql security definer set search_path='' as $$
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
  perform bm_private.emit(rid,'habit_submitted','habit',o.habit_id,jsonb_build_object('title',h.title,'occurrence_id',o.id,'points',o.points));
  who := case bm_private.role_in(rid) when 'wife' then 'She says' else 'He says' end;
  perform bm_private.notify_upsert(rid,bm_private.task_giver(h),'review_requested','habit',o.id,'Review: '||h.title,who||' it’s done. Your verdict?');
  return o;
end $$;

create function public.bm_task_review(occurrence_id uuid, approve boolean, feedback text) returns public.bm_habit_occurrences
language plpgsql security definer set search_path='' as $$
declare o public.bm_habit_occurrences; rid uuid; h public.bm_habits; note text:=trim(feedback);
begin
  select relationship_id into rid from public.bm_habit_occurrences where id=occurrence_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  select * into h from public.bm_habits where id=(select habit_id from public.bm_habit_occurrences where id=occurrence_id);
  -- Only the partner who set the task judges it (for his Favours tasks: only she).
  if bm_private.task_giver(h) is distinct from auth.uid() then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  if approve is null then raise exception 'Choose approve or send back' using errcode='22023'; end if;
  if note is null or length(note) not between 1 and 2000 then raise exception 'Feedback is required' using errcode='22023'; end if;
  select * into o from public.bm_habit_occurrences where id=occurrence_id for update;
  if approve and o.review_status='approved' then return o; end if;
  if o.review_status is distinct from 'pending' then raise exception 'Nothing to review' using errcode='22023'; end if;
  if approve then
    update public.bm_habit_occurrences set review_status='approved',review_feedback=note,reviewed_at=now(),reviewed_by=auth.uid()
      where id=o.id returning * into o;
    perform bm_private.ledger_post(rid,o.completed_by,o.points,'habit_completed','award:'||o.id,auth.uid(),o.id);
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

create function public.bm_reward_claim(reward_id uuid, request_id uuid) returns public.bm_reward_claims
language plpgsql security definer set search_path='' as $$
declare r public.bm_rewards; c public.bm_reward_claims; rid uuid; who text;
begin
  if request_id is null then raise exception 'A stable request_id is required' using errcode='22023'; end if;
  select relationship_id into rid from public.bm_rewards where id=reward_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  select * into c from public.bm_reward_claims where relationship_id=rid and bm_reward_claims.request_id=bm_reward_claim.request_id;
  if found then
    if c.reward_id<>reward_id or c.claimed_by is distinct from auth.uid() then raise exception 'Request ID already used' using errcode='22023'; end if;
    return c;
  end if;
  select * into r from public.bm_rewards where id=reward_id for update;
  if not r.active or r.assigned_to is distinct from auth.uid() then raise exception 'Reward is unavailable' using errcode='42501'; end if;
  if exists(select 1 from public.bm_reward_claims x where x.reward_id=r.id and x.status='claimed') then
    raise exception 'This reward is already pending delivery' using errcode='22023';
  end if;
  if r.availability_limit is not null and (select count(*) from public.bm_reward_claims where bm_reward_claims.reward_id=r.id)>=r.availability_limit then raise exception 'Reward availability limit reached' using errcode='22023'; end if;
  if (select coalesce(sum(amount),0) from public.bm_points_ledger where relationship_id=rid and user_id=auth.uid())<r.cost then raise exception 'Not enough points' using errcode='22023'; end if;
  insert into public.bm_reward_claims(relationship_id,reward_id,claimed_by,request_id,cost) values(rid,r.id,auth.uid(),request_id,r.cost) returning * into c;
  perform bm_private.ledger_post(rid,auth.uid(),-r.cost,'reward_claimed','redeem:'||c.id,auth.uid(),null,c.id);
  perform bm_private.emit(rid,'reward_claimed','reward',r.id,jsonb_build_object('title',r.title,'claim_id',c.id,'cost',r.cost));
  perform bm_private.emit(rid,'points_spent','points',c.id,jsonb_build_object('amount',-r.cost,'reward_id',r.id));
  who := case bm_private.role_in(rid) when 'wife' then 'She' else 'He' end;
  perform bm_private.notify_upsert(rid,bm_private.reward_giver(r),'reward_claimed','reward',r.id,
    'Reward claimed: '||r.title,who||' spent '||r.cost||' points on it. Time to deliver.');
  return c;
end $$;

create function public.bm_reward_deliver(claim_id uuid) returns public.bm_reward_claims
language plpgsql security definer set search_path='' as $$
declare c public.bm_reward_claims; rid uuid; was text; r public.bm_rewards;
begin
  select relationship_id into rid from public.bm_reward_claims where id=claim_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  select * into r from public.bm_rewards where id=(select reward_id from public.bm_reward_claims where id=claim_id);
  if bm_private.reward_giver(r) is distinct from auth.uid() then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  select status into was from public.bm_reward_claims where id=claim_id for update;
  update public.bm_reward_claims set status='fulfilled',fulfilled_at=coalesce(fulfilled_at,now()) where id=claim_id returning * into c;
  -- Retries of an already fulfilled claim change nothing and alert nobody. Delivery never moves points.
  if was='claimed' then
    perform bm_private.emit(rid,'reward_fulfilled','reward',c.reward_id,jsonb_build_object('title',r.title,'claim_id',c.id));
    perform bm_private.notify_upsert(rid,c.claimed_by,'reward_fulfilled','reward',c.reward_id,
      'Reward delivered: '||coalesce(r.title,'your reward'),case when bm_private.role_in(rid)='wife' then 'She' else 'He' end||' marked it as given. Enjoy it.');
    if not exists(select 1 from public.bm_reward_claims x where x.reward_id=c.reward_id and x.status='claimed') then
      update public.bm_notifications set read_at=coalesce(read_at,now())
      where user_id=auth.uid() and kind='reward_claimed' and item_type='reward' and item_id=c.reward_id;
    end if;
  end if;
  return c;
end $$;

-- The current app's names call the engine (he sets for her, so the rules resolve exactly as before).
create or replace function public.bm_complete_habit(occurrence_id uuid) returns public.bm_habit_occurrences
language sql security definer set search_path='' as $$ select public.bm_task_submit(occurrence_id) $$;

create or replace function public.bm_review_habit(occurrence_id uuid, approve boolean, feedback text) returns public.bm_habit_occurrences
language sql security definer set search_path='' as $$ select public.bm_task_review(occurrence_id, approve, feedback) $$;

create or replace function public.bm_claim_reward(reward_id uuid, request_id uuid) returns public.bm_reward_claims
language sql security definer set search_path='' as $$ select public.bm_reward_claim(reward_id, request_id) $$;

create or replace function public.bm_fulfill_reward(claim_id uuid) returns public.bm_reward_claims
language sql security definer set search_path='' as $$ select public.bm_reward_deliver(claim_id) $$;

-- ---------------------------------------------------------------------------------------------
-- 4) One "Needs Approval" queue: everything waiting on the caller, pointing at the item itself
-- ---------------------------------------------------------------------------------------------
create function public.bm_needs_approval() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; role text; out jsonb := '[]'::jsonb;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  role := bm_private.role_in(rid);
  if role is null then raise exception 'Please set up a relationship' using errcode = '42501'; end if;
  -- Task submissions I set.
  out := out || coalesce((select jsonb_agg(jsonb_build_object('type','task_submission','id',o.id,'title',h.title,'points',o.points,
      'at',o.completed_at,'route','/approvals?item='||o.id) order by o.completed_at)
    from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id
    where o.relationship_id = rid and o.review_status = 'pending' and bm_private.task_giver(h) = me), '[]');
  -- Claims of rewards I give, waiting to be delivered.
  out := out || coalesce((select jsonb_agg(jsonb_build_object('type','reward_claim','id',c.id,'title',r.title,'cost',c.cost,
      'at',c.claimed_at,'route','/approvals?item='||c.id) order by c.claimed_at)
    from public.bm_reward_claims c join public.bm_rewards r on r.id = c.reward_id
    where c.relationship_id = rid and c.status = 'claimed' and bm_private.reward_giver(r) = me), '[]');
  if role = 'husband' then
    -- Penance paid (or added to after "revise") and not yet accepted.
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','penance_review','id',p.id,'title',p.title,
        'at',greatest(pc.completed_at, (select max(s.created_at) from public.bm_penance_submissions s where s.punishment_id = p.id)),
        'route','/approvals?item='||p.id))
      from public.bm_punishments p join public.bm_punishment_completions pc on pc.punishment_id = p.id
      where p.relationship_id = rid and coalesce((select v.verdict from public.bm_penance_reviews v where v.punishment_id = p.id
          and v.author_id = me order by v.created_at desc limit 1), '') <> 'accepted'
        and coalesce((select max(v.created_at) from public.bm_penance_reviews v where v.punishment_id = p.id and v.author_id = me), '-infinity')
          < greatest(pc.completed_at, coalesce((select max(s.created_at) from public.bm_penance_submissions s where s.punishment_id = p.id), '-infinity'))), '[]');
    -- Her reminders waiting for his decision on their current version.
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','reminder_approval','id',y.id,'title',y.title,
        'at',y.updated_at,'route','/approvals?item='||y.id))
      from public.bm_reminders y
      where y.relationship_id = rid and y.author_id = bm_private.member_with_role(rid, 'wife') and y.status = 'active'
        and not exists(select 1 from bm_private.reminder_approval_v2(rid, y.id) a where a.id is not null and a.rev = y.rev)), '[]');
    -- Her contraception proposal.
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','contraception','id',c.id,'title','Contraception plan',
        'at',c.submitted_at,'route','/approvals?item='||c.id))
      from public.bm_contraception_proposals c where c.relationship_id = rid and c.status = 'pending'), '[]');
  end if;
  return out;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 5) Switch step: his Favours move into the engine (ids kept), his points into the ledger
-- ---------------------------------------------------------------------------------------------
create function bm_private.engine_step_favours(rid uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare wife uuid := bm_private.member_with_role(rid, 'wife'); husband uuid := bm_private.member_with_role(rid, 'husband');
  tz text; target bigint; have bigint; fix bigint := 0; skipped_done int; skipped_claims int; zero_costs int; h record;
begin
  if wife is null or husband is null then return jsonb_build_object('skipped', 'partner not joined'); end if;
  tz := bm_private.member_tz(rid, husband);
  target := greatest(0, bm_private.favour_balance(rid));   -- what the Favours screen showed him
  perform set_config('bm.syncing', 'on', true);
  -- Her tasks for him → engine tasks she gives him.
  insert into public.bm_habits(id, relationship_id, title, description, assigned_to, created_by, active, due_at, timezone,
    frequency, interval_days, points, auto_rule, link, created_at, updated_at)
  select t.id, rid, left(t.title, 160), left(coalesce(t.details, ''), 10000), husband, t.author_id, t.status = 'active',
    ((t.start_date + coalesce(nullif(t.time, ''), '12:00')::time) at time zone tz), tz,
    case t.repeat when 'once' then 'once' when 'weekdays' then 'weekdays' when 'weekends' then 'weekends' else 'daily' end, null,
    least(1000000, greatest(0, coalesce(t.points, 0))), t.auto, t.link, t.created_at, t.updated_at
  from public.bm_favour_tasks t where t.relationship_id = rid and t.author_id = wife
  on conflict (id) do nothing;
  -- Each day he did one → an approved occurrence (done before approvals existed) and its points.
  insert into public.bm_habit_occurrences(id, relationship_id, habit_id, assigned_to, due_at, points, completed_at, completed_by,
    review_status, review_feedback, reviewed_at, reviewed_by)
  select d.id, rid, d.task_id, husband, ((d.day + coalesce(nullif(t.time, ''), '12:00')::time) at time zone tz),
    least(coalesce(d.points, 0), coalesce(t.points, 0)), d.created_at, d.author_id,
    'approved', 'Done before approvals', d.created_at, wife
  from public.bm_favour_task_done d join public.bm_favour_tasks t on t.id = d.task_id and t.relationship_id = rid and t.author_id = wife
  where d.relationship_id = rid and d.author_id = husband
  on conflict do nothing;
  insert into public.bm_points_ledger(relationship_id, user_id, amount, reason, note, idempotency_key, authorized_by, occurrence_id, created_at)
  select rid, husband, o.points, 'habit_completed', 'Favours: done before approvals', 'award:' || o.id, wife, o.id, o.completed_at
  from public.bm_habit_occurrences o join public.bm_favour_task_done d on d.id = o.id
  where o.relationship_id = rid
  on conflict do nothing;
  select count(*) into skipped_done from public.bm_favour_task_done d where d.relationship_id = rid
    and not exists(select 1 from public.bm_habit_occurrences o where o.id = d.id);
  -- Her wifely favours → engine rewards she gives him.
  select count(*) into zero_costs from public.bm_favours f where f.relationship_id = rid and f.author_id = wife and coalesce(f.cost, 0) < 1;
  insert into public.bm_rewards(id, relationship_id, title, description, assigned_to, created_by, active, cost, created_at, updated_at)
  select f.id, rid, left(f.title, 160), left(coalesce(f.details, ''), 10000), husband, f.author_id, f.status = 'active',
    least(1000000, greatest(1, coalesce(f.cost, 1))), f.created_at, f.updated_at
  from public.bm_favours f where f.relationship_id = rid and f.author_id = wife
  on conflict (id) do nothing;
  -- His claims → engine claims (delivered when she gave it) and their charges.
  insert into public.bm_reward_claims(id, relationship_id, reward_id, claimed_by, request_id, cost, status, claimed_at, fulfilled_at)
  select c.id, rid, c.favour_id, c.author_id, c.id, greatest(1, coalesce(c.cost, 1)),
    case when g.id is null then 'claimed' else 'fulfilled' end, c.created_at, g.created_at
  from public.bm_favour_claims c join public.bm_rewards r on r.id = c.favour_id
  left join lateral (select x.id, x.created_at from public.bm_favour_given x where x.claim_id = c.id order by x.created_at limit 1) g on true
  where c.relationship_id = rid and c.author_id = husband
  on conflict do nothing;
  insert into public.bm_points_ledger(relationship_id, user_id, amount, reason, note, idempotency_key, authorized_by, claim_id, created_at)
  select rid, husband, -c.cost, 'reward_claimed', 'Favours claim', 'redeem:' || c.id, husband, c.id, c.claimed_at
  from public.bm_reward_claims c join public.bm_favour_claims f on f.id = c.id
  where c.relationship_id = rid
  on conflict do nothing;
  select count(*) into skipped_claims from public.bm_favour_claims c where c.relationship_id = rid
    and not exists(select 1 from public.bm_reward_claims x where x.id = c.id);
  -- His balance must equal what Favours showed him. Anything the old screen hid (it never showed below zero,
  -- and claims on favours that no longer exist still counted) is one visible correction line.
  select coalesce(sum(l.amount), 0) into have from public.bm_points_ledger l where l.relationship_id = rid and l.user_id = husband;
  if have <> target then
    fix := target - have;
    insert into public.bm_points_ledger(relationship_id, user_id, amount, reason, note, idempotency_key, authorized_by)
    values (rid, husband, fix, 'correction', 'Balance carried over from the Favours menu', 'favours-carry:' || rid, wife);
  end if;
  perform set_config('bm.syncing', 'off', true);
  for h in select x.id from public.bm_habits x where x.relationship_id = rid and x.assigned_to = husband and x.active loop
    perform bm_private.materialize(h.id);
  end loop;
  if (select coalesce(sum(l.amount), 0) from public.bm_points_ledger l where l.relationship_id = rid and l.user_id = husband) <> target then
    raise exception 'His points didn''t carry over cleanly. Nothing changed.' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'tasks', (select count(*) from public.bm_habits x join public.bm_favour_tasks t on t.id = x.id where x.relationship_id = rid),
    'days_done', (select count(*) from public.bm_habit_occurrences o join public.bm_favour_task_done d on d.id = o.id where o.relationship_id = rid),
    'days_not_carried', skipped_done,
    'favours', (select count(*) from public.bm_rewards x join public.bm_favours f on f.id = x.id where x.relationship_id = rid),
    'favours_cost_raised_to_1', zero_costs,
    'claims', (select count(*) from public.bm_reward_claims x join public.bm_favour_claims f on f.id = x.id where x.relationship_id = rid),
    'claims_not_carried', skipped_claims,
    'his_balance', target, 'correction', fix);
end $$;

-- After the switch the favour tables are history: new his-tasks and favours are engine tasks and rewards.
create function bm_private.favour_frozen() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('bm.syncing', true) = 'on' then return new; end if;
  raise exception 'His tasks and favours now live with the rest of your tasks and rewards. Reload the app.' using errcode = '22023';
end $$;

do $$ declare t text; begin
  foreach t in array array['bm_favour_tasks','bm_favour_task_done','bm_favours','bm_favour_claims','bm_favour_given'] loop
    execute format('create trigger bm_favour_frozen before insert or update on public.%I for each row execute function bm_private.favour_frozen()', t);
  end loop;
end $$;

-- The switch (from 20261022140000) gains the favours step.
create or replace function public.bm_engine_upgrade() returns jsonb language plpgsql security definer set search_path = '' as $$
declare rid uuid; n public.bm_notes; snap jsonb; rep jsonb; bad text; fav jsonb;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  if rid is null or bm_private.role_in(rid) is null then raise exception 'Please set up a relationship' using errcode = '42501'; end if;
  perform bm_private.lock_relationship(rid);
  if bm_private.engine_of(rid) = 2 then
    return (select u.report from bm_private.engine_upgrades u where u.relationship_id = rid);
  end if;
  if not bm_private.engine_upgrade_allowed(rid) then
    raise exception 'Your couple moves to the new Scott.AI after the final review.' using errcode = '22023';
  end if;
  snap := bm_private.take_snapshot('couple ' || rid || ' before switch');
  for n in select * from public.bm_notes x where x.relationship_id = rid and left(x.body, 1) = '{' order by x.created_at, x.id loop
    perform bm_private.sync_note_safe(n);
  end loop;
  select string_agg(format('%s %s/%s/%s', r.note_type, r.notes, r.copied, r.unparsed), '; ') into bad
    from bm_private.note_migration_report_for(rid) r where not r.ok;
  if bad is not null then raise exception 'Your data didn''t copy cleanly (%). Nothing changed.', bad using errcode = '22023'; end if;
  select jsonb_object_agg(r.note_type, jsonb_build_object('notes', r.notes, 'copied', r.copied, 'unparsed', r.unparsed))
    into rep from bm_private.note_migration_report_for(rid) r where r.notes > 0;
  fav := bm_private.engine_step_favours(rid);
  rep := jsonb_build_object('snapshot_id', snap->'id', 'types', coalesce(rep, '{}'::jsonb), 'favours', fav, 'upgraded_at', now());
  update public.bm_relationships set engine_version = 2 where id = rid;
  insert into bm_private.engine_upgrades(relationship_id, upgraded_by, snapshot_id, report) values (rid, auth.uid(), (snap->>'id')::bigint, rep);
  perform bm_private.emit(rid, 'engine_upgraded', 'relationship', rid, jsonb_build_object('engine_version', 2));
  return rep;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 6) Privileges
-- ---------------------------------------------------------------------------------------------
revoke all on function bm_private.ledger_post(uuid, uuid, integer, text, text, uuid, uuid, uuid, text, uuid),
  bm_private.partner_of(uuid, uuid), bm_private.task_giver(public.bm_habits), bm_private.reward_giver(public.bm_rewards),
  bm_private.engine_step_favours(uuid), bm_private.favour_frozen(), bm_private.materialize(uuid),
  bm_private.assignment_guard(), bm_private.assignment_events()
  from public, anon, authenticated;

revoke all on function public.bm_balances(), public.bm_task_submit(uuid), public.bm_task_review(uuid, boolean, text),
  public.bm_reward_claim(uuid, uuid), public.bm_reward_deliver(uuid), public.bm_needs_approval(), public.bm_engine_upgrade(),
  public.bm_complete_habit(uuid), public.bm_review_habit(uuid, boolean, text), public.bm_claim_reward(uuid, uuid),
  public.bm_fulfill_reward(uuid), public.bm_points_adjust(uuid, text, integer, text, text, uuid), public.bm_pet_convert(uuid, integer, uuid)
  from public, anon, authenticated;

grant execute on function public.bm_balances(), public.bm_task_submit(uuid), public.bm_task_review(uuid, boolean, text),
  public.bm_reward_claim(uuid, uuid), public.bm_reward_deliver(uuid), public.bm_needs_approval(), public.bm_engine_upgrade(),
  public.bm_complete_habit(uuid), public.bm_review_habit(uuid, boolean, text), public.bm_claim_reward(uuid, uuid),
  public.bm_fulfill_reward(uuid), public.bm_points_adjust(uuid, text, integer, text, text, uuid), public.bm_pet_convert(uuid, integer, uuid)
  to authenticated;

notify pgrst, 'reload schema';
