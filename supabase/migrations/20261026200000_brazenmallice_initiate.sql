-- Initiate (her request from the developer menu, 2026-10-25; passed on by the owner 2026-10-26: "She finds initiating
-- hard… She wants a one-tap way to tell Husband she is about to do something, so starting doesn't depend on her
-- finding the words"). One tap on one of her items tells him she's going to do it now; he answers Yes or Not now.
--   1) public.bm_initiations: one row per tap, with the item's title kept as it was. Members of the couple read their
--      rows (members_read); nobody writes the table directly, only through the two functions below.
--   2) bm_initiate(item_type, item_id): the caller is about to do one of their own open items:
--        'task' or 'demand'  a bm_habits row assigned to them and active (task or Good Girl demand is worked out from
--                            penance_title, so either word works for any habit);
--        'penance'           a bm_punishments row assigned to them, active and not cleared;
--        'reward'            an active bm_rewards row they can claim (assigned_to = caller);
--        'claim'             their bm_reward_claims row that is requested or claimed (not done, fulfilled or declined).
--      The partner gets an inbox item (kind 'initiate', item_type 'initiate', item_id = the initiation) titled
--      "<caller's title> is going to do “<item>” now", body "<type> · Answer Yes or Not now". A second tap on the
--      same item within 2 minutes, while it's unanswered, returns the first initiation (no second alert or email).
--      At most 20 initiations an hour per person.
--   3) bm_initiate_answer(initiation_id, answer): the partner answers 'yes' or 'not_now'. The same answer again
--      changes nothing; a different one replaces it. The initiator gets an inbox item (kind 'initiate_answer', same
--      item_type and item_id) "<answerer's title> said yes" / "said not now", body "<type>: “<item>”", and the
--      answerer's own 'initiate' item is marked read.
--   4) Urgent email. Both kinds follow the Alerts switch (notify_alerts), like partner alerts. An unread 'initiate'
--      item newer than the recipient's last alert email skips the 15-minute batch hold of the discreet alert email
--      (bm_email_journal_claim and the cron's journal_email_kick): the app calls notify-partner {journal: true} right
--      after bm_initiate, and the every-minute cron sends it otherwise. The email itself stays discreet (no names,
--      titles or content), and the opt-out, the "email works" switch and the 12-a-day cap still apply.
-- Account deletion: author_id and answered_by are ON DELETE SET NULL and the table has no triggers, so Auth's blanking
-- goes through; author_role keeps the row readable.
-- Additive: a new table and new functions; three existing functions re-created with the changes above (live bodies
-- checked md5-equal to their latest migrations first).
-- Rollback (new migration): drop public.bm_initiate(text, uuid), public.bm_initiate_answer(uuid, text),
-- bm_private.initiate_label(text) and public.bm_initiations; delete from public.bm_notifications where kind in
-- ('initiate','initiate_answer'); re-create bm_private.notification_category from 20261022210000,
-- public.bm_email_journal_claim from 20261017130000 and bm_private.journal_email_kick from 20261022200400.

-- 1) Initiations.
create table public.bm_initiations (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  author_role text not null check (author_role in ('husband','wife')),
  item_type text not null check (item_type in ('task','demand','penance','reward','claim')),
  item_id uuid not null,
  item_title text not null check (char_length(item_title) between 1 and 160),
  answer text check (answer in ('yes','not_now')),
  answered_by uuid references auth.users(id) on delete set null,
  answered_at timestamptz,
  created_at timestamptz not null default now(),
  check ((answer is null) = (answered_at is null))
);

comment on table public.bm_initiations is 'Initiate: one tap that tells the partner "I''m going to do this now", and their Yes / Not now. Written only by bm_initiate and bm_initiate_answer.';

create index bm_initiations_relationship_id_created_at_idx on public.bm_initiations(relationship_id, created_at desc);

create index on public.bm_initiations(author_id);

create index on public.bm_initiations(answered_by);

alter table public.bm_initiations enable row level security;

revoke all on public.bm_initiations from public, anon, authenticated;

grant select on public.bm_initiations to authenticated;

create policy members_read on public.bm_initiations for select to authenticated
  using (bm_private.role_in(relationship_id) is not null);

-- How each kind of item is named in the alerts.
create function bm_private.initiate_label(item_type text) returns text
language sql immutable set search_path = '' as $$
  select case item_type when 'task' then 'Task' when 'demand' then 'Good Girl' when 'penance' then 'Penance'
    when 'reward' then 'Reward' when 'claim' then 'Claimed reward' end
$$;

revoke all on function bm_private.initiate_label(text) from public, anon, authenticated;

-- 2) "I'm going to do this now."
create function public.bm_initiate(item_type text, item_id uuid)
returns public.bm_initiations language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; my_role text; partner uuid; h public.bm_habits; ttl text;
  t text := lower(btrim(coalesce(bm_initiate.item_type, ''))); n public.bm_initiations;
begin
  if me is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  select m.relationship_id, m.role into rid, my_role from public.bm_members m where m.user_id = me;
  if rid is null or bm_private.role_in(rid) is null then raise exception 'Join your partner first' using errcode = '42501'; end if;
  perform bm_private.lock_relationship(rid);
  partner := bm_private.partner_of(rid, me);
  if partner is null then raise exception 'Your partner has not joined yet' using errcode = '22023'; end if;
  if t in ('task', 'demand') then
    select * into h from public.bm_habits x
      where x.id = bm_initiate.item_id and x.relationship_id = rid and x.assigned_to = me and x.active;
    if found then
      t := case when nullif(btrim(h.penance_title), '') is not null then 'demand' else 'task' end;
      ttl := h.title;
    end if;
  elsif t = 'penance' then
    select x.title into ttl from public.bm_punishments x
      where x.id = bm_initiate.item_id and x.relationship_id = rid and x.assigned_to = me and x.active and x.cleared_at is null;
  elsif t = 'reward' then
    select x.title into ttl from public.bm_rewards x
      where x.id = bm_initiate.item_id and x.relationship_id = rid and x.assigned_to = me and x.active;
  elsif t = 'claim' then
    select r.title into ttl from public.bm_reward_claims c join public.bm_rewards r on r.id = c.reward_id
      where c.id = bm_initiate.item_id and c.relationship_id = rid and c.claimed_by = me and c.status in ('requested', 'claimed');
  else
    raise exception 'Initiate a task, a Good Girl demand, a penance, a reward or a claimed reward' using errcode = '22023';
  end if;
  if nullif(btrim(ttl), '') is null then raise exception 'That isn''t one of your open items' using errcode = '22023'; end if;
  -- A second tap on the same item while the first is fresh and unanswered sends nothing new.
  select * into n from public.bm_initiations x
    where x.relationship_id = rid and x.author_id = me and x.item_id = bm_initiate.item_id
      and x.answer is null and x.created_at > now() - interval '2 minutes'
    order by x.created_at desc limit 1;
  if found then return n; end if;
  if (select count(*) from public.bm_initiations x where x.author_id = me and x.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'That''s a lot of initiating for one hour. Give it a little while.' using errcode = '22023';
  end if;
  insert into public.bm_initiations(relationship_id, author_id, author_role, item_type, item_id, item_title)
  values (rid, me, my_role, t, bm_initiate.item_id, left(btrim(ttl), 160))
  returning * into n;
  perform bm_private.notify_upsert(rid, partner, 'initiate', 'initiate', n.id,
    bm_private.title_of(rid, my_role) || ' is going to do “' || left(n.item_title, 120) || '” now',
    bm_private.initiate_label(n.item_type) || ' · Answer Yes or Not now');
  return n;
end $$;

-- 3) His (or her) answer.
create function public.bm_initiate_answer(initiation_id uuid, answer text)
returns public.bm_initiations language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; my_role text; n public.bm_initiations;
  a text := lower(btrim(coalesce(bm_initiate_answer.answer, '')));
begin
  if me is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  if a not in ('yes', 'not_now') then raise exception 'Answer yes or not now' using errcode = '22023'; end if;
  select m.relationship_id, m.role into rid, my_role from public.bm_members m where m.user_id = me;
  if rid is null or bm_private.role_in(rid) is null then raise exception 'Join your partner first' using errcode = '42501'; end if;
  perform bm_private.lock_relationship(rid);
  select * into n from public.bm_initiations x
    where x.id = bm_initiate_answer.initiation_id and x.relationship_id = rid for update;
  if not found then raise exception 'That initiation is gone.' using errcode = '22023'; end if;
  if n.author_id = me then raise exception 'Your partner answers this one' using errcode = '42501'; end if;
  if n.answer is not distinct from a then return n; end if;
  update public.bm_initiations x set answer = a, answered_by = me, answered_at = now()
    where x.id = n.id returning * into n;
  update public.bm_notifications x set read_at = now()
    where x.user_id = me and x.kind = 'initiate' and x.item_type = 'initiate' and x.item_id = n.id and x.read_at is null;
  perform bm_private.notify_upsert(rid, n.author_id, 'initiate_answer', 'initiate', n.id,
    bm_private.title_of(rid, my_role) || case a when 'yes' then ' said yes' else ' said not now' end,
    bm_private.initiate_label(n.item_type) || ': “' || left(n.item_title, 120) || '”');
  return n;
end $$;

revoke all on function public.bm_initiate(text, uuid), public.bm_initiate_answer(uuid, text) from public, anon;

grant execute on function public.bm_initiate(text, uuid), public.bm_initiate_answer(uuid, text) to authenticated;

-- 4a) Initiate items follow the Alerts switch. Same as 20261022210000 plus 'initiate' and 'initiate_answer'.
create or replace function bm_private.notification_category(kind text) returns text language sql immutable set search_path='' as $$
  select case
    when kind like 'live\_%' then 'live'
    when kind like 'journal\_%' or kind like 'recap\_%' then 'journal'
    when kind like 'contraception\_%' then 'contraception'
    when kind in ('partner_alert', 'library_idea', 'initiate', 'initiate_answer') then 'alerts'
    when kind = 'reminder' then 'reminders'
    else 'tasks' end
$$;

-- 4b) An unread initiation newer than the last alert email skips the 15-minute hold. Same as 20261017130000 plus
-- that one condition.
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
      and (q.last_sent_at is null or q.last_sent_at<now()-interval '15 minutes'
        or exists(select 1 from public.bm_notifications n where n.user_id=q.recipient_id and n.kind='initiate'
                  and n.read_at is null and n.created_at>q.last_sent_at))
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

revoke all on function public.bm_email_journal_claim(boolean,integer) from public, anon, authenticated;

grant execute on function public.bm_email_journal_claim(boolean,integer) to service_role;

-- 4c) The cron wakes notify-partner for it too. Same as 20261022200400 plus that one condition.
create or replace function bm_private.journal_email_kick() returns void
language plpgsql security definer set search_path = '' as $$
declare url text := (select value->>'url' from bm_private.settings where key = 'journal_email_endpoint');
begin
  if url is null then return; end if;
  -- Off: re-check at most every 15 minutes (the cron runs every minute), so a restored secret is noticed.
  if not bm_private.email_enabled() and extract(minute from now())::int % 15 <> 0 then return; end if;
  if not exists(select 1 from bm_private.journal_email_state q where q.pending_since is not null
                and (q.sending_since is null or q.sending_since < now() - interval '10 minutes')
                and (q.last_sent_at is null or q.last_sent_at < now() - interval '15 minutes'
                  or exists(select 1 from public.bm_notifications n where n.user_id = q.recipient_id and n.kind = 'initiate'
                            and n.read_at is null and n.created_at > q.last_sent_at))
                and (select count(*) from bm_private.journal_email_log l
                     where l.recipient_id = q.recipient_id and l.sent_at > now() - interval '1 day') < 12) then return; end if;
  perform net.http_post(url := url,
    body := jsonb_build_object('flush', 'journal', 'token', (select value->>'token' from bm_private.settings where key = 'journal_email_token')),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 60000);
end $$;

revoke all on function bm_private.journal_email_kick() from public, anon, authenticated;

notify pgrst, 'reload schema';
