-- Flow fixes from a full review against the mobile app and the development logs:
-- 1) A reward claim now tells Him (inbox, push, email) and fulfilling it tells Her. His "Reward claimed"
--    item is cleared once every claim of that reward is delivered. Fulfilling adds a Diary row.
-- 2) notify-partner accepts her "penance-submission" notes (the app already sends them; they were rejected
--    with 400). They reuse the penance's own inbox item, so a first payment isn't announced twice and an
--    addition after "revise" comes back to Him as new.
-- 3) His "husband-task-done" rows tell Her, and her "favour-given" rows tell Him, closing both favour loops.
-- 4) Partner-note items that aren't sender-emailed alerts (quotes, house rules, Us/Scott, bugs, penance
--    verdicts) now get the batched discreet email like every other inbox item. Penance, house-rule and bug
--    items follow the "Orders & tasks" switch instead of "Alerts & permission".
-- 5) bm_position_set_status takes the relationship lock, so two partners wishlisting the same position at
--    the same moment can't both miss the "It's a match" alert.
-- 6) The batched-email cron no longer wakes notify-partner every minute for someone at the daily cap.
-- 7) Three trigger functions from the v5 migration lose their default PUBLIC execute grant (hygiene; trigger
--    functions can't be called directly).
-- Additive: same signatures and grants for every replaced function, no data changes. Rollback (new migration):
-- restore bm_claim_reward / bm_fulfill_reward (20261008064956), bm_notify_partner (20261015020938),
-- bm_private.reminder_notes_notify and its trigger (20261015034246), bm_position_set_status (20261017120000),
-- push_enqueue / journal_email_enqueue / bm_email_journal_claim and the bm_journal_email_enqueue trigger
-- (20261014000000 / 20261013235000) and journal_email_kick (20261010160000), then drop the three new helpers.

-- 1) Rewards ------------------------------------------------------------------------------------------
create or replace function public.bm_claim_reward(reward_id uuid, request_id uuid) returns public.bm_reward_claims language plpgsql security definer set search_path='' as $$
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
end $$;

create or replace function public.bm_fulfill_reward(claim_id uuid) returns public.bm_reward_claims language plpgsql security definer set search_path='' as $$
declare c public.bm_reward_claims; rid uuid; was text; t text;
begin
  select relationship_id into rid from public.bm_reward_claims where id=claim_id;
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid,'husband');
  select status into was from public.bm_reward_claims where id=claim_id for update;
  update public.bm_reward_claims set status='fulfilled',fulfilled_at=coalesce(fulfilled_at,now()) where id=claim_id returning * into c;
  -- Retries of an already fulfilled claim change nothing and alert nobody.
  if was='claimed' then
    select x.title into t from public.bm_rewards x where x.id=c.reward_id;
    perform bm_private.emit(rid,'reward_fulfilled','reward',c.reward_id,jsonb_build_object('title',t,'claim_id',c.id));
    perform bm_private.notify_upsert(rid,c.claimed_by,'reward_fulfilled','reward',c.reward_id,
      'Reward delivered: '||coalesce(t,'your reward'),'He marked it as given. Enjoy it.');
    if not exists(select 1 from public.bm_reward_claims x where x.reward_id=c.reward_id and x.status='claimed') then
      update public.bm_notifications set read_at=coalesce(read_at,now())
      where user_id=auth.uid() and kind='reward_claimed' and item_type='reward' and item_id=c.reward_id;
    end if;
  end if;
  return c;
end $$;

-- 2) Partner notes: penance submissions ---------------------------------------------------------------
create or replace function public.bm_notify_partner(note_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n public.bm_notes; kind text; recipient uuid; itype text; heading text; j jsonb; p public.bm_punishments; msg text;
begin
  select * into n from public.bm_notes where id = bm_notify_partner.note_id;
  if not found or auth.uid() is null or n.author_id is distinct from auth.uid() then
    raise exception 'Not authorized for this note' using errcode = '42501';
  end if;
  perform bm_private.lock_relationship(n.relationship_id);
  if bm_private.role_in(n.relationship_id) is null then raise exception 'Not authorized for this relationship' using errcode = '42501'; end if;
  kind := bm_private.note_type(n.body);
  if kind = 'penance-submission' then
    -- Her words or photo on one of her penances. bm_complete_punishment already raised the penance's inbox
    -- item for Him; refresh it (just raised and unread: only the text) or raise it again (a later addition).
    j := n.body::jsonb;
    select * into p from public.bm_punishments x
      where x.id = bm_private.valid_uuid(j->>'punishment_id') and x.relationship_id = n.relationship_id and x.assigned_to = auth.uid();
    if not found then raise exception 'This note cannot be sent as a notification' using errcode = '22023'; end if;
    select m.user_id into recipient from public.bm_members m where m.relationship_id = n.relationship_id and m.user_id <> auth.uid();
    if recipient is null then raise exception 'Your partner has not joined yet' using errcode = '22023'; end if;
    msg := coalesce(nullif(left(btrim(coalesce(j->>'text', '')), 140), ''), 'She added to her penance.');
    if exists (select 1 from public.bm_notifications x where x.user_id = recipient and x.kind = 'proof_submitted'
        and x.item_type = 'punishment' and x.item_id = p.id and x.read_at is null and x.created_at > now() - interval '10 minutes') then
      update public.bm_notifications x set body = msg
        where x.user_id = recipient and x.kind = 'proof_submitted' and x.item_type = 'punishment' and x.item_id = p.id;
    else
      perform bm_private.notify_upsert(n.relationship_id, recipient, 'proof_submitted', 'punishment', p.id, 'Penance update: ' || p.title, msg);
    end if;
    return jsonb_build_object('logged', true);
  elsif kind = 'partner-alert' then
    if n.body::jsonb->>'version' is distinct from '2'
      or (n.body::jsonb ? 'proof' and jsonb_typeof(n.body::jsonb->'proof'->'path') is distinct from 'string') then
      raise exception 'This alert cannot be sent' using errcode = '22023';
    end if;
    itype := 'partner_alert'; heading := 'Your partner shared a private update';
  elsif kind in ('permission-request', 'permission-answer', 'permission-report') then
    itype := 'permission';
    heading := case kind when 'permission-request' then 'Your partner is asking permission'
      when 'permission-answer' then 'Your partner answered your request' else 'Your partner sent proof' end;
  elsif kind = 'quote' then itype := 'quote'; heading := 'Your partner has a question';
  elsif kind = 'quote-reply' then itype := 'quote'; heading := 'Your partner answered';
  elsif kind = 'house-rule' then itype := 'house_rule'; heading := 'A new house rule';
  elsif kind = 'scott-report' then itype := 'us'; heading := 'Scott has a new report';
  elsif kind = 'us-entry' then itype := 'us'; heading := 'Something new in Us';
  elsif kind = 'bug-report' then itype := 'bug'; heading := 'A bug was logged';
  elsif kind = 'penance-review' then itype := 'punishment'; heading := 'His verdict on your penance';
  else
    raise exception 'This note cannot be sent as a notification' using errcode = '22023';
  end if;
  select m.user_id into recipient from public.bm_members m where m.relationship_id = n.relationship_id and m.user_id <> auth.uid();
  if recipient is null then raise exception 'Your partner has not joined yet' using errcode = '22023'; end if;
  perform bm_private.notify(n.relationship_id, recipient, 'partner_alert', itype, n.id, heading);
  return jsonb_build_object('logged', true);
end $$;

-- 3) Favour loops ---------------------------------------------------------------------------------------
create or replace function bm_private.reminder_notes_notify() returns trigger language plpgsql security definer set search_path='' as $$
declare j jsonb := bm_private.note_json(new.body); o jsonb; t text := j->>'type'; rid uuid := new.relationship_id;
  husband uuid; wife uuid; target jsonb; title text; pts text;
begin
  if j is null or t is null then return null; end if;
  if exists(select 1 from public.bm_relationships where id=rid and closed_at is not null) then return null; end if;
  husband := bm_private.member_with_role(rid,'husband');
  wife := bm_private.member_with_role(rid,'wife');
  if tg_op='UPDATE' then o := bm_private.note_json(old.body); end if;
  title := left(coalesce(nullif(trim(j->>'title'),''),'A reminder'),100);

  if t='daily-reminder' and new.author_id=wife and coalesce(j->>'status','active')='active'
     and (tg_op='INSERT' or o->'rev' is distinct from j->'rev') then
    -- A new version of her reminder needs His approval.
    perform bm_private.notify(rid, husband, 'reminder_request', 'reminder',
      md5(new.id::text || ':' || coalesce(j->>'rev','0'))::uuid, '“' || title || '” needs your approval');

  elsif t='reminder-approval' and new.author_id=husband
     and (tg_op='INSERT' or (o->'status',o->'rev',o->'points') is distinct from (j->'status',j->'rev',j->'points')) then
    select bm_private.note_json(n.body) into target from public.bm_notes n
      where n.id=bm_private.valid_uuid(j->>'reminder_id') and n.relationship_id=rid and n.author_id=wife;
    if target is null then return null; end if;
    title := left(coalesce(nullif(trim(target->>'title'),''),'Your reminder'),80);
    pts := coalesce(j->>'points','0');
    perform bm_private.notify(rid, wife, 'reminder_decision', 'reminder',
      md5(new.id::text || ':' || coalesce(j->>'rev','0') || ':' || coalesce(j->>'status','') || ':' || pts)::uuid,
      case j->>'status'
        when 'approved' then 'Approved & locked: “' || title || '” · ' || pts || ' pts'
        when 'declined' then 'Sent back: “' || title || '”'
        else 'Unlocked: “' || title || '” — change it and send it again' end);

  elsif t='husband-task' and new.author_id=wife and tg_op='INSERT' then
    perform bm_private.notify(rid, husband, 'favour_task', 'favour', new.id,
      'New task: “' || title || '” · ' || coalesce(j->>'points','0') || ' pts');

  elsif t='husband-task-done' and new.author_id=husband and tg_op='INSERT' then
    -- He finished one day of a task she set Him.
    select bm_private.note_json(n.body) into target from public.bm_notes n
      where n.id=bm_private.valid_uuid(j->>'task_id') and n.relationship_id=rid and n.author_id=wife;
    if target is null then return null; end if;
    title := left(coalesce(nullif(trim(target->>'title'),''),'Your task'),80);
    perform bm_private.notify(rid, wife, 'favour_task_done', 'favour', new.id,
      'He did “' || title || '” · ' || coalesce(j->>'points','0') || ' pts');

  elsif t='wifely-favour' and new.author_id=wife and tg_op='INSERT' then
    perform bm_private.notify(rid, husband, 'favour_offer', 'favour', new.id, 'New wifely favour: “' || title || '”');

  elsif t='favour-claim' and new.author_id=husband and tg_op='INSERT' then
    perform bm_private.notify(rid, wife, 'favour_claim', 'favour', new.id,
      'He claimed “' || title || '” — ' || coalesce(j->>'cost','0') || ' pts');

  elsif t='favour-given' and new.author_id=wife and tg_op='INSERT' then
    -- She gave Him a favour he claimed.
    select bm_private.note_json(n.body) into target from public.bm_notes n
      where n.id=bm_private.valid_uuid(j->>'claim_id') and n.relationship_id=rid and n.author_id=husband;
    if target is null then return null; end if;
    title := left(coalesce(nullif(trim(target->>'title'),''),'your favour'),80);
    perform bm_private.notify(rid, husband, 'favour_given', 'favour', new.id, 'She gave you “' || title || '”');
  end if;
  return null;
end $$;

drop trigger bm_reminder_notes_notify on public.bm_notes;

create trigger bm_reminder_notes_notify after insert or update on public.bm_notes
  for each row when (new.body like '{%"daily-reminder"%' or new.body like '{%"reminder-approval"%'
    or new.body like '{%"husband-task"%' or new.body like '{%"husband-task-done"%' or new.body like '{%"wifely-favour"%'
    or new.body like '{%"favour-claim"%' or new.body like '{%"favour-given"%')
  execute function bm_private.reminder_notes_notify();

-- 4) Email and muting for partner-note items ------------------------------------------------------------
-- Penance, house-rule and bug items arrive with kind 'partner_alert' but are tasks for the "Orders & tasks" switch.
create function bm_private.notification_topic(kind text, item_type text) returns text language sql immutable set search_path='' as $$
  select case when kind = 'partner_alert' and item_type in ('punishment','house_rule','bug') then 'tasks'
    else bm_private.notification_category(kind) end
$$;

-- True unless the person switched this topic off. No profile row means the defaults (on).
create function bm_private.notify_wants(uid uuid, kind text, item_type text) returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((
    select case bm_private.notification_topic(kind, item_type)
      when 'live' then p.notify_live
      when 'journal' then p.notify_journal
      when 'contraception' then p.notify_contraception
      when 'alerts' then p.notify_alerts
      when 'reminders' then p.reminder_notifications
      else p.notify_tasks end
    from public.bm_profiles p where p.user_id = uid), true)
$$;

-- The sender decides about email only for real partner alerts and permission notes (notify-partner email:true).
create function bm_private.email_alert_item(kind text, item_type text) returns boolean language sql immutable set search_path='' as $$
  select kind is not null and not (kind = 'partner_alert' and coalesce(item_type,'') in ('partner_alert','permission'))
$$;

create or replace function bm_private.push_enqueue() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.bm_profiles p where p.user_id=new.user_id and p.push_notifications)
    or not exists(select 1 from bm_private.push_tokens t where t.user_id=new.user_id)
    or not bm_private.notify_wants(new.user_id, new.kind, new.item_type) then
    return null;
  end if;
  insert into bm_private.push_outbox as o(notification_id,recipient_id) values(new.id,new.user_id)
  on conflict(notification_id) do update set queued_at=now(), sending_since=null, attempts=0, done_at=null;
  perform bm_private.push_kick();
  return null;
end $$;

create or replace function bm_private.journal_email_enqueue() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not bm_private.notify_wants(new.user_id, new.kind, new.item_type) then return null; end if;
  insert into bm_private.journal_email_state(recipient_id,pending_since,last_event_at) values(new.user_id,now(),now())
  on conflict(recipient_id) do update
    set pending_since=coalesce(bm_private.journal_email_state.pending_since,now()), last_event_at=now();
  return null;
end $$;

drop trigger bm_journal_email_enqueue on public.bm_notifications;

create trigger bm_journal_email_enqueue after insert or update of created_at, read_at on public.bm_notifications
  for each row when (new.read_at is null and not (new.kind = 'partner_alert' and new.item_type in ('partner_alert','permission')))
  execute function bm_private.journal_email_enqueue();

create or replace function public.bm_email_journal_claim(configured boolean, max_count integer default 10)
returns table(recipient_id uuid, email text) language plpgsql security definer set search_path='' as $$
declare s bm_private.journal_email_state; addr text;
begin
  insert into bm_private.settings(key,value) values('email',jsonb_build_object('enabled',coalesce(configured,false)))
    on conflict(key) do update set value=excluded.value,updated_at=now()
    where bm_private.settings.value is distinct from excluded.value;
  if not coalesce(configured,false) then return; end if;
  for s in
    select * from bm_private.journal_email_state q
    where q.pending_since is not null
      and (q.sending_since is null or q.sending_since<now()-interval '10 minutes')
      and (q.last_sent_at is null or q.last_sent_at<now()-interval '15 minutes')
    order by q.pending_since
    limit greatest(1,least(coalesce(max_count,10),25))
    for update skip locked
  loop
    if not bm_private.email_recipient_ok(s.recipient_id)
      or not exists(select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id
                    where m.user_id=s.recipient_id and r.closed_at is null)
      or not exists(select 1 from public.bm_notifications n where n.user_id=s.recipient_id and n.read_at is null
                    and bm_private.email_alert_item(n.kind, n.item_type) and bm_private.notify_wants(s.recipient_id, n.kind, n.item_type)) then
      update bm_private.journal_email_state set pending_since=null, attempts=0 where journal_email_state.recipient_id=s.recipient_id;
      continue;
    end if;
    -- Never more than 12 alert emails a day per person; the rest wait for the window to roll.
    if (select count(*) from bm_private.journal_email_log l where l.recipient_id=s.recipient_id and l.sent_at>now()-interval '1 day')>=12 then
      continue;
    end if;
    select u.email into addr from auth.users u where u.id=s.recipient_id;
    update bm_private.journal_email_state set sending_since=now() where journal_email_state.recipient_id=s.recipient_id;
    recipient_id:=s.recipient_id; email:=addr;
    return next;
  end loop;
end $$;

-- 6) Cron: someone at the daily cap stays queued but doesn't wake notify-partner every minute.
create or replace function bm_private.journal_email_kick() returns void language plpgsql security definer set search_path='' as $$
declare url text:=(select value->>'url' from bm_private.settings where key='journal_email_endpoint');
begin
  if url is null or not bm_private.email_enabled() then return; end if;
  if not exists(select 1 from bm_private.journal_email_state q where q.pending_since is not null
                and (q.sending_since is null or q.sending_since<now()-interval '10 minutes')
                and (q.last_sent_at is null or q.last_sent_at<now()-interval '15 minutes')
                and (select count(*) from bm_private.journal_email_log l
                     where l.recipient_id=q.recipient_id and l.sent_at>now()-interval '1 day')<12) then return; end if;
  perform net.http_post(url:=url,
    body:=jsonb_build_object('flush','journal','token',(select value->>'token' from bm_private.settings where key='journal_email_token')),
    headers:=jsonb_build_object('Content-Type','application/json'),
    timeout_milliseconds:=60000);
end $$;

-- 5) Position matches -------------------------------------------------------------------------------------
create or replace function public.bm_position_set_status(pos_id uuid, new_status text, rating integer default null, tried_on date default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m record; p public.bm_positions; prev text; st text:=nullif(btrim(coalesce(new_status,'')),'');
  r smallint; d date;
begin
  select * into m from bm_private.position_member();
  select * into p from public.bm_positions x where x.id=pos_id and (x.relationship_id is null or x.relationship_id=m.rid);
  if not found then raise exception 'Position not found' using errcode='42501'; end if;
  if st is not null and st not in ('wishlist','tried','no') then
    raise exception 'Status must be wishlist, tried or no' using errcode='22023';
  end if;
  if bm_position_set_status.rating is not null and bm_position_set_status.rating not between 1 and 5 then
    raise exception 'Rating must be 1 to 5' using errcode='22023';
  end if;
  if st='tried' then
    r:=bm_position_set_status.rating; d:=coalesce(bm_position_set_status.tried_on,current_date);
    if d>current_date+1 then raise exception 'Tried date cannot be in the future' using errcode='22023'; end if;
  end if;
  -- Serializes both partners' marks so a simultaneous mutual wishlist still produces the match alert.
  perform bm_private.lock_relationship(m.rid);
  select s.status into prev from public.bm_position_status s where s.relationship_id=m.rid and s.position_id=p.id and s.user_id=auth.uid();
  if st is null then
    delete from public.bm_position_status s where s.relationship_id=m.rid and s.position_id=p.id and s.user_id=auth.uid();
  else
    insert into public.bm_position_status as s(relationship_id,position_id,user_id,status,rating,tried_on,updated_at)
    values(m.rid,p.id,auth.uid(),st,r,d,now())
    on conflict(relationship_id,position_id,user_id) do update set status=excluded.status,rating=excluded.rating,
      tried_on=excluded.tried_on,updated_at=now();
  end if;
  if st='wishlist' and prev is distinct from 'wishlist' and exists(select 1 from public.bm_position_status s
      where s.relationship_id=m.rid and s.position_id=p.id and s.user_id<>auth.uid() and s.status='wishlist') then
    perform bm_private.emit(m.rid,'position_match','position',p.id);
    perform bm_private.notify_upsert(m.rid,bm_private.live_partner(m.rid,auth.uid()),'journal_position_match','position',p.id,
      'It''s a match 💞','You both want to try '||p.name||'.');
  end if;
  return bm_private.position_view(p,m.rid);
end $$;

-- Privileges: new functions default to PUBLIC execute, so set them explicitly. -----------------------------
revoke all on function bm_private.notification_topic(text,text), bm_private.notify_wants(uuid,text,text),
  bm_private.email_alert_item(text,text) from public, anon, authenticated;

-- 7) Trigger functions from 20261015020938 kept the default grant.
revoke all on function bm_private.habit_ice(), bm_private.ledger_defaults(), bm_private.ledger_guard()
  from public, anon, authenticated;

-- Replaced functions keep their grants; restated so this file stands on its own.
revoke all on function public.bm_claim_reward(uuid,uuid), public.bm_fulfill_reward(uuid), public.bm_notify_partner(uuid),
  public.bm_position_set_status(uuid,text,integer,date) from public, anon;

grant execute on function public.bm_claim_reward(uuid,uuid), public.bm_fulfill_reward(uuid), public.bm_notify_partner(uuid),
  public.bm_position_set_status(uuid,text,integer,date) to authenticated;

revoke all on function public.bm_email_journal_claim(boolean,integer) from public, anon, authenticated;

grant execute on function public.bm_email_journal_claim(boolean,integer) to service_role;

revoke all on function bm_private.reminder_notes_notify(), bm_private.push_enqueue(), bm_private.journal_email_enqueue(),
  bm_private.journal_email_kick() from public, anon, authenticated;

notify pgrst, 'reload schema';
