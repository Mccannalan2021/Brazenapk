-- Reward requests: approval creates a NORMAL reward to claim later (Backend task c8b2ca273c, owner's clarification
-- 2026-10-24: "her request, after it's approved by the husband, turns into a normal reward she can claim").
-- 20261024070000 made an approved request a one-off that was claimed and paid at once. Now approval (or the requester
-- accepting a changed request) only creates the reward: created_by = giver, assigned_to = requester, availability_limit
-- null (repeatable), active, not locked. No claim, no ledger or token line, no balance check. The requester claims it
-- later with bm_reward_claim like any other reward (claimed → mark done → feedback). Membership checks and the
-- "Pet Tokens are hers." rule stay. Propose, change, decline, withdraw, needs rows and realtime are unchanged.
-- Body only (create or replace keeps the signature, owner and the revokes from 20261024070000).
-- Rollback (new migration): re-create bm_private.proposal_fulfil from 20261024070000.

create or replace function bm_private.proposal_fulfil(p public.bm_reward_proposals) returns public.bm_reward_proposals
language plpgsql security definer set search_path = '' as $$
declare r public.bm_rewards; out public.bm_reward_proposals;
begin
  if p.requested_by is null or p.giver is null
     or not exists(select 1 from public.bm_members m where m.relationship_id = p.relationship_id and m.user_id = p.requested_by)
     or not exists(select 1 from public.bm_members m where m.relationship_id = p.relationship_id and m.user_id = p.giver) then
    raise exception 'Your partner has left' using errcode = '22023';
  end if;
  if p.currency = 'tokens' and p.requested_by is distinct from bm_private.member_with_role(p.relationship_id, 'wife') then
    raise exception 'Pet Tokens are hers.' using errcode = '22023';
  end if;
  -- The giver's reward, created on the requester's acceptance too, so the assignment guard is bypassed for this insert
  -- only; the rules it enforces (giver sets it for the partner, Pet Tokens are hers) are checked above.
  perform set_config('bm.syncing', 'on', true);
  insert into public.bm_rewards(relationship_id, title, description, assigned_to, created_by, cost, currency, stream, availability_limit, active, locked)
  values (p.relationship_id, btrim(p.title), p.description, p.requested_by, p.giver, p.cost, p.currency,
          case p.currency when 'tokens' then 'pet' else 'life' end, null, true, false)
  returning * into r;
  perform set_config('bm.syncing', 'off', true);
  update public.bm_reward_proposals x set status = 'approved', decided_at = now(), updated_at = now(), reward_id = r.id
  where x.id = p.id returning * into out;
  perform bm_private.emit(p.relationship_id, 'reward_approved', 'reward', r.id,
    jsonb_build_object('title', r.title, 'cost', r.cost, 'currency', r.currency, 'proposal_id', p.id));
  if auth.uid() = p.requested_by then
    -- The requester accepted the giver's changed terms: tell the giver.
    perform bm_private.notify_upsert(p.relationship_id, p.giver, 'reward_proposal_accepted', 'reward', r.id, 'Accepted: ' || r.title,
      'Your changes were accepted. It’s on their rewards now.');
  else
    perform bm_private.notify_upsert(p.relationship_id, p.requested_by, 'reward_approved', 'reward', r.id, 'Reward approved: ' || r.title,
      'It’s on your rewards now — claim it whenever you’re ready.');
  end if;
  return out;
end $$;
