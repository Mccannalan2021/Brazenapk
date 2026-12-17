-- Backend deployment task. Apply once as a single migration with pg_cron enabled.
-- Existing requests, paid claims and completed rewards stay untimed until explicit opt-in.
set local lock_timeout = '5s';

-- Claim mutations are RPC-only, including on older clients.
revoke update on public.bm_reward_claims from public, anon, authenticated;

alter table public.bm_reward_claims
  drop constraint bm_reward_claims_status_check,
  add constraint bm_reward_claims_status_check
    check (status in ('requested','claimed','done','fulfilled','declined','expired')),
  add column timer_due_at timestamptz,
  add column timer_next_at timestamptz,
  add column timer_refunded_at timestamptz,
  add column timer_penance_id uuid;

create index bm_reward_timer_queue on public.bm_reward_claims(timer_next_at)
  where timer_next_at is not null;

-- The ordinary claim, done and completion RPCs already emit their own notifications.
create function bm_private.reward_timer_event(c public.bm_reward_claims, event text, headline text, body text)
returns void language plpgsql security definer set search_path = '' as $$
declare recipient uuid; label text;
begin
  select r.title into strict label from public.bm_rewards r where r.id = c.reward_id;
  perform bm_private.emit(c.relationship_id, event, 'reward', c.reward_id,
    jsonb_build_object('title', label, 'claim_id', c.id, 'cost', c.cost, 'currency', c.currency,
                       'deadline', c.timer_due_at, 'penance_id', c.timer_penance_id));
  for recipient in select m.user_id from public.bm_members m where m.relationship_id = c.relationship_id loop
    perform bm_private.notify_upsert(c.relationship_id, recipient, event, 'reward', c.reward_id,
                                    headline || ': ' || label, body);
  end loop;
end $$;

create function public.bm_reward_start_timer(claim_id uuid, duration_minutes integer)
returns public.bm_reward_claims language plpgsql security definer set search_path = '' as $$
declare c public.bm_reward_claims; rid uuid; deadline timestamptz;
begin
  if duration_minutes is null or duration_minutes not between 1 and 1439999 then
    raise exception 'Choose a duration from one minute to under 1000 days.';
  end if;
  select x.relationship_id into rid from public.bm_reward_claims x
    where x.id = claim_id and x.claimed_by = auth.uid();
  if rid is null or bm_private.role_in(rid) is null then
    raise exception 'Only the claimant can start the timer.' using errcode = '42501';
  end if;
  perform bm_private.lock_relationship(rid);
  select * into strict c from public.bm_reward_claims x where x.id = claim_id for update;
  if c.claimed_by is distinct from auth.uid() or bm_private.role_in(rid) is null or c.status <> 'claimed'
     or bm_private.partner_of(rid, c.claimed_by) is null then
    raise exception 'This reward is no longer available to initiate.';
  end if;
  if c.timer_due_at is not null then return c; end if;
  deadline := clock_timestamp() + make_interval(mins => duration_minutes);
  update public.bm_reward_claims x
    set timer_due_at = deadline,
        timer_next_at = deadline - least(interval '10 minutes', duration_minutes * interval '30 seconds')
    where x.id = c.id returning * into c;
  perform bm_private.reward_timer_event(c, 'reward_timer_started', 'Reward timer started',
    'The claimant has ' || duration_minutes || ' minutes to mark it done before a refund.');
  return c;
end $$;

-- Fired under the same relationship and claim locks as mark_done, or by the worker.
-- An on-time completion cancels work, a grace completion refunds even between worker ticks.
create function bm_private.reward_timer_transition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  t timestamptz := clock_timestamp();
  grace_end timestamptz := old.timer_due_at + interval '24 hours';
  giver uuid; giver_role text; label text; refund_key text := 'reward-refund:' || old.id;
  prior_sync text; duty text := 'The 24-hour grace period ended. Agree together on a safe, voluntary duty within your limits.';
begin
  if old.status = 'expired' and new.status <> old.status then
    raise exception 'This reward has expired.';
  end if;
  if old.status <> 'claimed' then return new; end if;
  if new.status <> 'claimed' then
    if new.status <> 'done' or auth.uid() is distinct from old.claimed_by then
      raise exception 'Only the claimant can mark a timed reward done.' using errcode = '42501';
    end if;
    if t >= grace_end then raise exception 'The 24-hour grace period has ended.'; end if;
    new.timer_next_at := null;
    if t < old.timer_due_at then return new; end if;
  end if;

  select r.title, m.user_id, m.role into strict label, giver, giver_role
    from public.bm_rewards r join public.bm_members m on m.relationship_id = r.relationship_id
    and m.user_id = bm_private.reward_giver(r)
    where r.id = old.reward_id and r.relationship_id = old.relationship_id and m.user_id <> old.claimed_by;

  if t < old.timer_due_at then
    new.timer_next_at := old.timer_due_at;
    perform bm_private.reward_timer_event(new, 'reward_timer_warning', 'Reward timer nearly up',
      'Only the claimant can mark it done. The refund deadline is close.');
    return new;
  end if;
  if old.timer_refunded_at is null then
    if old.currency = 'tokens' then
      perform bm_private.token_post(old.relationship_id, old.claimed_by, old.cost, 'adjustment',
        refund_key, old.claimed_by, left('Reward refund: ' || label, 300), old.id);
    else
      -- claim_id is unique on the original debit. Link this correction using source_ref.
      perform bm_private.ledger_post(old.relationship_id, old.claimed_by, old.cost, 'correction',
        refund_key, old.claimed_by, null, null, left('Reward refund: ' || label, 300), old.id);
    end if;
    new.timer_refunded_at := t;
    perform bm_private.reward_timer_event(new, 'reward_refunded', 'Reward refunded',
      'The claimant keeps the refund. Grace lasts 24 hours from the original deadline.');
  end if;
  if new.status = 'done' then return new; end if;

  if t >= grace_end then
    new.timer_penance_id := gen_random_uuid();
    if giver_role = 'husband' then
      insert into public.bm_husband_penance(id, relationship_id, issued_by, assigned_to, title, detail)
        values (new.timer_penance_id, old.relationship_id, old.claimed_by, giver,
          left('Full penance · ' || label, 80), duty);
    else
      -- The worker has no interactive identity. Use the engine's internal insert mode
      -- for this one validated row and restore it before emitting the shared event.
      prior_sync := current_setting('bm.syncing', true);
      perform set_config('bm.syncing', 'on', true);
      insert into public.bm_punishments(id, relationship_id, created_by, assigned_to, title, description, due_at, tier)
        values (new.timer_penance_id, old.relationship_id, old.claimed_by, giver,
          left('Full penance · ' || label, 160), duty, grace_end, 'severe');
      perform set_config('bm.syncing', coalesce(prior_sync, 'off'), true);
    end if;
    perform bm_private.emit(old.relationship_id, 'punishment_assigned', 'punishment', new.timer_penance_id,
      jsonb_build_object('title', left('Full penance · ' || label, 80), 'claim_id', old.id));
    new.status := 'expired';
    new.timer_next_at := null;
    perform bm_private.reward_timer_event(new, 'reward_expired', 'Full penance assigned',
      'Grace has ended. See Penance for the new entry. The refund stays.');
  elsif t >= grace_end - interval '1 hour' then
    new.timer_next_at := grace_end;
    perform bm_private.reward_timer_event(new, 'reward_grace_warning', 'Last hour of grace',
      'The claimant can still mark it done before penance applies.');
  else
    new.timer_next_at := grace_end - interval '1 hour';
  end if;
  return new;
end $$;

create trigger bm_reward_timer_transition before update of status, timer_next_at on public.bm_reward_claims
  for each row when (old.timer_due_at is not null)
  execute function bm_private.reward_timer_transition();

create function bm_private.run_reward_timers() returns void
language plpgsql security definer set search_path = '' as $$
declare item record;
begin
  for item in
    select c.id from public.bm_reward_claims c
      join public.bm_relationships r on r.id = c.relationship_id and r.closed_at is null
      where c.timer_next_at <= now() and c.status = 'claimed'
      order by c.timer_next_at limit 100 for update of r skip locked
  loop
    begin
      -- Recheck after locking. Trigger owns all transitions, including missed deadlines.
      update public.bm_reward_claims x set timer_next_at = null
        where x.id = item.id and x.status = 'claimed' and x.timer_next_at <= now();
    exception when others then
      raise warning 'Reward timer % could not advance (SQLSTATE %)', item.id, sqlstate;
    end;
  end loop;
end $$;

revoke all on function bm_private.reward_timer_event(public.bm_reward_claims,text,text,text),
  bm_private.reward_timer_transition(), bm_private.run_reward_timers(),
  public.bm_reward_start_timer(uuid,integer) from public, anon, authenticated;
grant execute on function public.bm_reward_start_timer(uuid,integer) to authenticated;
select cron.schedule('bm-reward-timers', '15 seconds', 'select bm_private.run_reward_timers()');
