-- Rewards: the claimer redeems a claimed reward with instructions for the giver (backend task 6a8162ae0c, owner's
-- request 2026-10-24: "After you claim a reward put it in pending completion and the person who chooses that reward can
-- hit a button that prompts the other one her redemption instructions"; mobile contract docs/backend/contract-reward-done.md
-- → "Redeem"). Both directions: her rewards from him and his rewards from her.
--
-- The step sits inside 'claimed', which the app shows as "Pending completion" (lifecycle from 20261024060000):
--   claimed --(claimer redeems: how, when, where; again = new instructions)--> claimed, redeemed --(claimer marks done)--> done --> fulfilled
-- Redeeming moves no points and changes no status. bm_reward_mark_done doesn't require it, so older builds keep working.
--
-- Additive: two new columns with defaults, one new RPC, and two functions re-created from their 20261024060000 bodies
-- (live bodies checked identical to the repository first) with one change each: finishing a reward (complete, or deliver
-- from older builds) also marks the giver's 'reward_redeemed' inbox item read, like 'reward_claimed' and 'reward_done'.
-- No data change: existing claims start unredeemed.
-- Rollback (new migration): drop bm_reward_redeem(uuid, text); re-create bm_reward_complete and bm_reward_deliver from
-- 20261024060000; the two columns can stay.

-- 1) Schema -----------------------------------------------------------------------------------------------------------
alter table public.bm_reward_claims
  add column redeemed_at timestamptz,
  add column redeem_note text not null default '' check (length(redeem_note) <= 2000);

-- 2) The claimer redeems; the giver gets the instructions (inbox item and push, like the other reward items).
create function public.bm_reward_redeem(claim_id uuid, instructions text) returns public.bm_reward_claims
language plpgsql security definer set search_path = '' as $$
declare c public.bm_reward_claims; r public.bm_rewards; rid uuid; ins text := btrim(coalesce(instructions, ''), E' \t\r\n');
begin
  select x.relationship_id into rid from public.bm_reward_claims x where x.id = bm_reward_redeem.claim_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Only whoever claimed it can redeem it' using errcode = '42501'; end if;
  select * into c from public.bm_reward_claims x where x.id = bm_reward_redeem.claim_id for update;
  if c.claimed_by is distinct from auth.uid() then raise exception 'Only whoever claimed it can redeem it' using errcode = '42501'; end if;
  -- Only a claim pending completion can be redeemed. The app words its alert from each message.
  if c.status = 'requested' then raise exception 'Not approved yet' using errcode = '22023'; end if;
  if c.status = 'declined' then raise exception 'That request was declined' using errcode = '22023'; end if;
  if c.status <> 'claimed' then raise exception 'Not redeemable' using errcode = '22023'; end if;
  if ins = '' then raise exception 'Instructions are required' using errcode = '22023'; end if;
  if length(ins) > 2000 then raise exception 'Instructions must be 2000 characters or fewer' using errcode = '22023'; end if;
  -- Sending again replaces the instructions and tells the giver again (their one inbox item is re-raised).
  update public.bm_reward_claims x set redeem_note = ins, redeemed_at = now() where x.id = c.id returning * into c;
  select * into r from public.bm_rewards x where x.id = c.reward_id;
  perform bm_private.emit(rid, 'reward_redeemed', 'reward', r.id, jsonb_build_object('title', r.title, 'claim_id', c.id, 'instructions', ins));
  perform bm_private.notify_upsert(rid, bm_private.reward_giver(r), 'reward_redeemed', 'reward', r.id, 'Redeeming: ' || r.title, ins);
  return c;
end $$;

-- 3) The giver leaves feedback and completes it (from 20261024060000; also clears the giver's redeem item).
create or replace function public.bm_reward_complete(claim_id uuid, feedback text) returns public.bm_reward_claims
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
  where x.user_id = auth.uid() and x.kind in ('reward_claimed', 'reward_done', 'reward_redeemed') and x.item_type = 'reward' and x.item_id = r.id;
  return c;
end $$;

-- 4) Deliver (older builds; from 20261024060000): closing the last open claim also clears the giver's redeem item.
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
      where user_id=auth.uid() and kind in ('reward_claimed','reward_done','reward_redeemed') and item_type='reward' and item_id=c.reward_id;
    end if;
  end if;
  return c;
end $$;

-- 5) Grants: the new RPC is for signed-in members only (it checks the caller itself). Replaced functions keep theirs.
revoke all on function public.bm_reward_redeem(uuid, text) from public, anon;

grant execute on function public.bm_reward_redeem(uuid, text) to authenticated;

notify pgrst, 'reload schema';
