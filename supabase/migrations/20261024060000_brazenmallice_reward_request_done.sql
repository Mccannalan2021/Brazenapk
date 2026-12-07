-- Rewards: request → giver approves → claimer marks it done → giver's feedback completes it (Backend task 3fb9429e33,
-- owner's request 2026-10-24; mobile contract docs/backend/contract-reward-done.md). Both directions: her rewards from
-- him and his rewards from her.
--
-- Lifecycle of a bm_reward_claims row:
--   requested --(giver approves: points/tokens move now)--> claimed --(claimer marks done)--> done --(giver's feedback)--> fulfilled
--   requested --(giver declines: nothing moves)--> declined
-- bm_reward_claim (direct claim, pays at once) stays for older builds; bm_reward_deliver still closes claimed or done.
-- "Open" claim = requested, claimed or done: a reward with an open claim can't be requested or claimed again. The
-- availability limit counts every claim except declined ones. Points move only when a claim becomes 'claimed'.
--
-- Additive: six new columns with defaults, a wider status check, four new RPCs, and five functions re-created from their
-- current bodies (live bodies checked identical to the repository first). Existing rows keep their status. The real
-- couple's open 'claimed' claims now wait for the claimer's "Mark it done". No whole-database snapshot, no data change.
-- Rollback (new migration): drop the four new functions; re-create bm_reward_claim and bm_pet_status from
-- 20261022160000, bm_reward_deliver from 20261022150000, bm_needs_approval from 20261022200000 and bm_rewards_status
-- from 20261022180000; move any requested/declined rows out (or delete them) and restore the check
-- (status in ('claimed','fulfilled')); the new columns can stay.

-- 1) Schema -----------------------------------------------------------------------------------------------------------
alter table public.bm_reward_claims drop constraint bm_reward_claims_status_check;

alter table public.bm_reward_claims add constraint bm_reward_claims_status_check
  check (status in ('requested', 'claimed', 'done', 'fulfilled', 'declined'));

alter table public.bm_reward_claims
  add column request_note text not null default '' check (length(request_note) <= 2000),
  add column decided_at timestamptz,
  add column decision_note text not null default '' check (length(decision_note) <= 2000),
  add column done_at timestamptz,
  add column done_note text not null default '' check (length(done_note) <= 2000),
  add column feedback text not null default '' check (length(feedback) <= 2000);

-- 2) Direct claim (older builds): the pending guard covers every open claim; declined claims don't use up the limit.
create or replace function public.bm_reward_claim(reward_id uuid, request_id uuid) returns public.bm_reward_claims
language plpgsql security definer set search_path='' as $$
declare r public.bm_rewards; c public.bm_reward_claims; rid uuid; who text; unit text;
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
  if r.locked then raise exception 'He has locked this one for now.' using errcode='22023'; end if;
  if exists(select 1 from public.bm_reward_claims x where x.reward_id=r.id and x.status in ('requested','claimed','done')) then
    raise exception 'This reward is already pending delivery' using errcode='22023';
  end if;
  if r.availability_limit is not null and (select count(*) from public.bm_reward_claims where bm_reward_claims.reward_id=r.id and bm_reward_claims.status<>'declined')>=r.availability_limit then raise exception 'Reward availability limit reached' using errcode='22023'; end if;
  if r.currency = 'tokens' then
    if bm_private.token_balance(rid, auth.uid())<r.cost then raise exception 'Not enough Pet Tokens' using errcode='22023'; end if;
  elsif (select coalesce(sum(amount),0) from public.bm_points_ledger where relationship_id=rid and user_id=auth.uid())<r.cost then
    raise exception 'Not enough points' using errcode='22023';
  end if;
  insert into public.bm_reward_claims(relationship_id,reward_id,claimed_by,request_id,cost,currency) values(rid,r.id,auth.uid(),request_id,r.cost,r.currency) returning * into c;
  if r.currency = 'tokens' then
    perform bm_private.token_post(rid,auth.uid(),-r.cost,'pet_reward','redeem:'||c.id,auth.uid(),left(r.title,300),c.id);
  else
    perform bm_private.ledger_post(rid,auth.uid(),-r.cost,'reward_claimed','redeem:'||c.id,auth.uid(),null,c.id);
    perform bm_private.emit(rid,'points_spent','points',c.id,jsonb_build_object('amount',-r.cost,'reward_id',r.id));
  end if;
  perform bm_private.emit(rid,'reward_claimed','reward',r.id,jsonb_build_object('title',r.title,'claim_id',c.id,'cost',r.cost,'currency',r.currency));
  who := case bm_private.role_in(rid) when 'wife' then 'She' else 'He' end;
  unit := case r.currency when 'tokens' then ' Pet Tokens' else ' points' end;
  perform bm_private.notify_upsert(rid,bm_private.reward_giver(r),'reward_claimed','reward',r.id,
    'Reward claimed: '||r.title,who||' spent '||r.cost||unit||' on it. Time to deliver.');
  return c;
end $$;

-- 3) Request: the same checks as a direct claim, but nothing is paid until the giver approves.
create function public.bm_reward_request(reward_id uuid, request_id uuid, note text default '') returns public.bm_reward_claims
language plpgsql security definer set search_path = '' as $$
declare r public.bm_rewards; c public.bm_reward_claims; rid uuid; who text; unit text; n text := left(btrim(coalesce(note, '')), 2000);
begin
  if request_id is null then raise exception 'A stable request_id is required' using errcode = '22023'; end if;
  select x.relationship_id into rid from public.bm_rewards x where x.id = bm_reward_request.reward_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode = '42501'; end if;
  select * into c from public.bm_reward_claims x where x.relationship_id = rid and x.request_id = bm_reward_request.request_id;
  if found then
    if c.reward_id <> bm_reward_request.reward_id or c.claimed_by is distinct from auth.uid() then raise exception 'Request ID already used' using errcode = '22023'; end if;
    return c;
  end if;
  select * into r from public.bm_rewards x where x.id = bm_reward_request.reward_id for update;
  if not r.active or r.assigned_to is distinct from auth.uid() then raise exception 'Reward is unavailable' using errcode = '42501'; end if;
  if r.locked then raise exception 'He has locked this one for now.' using errcode = '22023'; end if;
  if exists(select 1 from public.bm_reward_claims x where x.reward_id = r.id and x.status in ('requested','claimed','done')) then
    raise exception 'This reward is already pending delivery' using errcode = '22023';
  end if;
  if r.availability_limit is not null and (select count(*) from public.bm_reward_claims x where x.reward_id = r.id and x.status <> 'declined') >= r.availability_limit then
    raise exception 'Reward availability limit reached' using errcode = '22023';
  end if;
  if r.currency = 'tokens' then
    if bm_private.token_balance(rid, auth.uid()) < r.cost then raise exception 'Not enough Pet Tokens' using errcode = '22023'; end if;
  elsif (select coalesce(sum(l.amount), 0) from public.bm_points_ledger l where l.relationship_id = rid and l.user_id = auth.uid()) < r.cost then
    raise exception 'Not enough points' using errcode = '22023';
  end if;
  insert into public.bm_reward_claims(relationship_id, reward_id, claimed_by, request_id, cost, currency, status, request_note)
  values (rid, r.id, auth.uid(), bm_reward_request.request_id, r.cost, r.currency, 'requested', n) returning * into c;
  perform bm_private.emit(rid, 'reward_requested', 'reward', r.id,
    jsonb_build_object('title', r.title, 'claim_id', c.id, 'cost', r.cost, 'currency', r.currency, 'note', n));
  who := case bm_private.role_in(rid) when 'wife' then 'She' else 'He' end;
  unit := case r.currency when 'tokens' then ' Pet Tokens' else ' points' end;
  perform bm_private.notify_upsert(rid, bm_private.reward_giver(r), 'reward_requested', 'reward', r.id,
    'Reward requested: ' || r.title,
    who || ' asks for it (' || r.cost || unit || ')' || case when n <> '' then ': “' || n || '”' else '' end || '. Approve?');
  return c;
end $$;

-- 4) The giver approves (pays now, exactly like a direct claim) or declines (nothing moves).
create function public.bm_reward_decide(claim_id uuid, approve boolean, note text default '') returns public.bm_reward_claims
language plpgsql security definer set search_path = '' as $$
declare c public.bm_reward_claims; r public.bm_rewards; rid uuid; n text := left(btrim(coalesce(note, '')), 2000); bal bigint;
begin
  if approve is null then raise exception 'Choose approve or decline' using errcode = '22023'; end if;
  select x.relationship_id into rid from public.bm_reward_claims x where x.id = bm_reward_decide.claim_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode = '42501'; end if;
  select * into c from public.bm_reward_claims x where x.id = bm_reward_decide.claim_id for update;
  select * into r from public.bm_rewards x where x.id = c.reward_id;
  if bm_private.reward_giver(r) is distinct from auth.uid() then
    raise exception 'Only whoever gives this reward can decide' using errcode = '42501';
  end if;
  -- Retries (and decisions on anything already past the request) change nothing and alert nobody.
  if c.status <> 'requested' then return c; end if;
  if approve then
    if c.claimed_by is null then raise exception 'That account is gone' using errcode = '22023'; end if;
    if c.currency = 'tokens' then
      if bm_private.token_balance(rid, c.claimed_by) < c.cost then raise exception 'Not enough Pet Tokens' using errcode = '22023'; end if;
    else
      select coalesce(sum(l.amount), 0) into bal from public.bm_points_ledger l where l.relationship_id = rid and l.user_id = c.claimed_by;
      if bal < c.cost then raise exception 'Not enough points' using errcode = '22023'; end if;
    end if;
    update public.bm_reward_claims x set status = 'claimed', decided_at = now(), decision_note = n where x.id = c.id returning * into c;
    if c.currency = 'tokens' then
      perform bm_private.token_post(rid, c.claimed_by, -c.cost, 'pet_reward', 'redeem:' || c.id, auth.uid(), left(r.title, 300), c.id);
    else
      perform bm_private.ledger_post(rid, c.claimed_by, -c.cost, 'reward_claimed', 'redeem:' || c.id, auth.uid(), null, c.id);
      perform bm_private.emit(rid, 'points_spent', 'points', c.id, jsonb_build_object('amount', -c.cost, 'reward_id', r.id));
    end if;
    perform bm_private.emit(rid, 'reward_approved', 'reward', r.id,
      jsonb_build_object('title', r.title, 'claim_id', c.id, 'cost', c.cost, 'currency', c.currency, 'note', n));
    perform bm_private.notify_upsert(rid, c.claimed_by, 'reward_approved', 'reward', r.id, 'Reward approved: ' || r.title,
      case when n <> '' then '“' || n || '” ' else '' end || 'Mark it done once you’ve had it.');
  else
    update public.bm_reward_claims x set status = 'declined', decided_at = now(), decision_note = n where x.id = c.id returning * into c;
    perform bm_private.emit(rid, 'reward_declined', 'reward', r.id, jsonb_build_object('title', r.title, 'claim_id', c.id, 'note', n));
    perform bm_private.notify_upsert(rid, c.claimed_by, 'reward_declined', 'reward', r.id, 'Not this time: ' || r.title,
      case when n <> '' then '“' || n || '”' else 'Your request was declined. Nothing was spent.' end);
  end if;
  update public.bm_notifications x set read_at = coalesce(x.read_at, now())
  where x.user_id = auth.uid() and x.kind = 'reward_requested' and x.item_type = 'reward' and x.item_id = r.id;
  return c;
end $$;

-- 5) The claimer marks it done; it goes to the giver for feedback.
create function public.bm_reward_mark_done(claim_id uuid, note text default '') returns public.bm_reward_claims
language plpgsql security definer set search_path = '' as $$
declare c public.bm_reward_claims; r public.bm_rewards; rid uuid; n text := left(btrim(coalesce(note, '')), 2000); who text;
begin
  select x.relationship_id into rid from public.bm_reward_claims x where x.id = bm_reward_mark_done.claim_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Only whoever claimed it can mark it done' using errcode = '42501'; end if;
  select * into c from public.bm_reward_claims x where x.id = bm_reward_mark_done.claim_id for update;
  if c.claimed_by is distinct from auth.uid() then raise exception 'Only whoever claimed it can mark it done' using errcode = '42501'; end if;
  if c.status in ('done', 'fulfilled') then return c; end if;
  if c.status = 'requested' then raise exception 'Not approved yet' using errcode = '22023'; end if;
  if c.status = 'declined' then raise exception 'That request was declined' using errcode = '22023'; end if;
  update public.bm_reward_claims x set status = 'done', done_at = now(), done_note = n where x.id = c.id returning * into c;
  select * into r from public.bm_rewards x where x.id = c.reward_id;
  perform bm_private.emit(rid, 'reward_done', 'reward', r.id, jsonb_build_object('title', r.title, 'claim_id', c.id, 'note', n));
  who := case bm_private.role_in(rid) when 'wife' then 'She' else 'He' end;
  perform bm_private.notify_upsert(rid, bm_private.reward_giver(r), 'reward_done', 'reward', r.id, 'Reward done: ' || r.title,
    who || ' marked it done' || case when n <> '' then ': “' || n || '”' else '' end || '. Your feedback?');
  return c;
end $$;

-- 6) The giver leaves feedback and completes it.
create function public.bm_reward_complete(claim_id uuid, feedback text) returns public.bm_reward_claims
language plpgsql security definer set search_path = '' as $$
declare c public.bm_reward_claims; r public.bm_rewards; rid uuid; fb text := btrim(coalesce(feedback, '')); who text;
begin
  select x.relationship_id into rid from public.bm_reward_claims x where x.id = bm_reward_complete.claim_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Only whoever gives this reward can complete it' using errcode = '42501'; end if;
  select * into c from public.bm_reward_claims x where x.id = bm_reward_complete.claim_id for update;
  select * into r from public.bm_rewards x where x.id = c.reward_id;
  if bm_private.reward_giver(r) is distinct from auth.uid() then
    raise exception 'Only whoever gives this reward can complete it' using errcode = '42501';
  end if;
  if c.status = 'fulfilled' then return c; end if;
  if c.status <> 'done' then raise exception 'Not marked done yet' using errcode = '22023'; end if;
  if length(fb) not between 1 and 2000 then raise exception 'Feedback is required' using errcode = '22023'; end if;
  update public.bm_reward_claims x set status = 'fulfilled', fulfilled_at = now(), feedback = fb where x.id = c.id returning * into c;
  perform bm_private.emit(rid, 'reward_completed', 'reward', r.id, jsonb_build_object('title', r.title, 'claim_id', c.id, 'feedback', fb));
  who := case bm_private.role_in(rid) when 'wife' then 'She' else 'He' end;
  perform bm_private.notify_upsert(rid, c.claimed_by, 'reward_completed', 'reward', r.id, 'Reward complete: ' || r.title,
    who || ': “' || fb || '”');
  update public.bm_notifications x set read_at = coalesce(x.read_at, now())
  where x.user_id = auth.uid() and x.kind in ('reward_claimed', 'reward_done') and x.item_type = 'reward' and x.item_id = r.id;
  return c;
end $$;

-- 7) Deliver (older builds): claimed or done → fulfilled, no feedback. A request must be approved first.
create or replace function public.bm_reward_deliver(claim_id uuid) returns public.bm_reward_claims
language plpgsql security definer set search_path='' as $$
declare c public.bm_reward_claims; rid uuid; was text; r public.bm_rewards;
begin
  select relationship_id into rid from public.bm_reward_claims where id=claim_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  select * into r from public.bm_rewards where id=(select reward_id from public.bm_reward_claims where id=claim_id);
  if bm_private.reward_giver(r) is distinct from auth.uid() then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  select status into was from public.bm_reward_claims where id=claim_id for update;
  if was = 'requested' then raise exception 'Approve the request first' using errcode='22023'; end if;
  if was = 'declined' then raise exception 'That request was declined' using errcode='22023'; end if;
  update public.bm_reward_claims set status='fulfilled',fulfilled_at=coalesce(fulfilled_at,now()) where id=claim_id returning * into c;
  -- Retries of an already fulfilled claim change nothing and alert nobody. Delivery never moves points.
  if was in ('claimed','done') then
    perform bm_private.emit(rid,'reward_fulfilled','reward',c.reward_id,jsonb_build_object('title',r.title,'claim_id',c.id));
    perform bm_private.notify_upsert(rid,c.claimed_by,'reward_fulfilled','reward',c.reward_id,
      'Reward delivered: '||coalesce(r.title,'your reward'),case when bm_private.role_in(rid)='wife' then 'She' else 'He' end||' marked it as given. Enjoy it.');
    if not exists(select 1 from public.bm_reward_claims x where x.reward_id=c.reward_id and x.status in ('requested','claimed','done')) then
      update public.bm_notifications set read_at=coalesce(read_at,now())
      where user_id=auth.uid() and kind in ('reward_claimed','reward_done') and item_type='reward' and item_id=c.reward_id;
    end if;
  end if;
  return c;
end $$;

-- 8) Needs approval: the giver sees requests to decide and done rewards to complete (claimed ones wait on the claimer).
create or replace function public.bm_needs_approval() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; role text; out jsonb := '[]'::jsonb;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  role := bm_private.role_in(rid);
  if role is null then raise exception 'Please set up a relationship' using errcode = '42501'; end if;
  out := out || coalesce((select jsonb_agg(jsonb_build_object('type','task_submission','id',o.id,'title',h.title,'points',o.points,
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
end $$;

-- 9) Rewards page: the open claim and its stage; declined claims don't count toward the limit.
create or replace function public.bm_rewards_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rid uuid; me uuid := auth.uid();
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x->>'title') from (
    select jsonb_build_object('reward_id', r.id, 'title', r.title, 'cost', r.cost, 'currency', r.currency, 'stream', r.stream,
      'active', r.active, 'locked', r.locked, 'assigned_to', r.assigned_to, 'giver', bm_private.reward_giver(r),
      'claims', cn.n, 'limit', r.availability_limit,
      'limit_left', case when r.availability_limit is null then null else greatest(0, r.availability_limit - cn.n) end,
      'pending_claim_id', cl.pending,
      'pending_stage', cl.stage,
      'balance', bal.v,
      'claimable', r.active and not r.locked and cl.pending is null and r.assigned_to = me
        and (r.availability_limit is null or cn.n < r.availability_limit) and bal.v >= r.cost,
      'state', case when not r.active then 'archived'
        when cl.stage = 'requested' then 'pending_approval' when cl.stage = 'claimed' then 'pending_done'
        when cl.stage = 'done' then 'pending_feedback' when r.locked then 'locked'
        when r.availability_limit is not null and cn.n >= r.availability_limit then 'limit_reached'
        when bal.v < r.cost then 'saving_up' else 'available' end,
      'button', case when r.availability_limit is not null and cn.n < r.availability_limit and bal.v >= r.cost and cl.pending is null and not r.locked
          then 'Limit ' || (r.availability_limit - cn.n)
        else 'Claim - ' || r.cost || case r.currency when 'tokens' then ' Pet Tokens' else ' points' end end) x
    from public.bm_rewards r
    cross join lateral (select count(*)::int n from public.bm_reward_claims c where c.reward_id = r.id and c.status <> 'declined') cn
    left join lateral (select y.id pending, y.status stage from public.bm_reward_claims y
      where y.reward_id = r.id and y.status in ('requested','claimed','done') order by y.claimed_at limit 1) cl on true
    cross join lateral (select case r.currency when 'tokens' then bm_private.token_balance(rid, r.assigned_to)
      else (select coalesce(sum(l.amount), 0) from public.bm_points_ledger l where l.relationship_id = rid and l.user_id = r.assigned_to) end v) bal
    where r.relationship_id = rid) s), '[]'::jsonb);
end $$;

-- 10) Pet: a request or a decline never feeds the pet; a treat counts from the approval (or the direct claim).
create or replace function public.bm_pet_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rid uuid; wife uuid; s public.bm_pet_settings; tz text; food numeric := 0; before numeric; last timestamptz; ev record; xp bigint;
  lvl integer := 1; fullness integer; state text; fed boolean := false; zero_since timestamptz; dead boolean := false; nowts timestamptz := now();
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  wife := bm_private.member_with_role(rid, 'wife');
  select * into s from public.bm_pet_settings x where x.relationship_id = rid;
  if not found then s := row(rid, 96, 25, 30, 100, 0, 'starving', 72, 'any_meal', null, now())::public.bm_pet_settings; end if;
  tz := bm_private.member_tz(rid, wife);
  -- XP: points of her approved tasks plus the cost of her pet-care claims (as the app counts it).
  select coalesce(sum(o.points), 0) into xp from public.bm_habit_occurrences o where o.relationship_id = rid and o.assigned_to = wife and o.review_status = 'approved';
  xp := xp + coalesce((select sum(c.cost) from public.bm_reward_claims c join public.bm_rewards r on r.id = c.reward_id
    where c.relationship_id = rid and r.stream = 'pet' and (c.claimed_by = wife or c.claimed_by is null)
      and c.status in ('claimed','done','fulfilled')), 0);
  while xp >= s.xp_curve * (lvl + 1) * lvl loop lvl := lvl + 1; end loop;
  -- Replay in time order: a submitted task fills it to 100, a pet-care treat adds food_value, it drains linearly over
  -- full_hours, and (pet logic) each day with a missed locked reminder drains missed_reminder_drain at her midnight.
  for ev in
    select x.at, x.kind from (
      select o.completed_at as at, 'meal' as kind from public.bm_habit_occurrences o
        where o.relationship_id = rid and o.assigned_to = wife and o.completed_at is not null
      union all select coalesce(c.decided_at, c.claimed_at), 'treat' from public.bm_reward_claims c join public.bm_rewards r on r.id = c.reward_id
        where c.relationship_id = rid and r.stream = 'pet' and (c.claimed_by = wife or c.claimed_by is null)
          and c.status in ('claimed','done','fulfilled')
      union all select ((d.day + 1)::timestamp at time zone tz), 'missed' from (
        select g::date as day from generate_series((now() at time zone tz)::date - 60, (now() at time zone tz)::date - 1, interval '1 day') g) d
        where s.missed_reminder_drain > 0 and bm_private.engine_of(rid) = 2
          and exists(select 1 from public.bm_reminders y where y.relationship_id = rid and y.author_id = wife
            and bm_private.reminder_on(bm_private.rem_json(to_jsonb(y)), d.day) and bm_private.reminder_locked_v2(y)
            and not exists(select 1 from public.bm_reminder_completions k where k.reminder_id = y.id and k.day = d.day))
    ) x where x.at <= nowts order by x.at
  loop
    if fed then
      before := food;
      food := greatest(0, food - (extract(epoch from ev.at - last) / 3600) / s.full_hours * 100);
      if food = 0 and before > 0 then zero_since := last + (before / 100 * s.full_hours) * interval '1 hour'; end if;
      if s.zero_state = 'dead' and zero_since is not null and ev.at - zero_since >= s.dies_after_hours * interval '1 hour' then dead := true; end if;
    end if;
    if ev.kind = 'missed' then
      if fed then
        before := food; food := greatest(0, food - s.missed_reminder_drain);
        if food = 0 and before > 0 then zero_since := ev.at; end if;
        last := ev.at;
      end if;
    elsif not dead or s.rescue_rule = 'any_meal' or ev.kind = 'meal' then
      food := case ev.kind when 'meal' then 100 else least(100, food + s.food_value) end;
      dead := false; zero_since := null; fed := true; last := ev.at;
    else
      last := ev.at;
    end if;
  end loop;
  if fed then
    before := food;
    food := greatest(0, food - (extract(epoch from nowts - last) / 3600) / s.full_hours * 100);
    if food = 0 and before > 0 then zero_since := last + (before / 100 * s.full_hours) * interval '1 hour'; end if;
    if s.zero_state = 'dead' and zero_since is not null and nowts - zero_since >= s.dies_after_hours * interval '1 hour' then dead := true; end if;
  end if;
  fullness := case when fed then round(food)::integer else 0 end;
  state := case when dead then 'dead'
    when fed and fullness >= 90 then 'full' when fed and fullness >= 70 then 'content' when fed and fullness >= 50 then 'peckish'
    when fed and fullness >= 1 then 'hungry' when s.zero_state = 'sulking' then 'sulking' else 'starving' end;
  return jsonb_build_object('xp', xp, 'level', lvl, 'level_start', s.xp_curve * lvl * (lvl - 1), 'level_end', s.xp_curve * (lvl + 1) * lvl,
    'fullness', fullness, 'state', state, 'hungry', fullness < s.hunger_alert, 'last_fed', last,
    'pending_xp', (select coalesce(sum(o.points), 0) from public.bm_habit_occurrences o where o.relationship_id = rid and o.assigned_to = wife and o.review_status = 'pending'),
    'pet_tokens', bm_private.token_balance(rid, wife),
    'pet', (select to_jsonb(p) from public.bm_pets p where p.relationship_id = rid),
    'settings', to_jsonb(s));
end $$;

-- 11) Grants: the four new RPCs are for signed-in members only (each checks the caller's role itself).
revoke all on function public.bm_reward_request(uuid, uuid, text), public.bm_reward_decide(uuid, boolean, text),
  public.bm_reward_mark_done(uuid, text), public.bm_reward_complete(uuid, text) from public, anon;

grant execute on function public.bm_reward_request(uuid, uuid, text), public.bm_reward_decide(uuid, boolean, text),
  public.bm_reward_mark_done(uuid, text), public.bm_reward_complete(uuid, text) to authenticated;

notify pgrst, 'reload schema';
