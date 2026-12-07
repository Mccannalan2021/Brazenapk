-- A reward with a claim still waiting to be delivered (status 'claimed') can't be claimed again
-- until he marks it delivered. Retries with the same request_id still return the original claim.
create or replace function public.bm_claim_reward(reward_id uuid, request_id uuid)
 returns public.bm_reward_claims
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare r public.bm_rewards; c public.bm_reward_claims; rid uuid; balance bigint;
begin
  if request_id is null then raise exception 'A stable request_id is required' using errcode='22023'; end if;
  select relationship_id into rid from public.bm_rewards where id=reward_id;
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid,'wife');
  select * into c from public.bm_reward_claims where relationship_id=rid and bm_reward_claims.request_id=bm_claim_reward.request_id;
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
  select coalesce(sum(amount),0) into balance from public.bm_points_ledger where relationship_id=rid and user_id=auth.uid();
  if balance<r.cost then raise exception 'Not enough points' using errcode='22023'; end if;
  insert into public.bm_reward_claims(relationship_id,reward_id,claimed_by,request_id,cost) values(rid,r.id,auth.uid(),request_id,r.cost) returning * into c;
  insert into public.bm_points_ledger(relationship_id,user_id,amount,reason,claim_id) values(rid,auth.uid(),-r.cost,'reward_claimed',c.id);
  perform bm_private.emit(rid,'reward_claimed','reward',r.id,jsonb_build_object('title',r.title,'claim_id',c.id,'cost',r.cost));
  perform bm_private.emit(rid,'points_spent','points',c.id,jsonb_build_object('amount',-r.cost,'reward_id',r.id));
  -- One item per reward for Him, raised again by every new claim until all of them are delivered.
  perform bm_private.notify_upsert(rid,bm_private.member_with_role(rid,'husband'),'reward_claimed','reward',r.id,
    'Reward claimed: '||r.title,'She spent '||r.cost||' points on it. Time to deliver.');
  return c;
end $function$;
