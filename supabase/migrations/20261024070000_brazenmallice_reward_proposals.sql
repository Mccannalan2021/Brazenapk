-- Ask for a NEW reward (owner's request, 2026-10-24). The one who wants it fills out a form (name, description, price,
-- note); their partner (the giver) approves it, declines it, or changes it. Approving creates the reward and claims it at
-- once (points or Pet Tokens move then), so it continues through the existing steps: the requester marks it done, then
-- the giver's feedback completes it. A change is a counter-offer: it goes back to the requester to accept (then it is
-- created and paid at the changed terms) or turn down, so nobody pays a price they didn't agree to. Declined or turned
-- down: nothing is created and nothing moves.
-- The app replaces the per-reward "ask" button with "Request a new reward"; bm_reward_request (asking for an existing
-- reward) stays for older builds.
--
-- Additive: one new table (members read it; every write goes through the RPCs below), three RPCs, and bm_needs_approval
-- re-created from 20261024060000 with one extra block. A created reward is a one-off: created_by = giver,
-- assigned_to = requester, availability_limit 1. The insert runs with bm.syncing so the requester's acceptance of a
-- counter-offer can create the giver's reward; the same rules the guards enforce are checked here first.
-- Rollback (new migration): drop the three functions and the table (take it out of supabase_realtime first);
-- re-create bm_needs_approval from 20261024060000. Rewards and claims created from proposals stay as normal rows.

create table public.bm_reward_proposals (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  requested_by uuid references auth.users(id) on delete set null,
  giver uuid references auth.users(id) on delete set null,
  request_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 160),
  description text not null default '' check (length(description) <= 2000),
  cost integer not null check (cost between 1 and 1000000),
  currency text not null default 'points' check (currency in ('points', 'tokens')),
  note text not null default '' check (length(note) <= 2000),
  status text not null default 'pending' check (status in ('pending', 'countered', 'approved', 'declined', 'withdrawn')),
  original jsonb,
  decision_note text not null default '' check (length(decision_note) <= 2000),
  decided_at timestamptz,
  reward_id uuid references public.bm_rewards(id),
  claim_id uuid references public.bm_reward_claims(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (relationship_id, request_id)
);

create index bm_reward_proposals_relationship_idx on public.bm_reward_proposals(relationship_id, status);

alter table public.bm_reward_proposals enable row level security;

revoke all on public.bm_reward_proposals from public, anon, authenticated;

grant select on public.bm_reward_proposals to authenticated;

create policy members_read on public.bm_reward_proposals for select to authenticated
  using (bm_private.role_in(relationship_id) is not null);

alter publication supabase_realtime add table public.bm_reward_proposals;

-- Turns an agreed proposal into a one-off reward that is claimed and paid now. Caller holds the relationship lock.
create function bm_private.proposal_fulfil(p public.bm_reward_proposals) returns public.bm_reward_proposals
language plpgsql security definer set search_path = '' as $$
declare r public.bm_rewards; c public.bm_reward_claims; out public.bm_reward_proposals;
begin
  if p.requested_by is null or p.giver is null
     or not exists(select 1 from public.bm_members m where m.relationship_id = p.relationship_id and m.user_id = p.requested_by)
     or not exists(select 1 from public.bm_members m where m.relationship_id = p.relationship_id and m.user_id = p.giver) then
    raise exception 'Your partner has left' using errcode = '22023';
  end if;
  if p.currency = 'tokens' and p.requested_by is distinct from bm_private.member_with_role(p.relationship_id, 'wife') then
    raise exception 'Pet Tokens are hers.' using errcode = '22023';
  end if;
  if p.currency = 'tokens' then
    if bm_private.token_balance(p.relationship_id, p.requested_by) < p.cost then raise exception 'Not enough Pet Tokens' using errcode = '22023'; end if;
  elsif (select coalesce(sum(l.amount), 0) from public.bm_points_ledger l where l.relationship_id = p.relationship_id and l.user_id = p.requested_by) < p.cost then
    raise exception 'Not enough points' using errcode = '22023';
  end if;
  perform set_config('bm.syncing', 'on', true);
  insert into public.bm_rewards(relationship_id, title, description, assigned_to, created_by, cost, currency, stream, availability_limit)
  values (p.relationship_id, btrim(p.title), p.description, p.requested_by, p.giver, p.cost, p.currency,
          case p.currency when 'tokens' then 'pet' else 'life' end, 1)
  returning * into r;
  perform set_config('bm.syncing', 'off', true);
  insert into public.bm_reward_claims(relationship_id, reward_id, claimed_by, request_id, cost, currency, status, request_note, decided_at, decision_note)
  values (p.relationship_id, r.id, p.requested_by, gen_random_uuid(), p.cost, p.currency, 'claimed', p.note, now(), p.decision_note)
  returning * into c;
  if c.currency = 'tokens' then
    perform bm_private.token_post(p.relationship_id, p.requested_by, -c.cost, 'pet_reward', 'redeem:' || c.id, auth.uid(), left(r.title, 300), c.id);
  else
    perform bm_private.ledger_post(p.relationship_id, p.requested_by, -c.cost, 'reward_claimed', 'redeem:' || c.id, auth.uid(), null, c.id);
    perform bm_private.emit(p.relationship_id, 'points_spent', 'points', c.id, jsonb_build_object('amount', -c.cost, 'reward_id', r.id));
  end if;
  update public.bm_reward_proposals x set status = 'approved', decided_at = now(), updated_at = now(), reward_id = r.id, claim_id = c.id
  where x.id = p.id returning * into out;
  perform bm_private.emit(p.relationship_id, 'reward_approved', 'reward', r.id,
    jsonb_build_object('title', r.title, 'claim_id', c.id, 'cost', c.cost, 'currency', c.currency, 'proposal_id', p.id));
  if auth.uid() = p.requested_by then
    -- The requester accepted the giver's changed terms: tell the giver.
    perform bm_private.notify_upsert(p.relationship_id, p.giver, 'reward_proposal_accepted', 'reward', r.id, 'Accepted: ' || r.title,
      'Your changes were accepted and it’s paid. It comes back to you for feedback once it’s marked done.');
  else
    perform bm_private.notify_upsert(p.relationship_id, p.requested_by, 'reward_approved', 'reward', r.id, 'Reward approved: ' || r.title,
      'It’s yours. Mark it done once you’ve had it.');
  end if;
  return out;
end $$;

-- 1) The one who wants it fills out the form. Nothing is paid yet; the balance is checked when it's agreed.
create function public.bm_reward_propose(request_id uuid, title text, cost integer, description text default '',
  note text default '', currency text default 'points') returns public.bm_reward_proposals
language plpgsql security definer set search_path = '' as $$
declare rid uuid; me uuid := auth.uid(); giver uuid; p public.bm_reward_proposals; who text; unit text;
begin
  if bm_reward_propose.request_id is null then raise exception 'A stable request_id is required' using errcode = '22023'; end if;
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  perform bm_private.lock_relationship(rid);
  if me is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode = '42501'; end if;
  if bm_private.engine_of(rid) <> 2 then raise exception 'Your couple is still on the current Scott.AI.' using errcode = '22023'; end if;
  select * into p from public.bm_reward_proposals x where x.relationship_id = rid and x.request_id = bm_reward_propose.request_id;
  if found then
    if p.requested_by is distinct from me then raise exception 'Request ID already used' using errcode = '22023'; end if;
    return p;
  end if;
  giver := bm_private.partner_of(rid, me);
  if giver is null then raise exception 'Your partner has not joined yet' using errcode = '22023'; end if;
  if length(btrim(coalesce(bm_reward_propose.title, ''))) not between 1 and 160 then raise exception 'Name the reward (up to 160 characters).' using errcode = '22023'; end if;
  if bm_reward_propose.cost is null or bm_reward_propose.cost not between 1 and 1000000 then raise exception 'Set a price of at least 1.' using errcode = '22023'; end if;
  if length(coalesce(bm_reward_propose.description, '')) > 2000 or length(coalesce(bm_reward_propose.note, '')) > 2000 then
    raise exception 'Keep the description and note under 2000 characters.' using errcode = '22023';
  end if;
  if coalesce(bm_reward_propose.currency, 'points') not in ('points', 'tokens') then raise exception 'Choose points or Pet Tokens.' using errcode = '22023'; end if;
  if bm_reward_propose.currency = 'tokens' and bm_private.role_in(rid) <> 'wife' then raise exception 'Pet Tokens are hers.' using errcode = '22023'; end if;
  insert into public.bm_reward_proposals(relationship_id, requested_by, giver, request_id, title, description, cost, currency, note)
  values (rid, me, giver, bm_reward_propose.request_id, btrim(bm_reward_propose.title), coalesce(bm_reward_propose.description, ''),
          bm_reward_propose.cost, coalesce(bm_reward_propose.currency, 'points'), btrim(coalesce(bm_reward_propose.note, '')))
  returning * into p;
  who := case bm_private.role_in(rid) when 'wife' then 'She' else 'He' end;
  unit := case p.currency when 'tokens' then ' Pet Tokens' else ' points' end;
  perform bm_private.emit(rid, 'reward_proposed', 'reward_proposal', p.id, jsonb_build_object('title', p.title, 'cost', p.cost, 'currency', p.currency));
  perform bm_private.notify_upsert(rid, giver, 'reward_proposed', 'reward_proposal', p.id, 'New reward request: ' || p.title,
    who || ' asks for it (' || p.cost || unit || ')' || case when p.note <> '' then ': “' || p.note || '”' else '' end || '. Approve, change or decline?');
  return p;
end $$;

-- 2) The giver approves (created and paid now), declines, or changes it (a counter-offer back to the requester).
create function public.bm_reward_proposal_decide(proposal_id uuid, action text, note text default '', title text default null,
  cost integer default null, description text default null) returns public.bm_reward_proposals
language plpgsql security definer set search_path = '' as $$
declare p public.bm_reward_proposals; rid uuid; n text := left(btrim(coalesce(note, '')), 2000); who text; unit text;
begin
  select x.relationship_id into rid from public.bm_reward_proposals x where x.id = bm_reward_proposal_decide.proposal_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Only your partner can decide this' using errcode = '42501'; end if;
  select * into p from public.bm_reward_proposals x where x.id = bm_reward_proposal_decide.proposal_id for update;
  if p.giver is distinct from auth.uid() then raise exception 'Only your partner can decide this' using errcode = '42501'; end if;
  if action is null or action not in ('approve', 'decline', 'modify') then raise exception 'Choose approve, decline or change' using errcode = '22023'; end if;
  -- Retries, and decisions on anything no longer waiting on the giver, change nothing and alert nobody.
  if p.status <> 'pending' then return p; end if;
  who := case bm_private.role_in(rid) when 'wife' then 'She' else 'He' end;
  if action = 'approve' then
    update public.bm_reward_proposals x set decision_note = n where x.id = p.id returning * into p;
    p := bm_private.proposal_fulfil(p);
  elsif action = 'decline' then
    update public.bm_reward_proposals x set status = 'declined', decision_note = n, decided_at = now(), updated_at = now()
    where x.id = p.id returning * into p;
    perform bm_private.emit(rid, 'reward_proposal_declined', 'reward_proposal', p.id, jsonb_build_object('title', p.title, 'note', n));
    perform bm_private.notify_upsert(rid, p.requested_by, 'reward_proposal_declined', 'reward_proposal', p.id, 'Not this time: ' || p.title,
      case when n <> '' then '“' || n || '”' else 'Your request was declined. Nothing was spent.' end);
  else
    if title is not null and length(btrim(title)) not between 1 and 160 then raise exception 'Name the reward (up to 160 characters).' using errcode = '22023'; end if;
    if cost is not null and cost not between 1 and 1000000 then raise exception 'Set a price of at least 1.' using errcode = '22023'; end if;
    if description is not null and length(description) > 2000 then raise exception 'Keep the description under 2000 characters.' using errcode = '22023'; end if;
    if coalesce(btrim(title), p.title) = p.title and coalesce(cost, p.cost) = p.cost and coalesce(description, p.description) = p.description then
      raise exception 'Change the name, description or price, or approve it as it is.' using errcode = '22023';
    end if;
    update public.bm_reward_proposals x set status = 'countered', decision_note = n, decided_at = now(), updated_at = now(),
      original = coalesce(x.original, jsonb_build_object('title', x.title, 'description', x.description, 'cost', x.cost)),
      title = coalesce(btrim(bm_reward_proposal_decide.title), x.title), cost = coalesce(bm_reward_proposal_decide.cost, x.cost),
      description = coalesce(bm_reward_proposal_decide.description, x.description)
    where x.id = p.id returning * into p;
    unit := case p.currency when 'tokens' then ' Pet Tokens' else ' points' end;
    perform bm_private.emit(rid, 'reward_proposal_countered', 'reward_proposal', p.id, jsonb_build_object('title', p.title, 'cost', p.cost, 'note', n));
    perform bm_private.notify_upsert(rid, p.requested_by, 'reward_proposal_countered', 'reward_proposal', p.id, 'Changed: ' || p.title,
      who || ' changed it (' || p.cost || unit || ')' || case when n <> '' then ': “' || n || '”' else '' end || '. Accept?');
  end if;
  update public.bm_notifications x set read_at = coalesce(x.read_at, now())
  where x.user_id = auth.uid() and x.kind = 'reward_proposed' and x.item_type = 'reward_proposal' and x.item_id = p.id;
  return p;
end $$;

-- 3) The requester accepts a counter-offer (created and paid at the changed terms) or withdraws (pending or countered).
create function public.bm_reward_proposal_respond(proposal_id uuid, accept boolean) returns public.bm_reward_proposals
language plpgsql security definer set search_path = '' as $$
declare p public.bm_reward_proposals; rid uuid; who text;
begin
  if accept is null then raise exception 'Choose accept or turn it down' using errcode = '22023'; end if;
  select x.relationship_id into rid from public.bm_reward_proposals x where x.id = bm_reward_proposal_respond.proposal_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Only whoever asked can answer' using errcode = '42501'; end if;
  select * into p from public.bm_reward_proposals x where x.id = bm_reward_proposal_respond.proposal_id for update;
  if p.requested_by is distinct from auth.uid() then raise exception 'Only whoever asked can answer' using errcode = '42501'; end if;
  if accept then
    if p.status <> 'countered' then return p; end if;
    p := bm_private.proposal_fulfil(p);
  else
    if p.status not in ('pending', 'countered') then return p; end if;
    update public.bm_reward_proposals x set status = 'withdrawn', updated_at = now() where x.id = p.id returning * into p;
    who := case bm_private.role_in(rid) when 'wife' then 'She' else 'He' end;
    perform bm_private.emit(rid, 'reward_proposal_withdrawn', 'reward_proposal', p.id, jsonb_build_object('title', p.title));
    perform bm_private.notify_upsert(rid, p.giver, 'reward_proposal_withdrawn', 'reward_proposal', p.id, 'Withdrawn: ' || p.title,
      who || ' withdrew the request.');
    update public.bm_notifications x set read_at = coalesce(x.read_at, now())
    where x.user_id = p.giver and x.kind = 'reward_proposed' and x.item_type = 'reward_proposal' and x.item_id = p.id;
  end if;
  update public.bm_notifications x set read_at = coalesce(x.read_at, now())
  where x.user_id = auth.uid() and x.kind = 'reward_proposal_countered' and x.item_type = 'reward_proposal' and x.item_id = p.id;
  return p;
end $$;

-- 4) Needs approval: the same as 20261024060000, plus reward proposals (pending → the giver; countered → the requester).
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
end $$;

revoke all on function bm_private.proposal_fulfil(public.bm_reward_proposals) from public, anon, authenticated;

revoke all on function public.bm_reward_propose(uuid, text, integer, text, text, text),
  public.bm_reward_proposal_decide(uuid, text, text, text, integer, text), public.bm_reward_proposal_respond(uuid, boolean) from public, anon;

grant execute on function public.bm_reward_propose(uuid, text, integer, text, text, text),
  public.bm_reward_proposal_decide(uuid, text, text, text, integer, text), public.bm_reward_proposal_respond(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
