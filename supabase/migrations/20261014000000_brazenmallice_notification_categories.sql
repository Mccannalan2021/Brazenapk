-- Per-category notification switches. Each person can mute phone pushes and emails for one category while the
-- in-app inbox keeps every item. All default to on. The master switches (email_notifications,
-- push_notifications) still turn a whole channel off. Reminders keep using reminder_notifications, which
-- already stops reminders from being created at all.
--   notify_tasks          assignments, habit reviews, proof, rewards, punishments (and any kind not listed below)
--   notify_alerts         partner alerts and permission notes (kind partner_alert)
--   notify_live           live sessions (live_*)
--   notify_journal        fantasy journal, notes, recaps, comments (journal_*, recap_*)
--   notify_contraception  contraception checks (contraception_*)
-- Checked when an item is queued for push or email, again when a batched email is claimed, and before a
-- partner-alert email is reserved. Additive. Rollback (new migration): restore push_enqueue,
-- journal_email_enqueue, bm_email_journal_claim and bm_email_prepare without the notify_wants checks, then
-- drop the five columns and the two helper functions.

alter table public.bm_profiles
  add column notify_tasks boolean not null default true,
  add column notify_alerts boolean not null default true,
  add column notify_live boolean not null default true,
  add column notify_journal boolean not null default true,
  add column notify_contraception boolean not null default true;

-- Owner-editable like the other preferences; bm_profiles RLS already limits writes to the owner's row.
grant insert(notify_tasks,notify_alerts,notify_live,notify_journal,notify_contraception),
  update(notify_tasks,notify_alerts,notify_live,notify_journal,notify_contraception) on public.bm_profiles to authenticated;

create function bm_private.notification_category(kind text) returns text language sql immutable set search_path='' as $$
  select case
    when kind like 'live\_%' then 'live'
    when kind like 'journal\_%' or kind like 'recap\_%' then 'journal'
    when kind like 'contraception\_%' then 'contraception'
    when kind = 'partner_alert' then 'alerts'
    when kind = 'reminder' then 'reminders'
    else 'tasks' end
$$;

-- True unless the person switched this category off. No profile row means the defaults (on).
create function bm_private.notify_wants(uid uuid, kind text) returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((
    select case bm_private.notification_category(kind)
      when 'live' then p.notify_live
      when 'journal' then p.notify_journal
      when 'contraception' then p.notify_contraception
      when 'alerts' then p.notify_alerts
      when 'reminders' then p.reminder_notifications
      else p.notify_tasks end
    from public.bm_profiles p where p.user_id = uid), true)
$$;

revoke all on function bm_private.notification_category(text), bm_private.notify_wants(uuid,text) from public, anon, authenticated;

-- Push: same as before plus the category check.
create or replace function bm_private.push_enqueue() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.bm_profiles p where p.user_id=new.user_id and p.push_notifications)
    or not exists(select 1 from bm_private.push_tokens t where t.user_id=new.user_id)
    or not bm_private.notify_wants(new.user_id, new.kind) then
    return null;
  end if;
  insert into bm_private.push_outbox as o(notification_id,recipient_id) values(new.id,new.user_id)
  on conflict(notification_id) do update set queued_at=now(), sending_since=null, attempts=0, done_at=null;
  perform bm_private.push_kick();
  return null;
end $$;

-- Batched email: muted categories don't queue the recipient...
create or replace function bm_private.journal_email_enqueue() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not bm_private.notify_wants(new.user_id, new.kind) then return null; end if;
  insert into bm_private.journal_email_state(recipient_id,pending_since,last_event_at) values(new.user_id,now(),now())
  on conflict(recipient_id) do update
    set pending_since=coalesce(bm_private.journal_email_state.pending_since,now()), last_event_at=now();
  return null;
end $$;

-- ...and only unread items in categories still switched on keep them due.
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
                    and bm_private.email_alert_kind(n.kind) and bm_private.notify_wants(s.recipient_id, n.kind)) then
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

-- Partner-alert emails (sender-chosen): same as before, but a recipient who muted alerts is reported as
-- unavailable, exactly like one who switched email off.
create or replace function public.bm_email_prepare(note_id uuid, sender_id uuid, configured boolean, requested boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare n public.bm_notes; kind text; recipient uuid; addr text; d bm_private.email_deliveries;
begin
  insert into bm_private.settings(key,value) values('email',jsonb_build_object('enabled',coalesce(configured,false)))
    on conflict(key) do update set value=excluded.value,updated_at=now()
    where bm_private.settings.value is distinct from excluded.value;
  if not coalesce(requested,false) then return jsonb_build_object('status','not_requested'); end if;
  if not coalesce(configured,false) then return jsonb_build_object('status','unavailable'); end if;

  select * into n from public.bm_notes where id=bm_email_prepare.note_id;
  if not found or n.author_id is distinct from bm_email_prepare.sender_id
    or not bm_private.member_of(n.relationship_id,bm_email_prepare.sender_id)
    or not exists(select 1 from public.bm_relationships r where r.id=n.relationship_id and r.closed_at is null) then
    raise exception 'Not authorized for this note' using errcode='42501';
  end if;
  kind:=bm_private.note_type(n.body);
  if kind is null or kind not in ('partner-alert','permission-request','permission-answer','permission-report') then
    raise exception 'This note cannot be sent as a notification' using errcode='22023';
  end if;
  select m.user_id into recipient from public.bm_members m where m.relationship_id=n.relationship_id and m.user_id<>bm_email_prepare.sender_id;
  if recipient is null or not bm_private.email_recipient_ok(recipient)
    or not bm_private.notify_wants(recipient,'partner_alert') then return jsonb_build_object('status','unavailable'); end if;

  -- Serialize per recipient so the rate limit and reservation can't race.
  perform pg_advisory_xact_lock(hashtextextended('bm-email:'||recipient::text,0));
  select * into d from bm_private.email_deliveries where email_deliveries.note_id=n.id and recipient_id=recipient for update;
  if found then
    if d.status='sent' then return jsonb_build_object('status','sent'); end if;
    if d.status='sending' and d.updated_at>now()-interval '10 minutes' then return jsonb_build_object('status','queued'); end if;
    if d.attempts>=3 then return jsonb_build_object('status','failed'); end if;
  end if;
  if (select count(*) from bm_private.email_deliveries e where e.recipient_id=recipient and e.sent_at>now()-interval '1 hour')>=10
    or (select count(*) from bm_private.email_deliveries e where e.recipient_id=recipient and e.sent_at>now()-interval '1 day')>=40 then
    return jsonb_build_object('status','rate_limited');
  end if;
  insert into bm_private.email_deliveries(note_id,recipient_id,status) values(n.id,recipient,'sending')
    on conflict on constraint email_deliveries_pkey do update
    set status='sending',attempts=bm_private.email_deliveries.attempts+1,updated_at=now();
  select u.email into addr from auth.users u where u.id=recipient;
  return jsonb_build_object('status','send','recipient_id',recipient,'email',addr);
end $$;

notify pgrst, 'reload schema';
