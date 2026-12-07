-- Daily reminders + Wifely favours (mobile app task 32281567ba). The app stores both features as versioned
-- JSON in bm_notes (see the mobile repo's lib/bm/reminders.ts and lib/bm/favours.ts); this migration adds the
-- server-side half:
--   1) 6 PM and 11 PM nudges in the Wife's timezone when any of her LOCKED reminders is still open today.
--      They are ordinary inbox rows (item_type 'reminder', kind 'reminder'), so the existing pipeline sends
--      the discreet email and push and honours in_app_notifications / reminder_notifications / email opt-outs.
--   2) Inbox rows for the approval loop and the favours loop (item_type 'reminder' / 'favour').
--   3) Points the moment she ticks a locked reminder (same idempotency key the app uses, so nothing doubles).
--   4) A real lock: once He approves a version, she can only add today's tick to it.
-- A reminder is LOCKED when His latest "reminder-approval" note for it has status approved and the same rev.
-- Only rows written by the right member count (approvals by the Husband; reminders/tasks/favours by the Wife;
-- claims by the Husband). Additive. Rollback (new migration): unschedule 'bm-reminder-nudges', drop the
-- bm_reminder_* triggers and functions below, and restore bm_private.note_event from the v5 migration.

-- Helpers ------------------------------------------------------------------------------------------
create function bm_private.note_json(body text) returns jsonb language plpgsql immutable set search_path='' as $$
begin
  if body is null or left(body,1) <> '{' or not pg_input_is_valid(body,'jsonb') then return null; end if;
  return body::jsonb;
end $$;

create function bm_private.member_with_role(rid uuid, wanted text) returns uuid language sql stable security definer set search_path='' as $$
  select m.user_id from public.bm_members m where m.relationship_id=rid and m.role=wanted limit 1
$$;

-- Her timezone: profile setting, else the newest Good Girl task's timezone, else UTC (invalid names → UTC).
create function bm_private.member_tz(rid uuid, uid uuid) returns text language plpgsql stable security definer set search_path='' as $$
declare tz text;
begin
  select nullif(p.timezone,'UTC') into tz from public.bm_profiles p where p.user_id=uid;
  if tz is null then
    select h.timezone into tz from public.bm_habits h where h.relationship_id=rid order by h.updated_at desc limit 1;
  end if;
  if tz is null or not exists(select 1 from pg_catalog.pg_timezone_names where name=tz) then return 'UTC'; end if;
  return tz;
end $$;

create function bm_private.valid_day(v text) returns date language plpgsql immutable set search_path='' as $$
begin
  if v is null or v !~ '^\d{4}-\d{2}-\d{2}$' or not pg_input_is_valid(v,'date') then return null; end if;
  return v::date;
end $$;

-- His current decision for one of her reminders (JSON), or null.
create function bm_private.reminder_approval(rid uuid, reminder uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select j from (
    select bm_private.note_json(n.body) j, n.updated_at
    from public.bm_notes n
    where n.relationship_id=rid and n.author_id=bm_private.member_with_role(rid,'husband')
      and n.body like '{%"reminder-approval"%'
  ) x
  where x.j->>'type'='reminder-approval' and x.j->>'reminder_id'=reminder::text
  order by x.updated_at desc limit 1
$$;

create function bm_private.reminder_locked(reminder jsonb, approval jsonb) returns boolean language sql immutable set search_path='' as $$
  select coalesce(approval->>'status'='approved' and approval->'rev' = coalesce(reminder->'rev','0'::jsonb), false)
$$;

-- Same schedule rule as the app's scheduledOn().
create function bm_private.reminder_on(r jsonb, d date) returns boolean language sql immutable set search_path='' as $$
  select coalesce(r->>'status','active')='active'
    and bm_private.valid_day(r->>'date') is not null and bm_private.valid_day(r->>'date') <= d
    and case coalesce(r->>'repeat','daily')
      when 'once' then bm_private.valid_day(r->>'date') = d
      when 'weekdays' then extract(isodow from d) between 1 and 5
      when 'weekends' then extract(isodow from d) in (6,7)
      else true end
$$;

-- How many of her locked reminders are scheduled on `d` and not ticked yet.
create function bm_private.reminders_open(rid uuid, wife uuid, d date) returns integer language sql stable security definer set search_path='' as $$
  select count(*)::integer from (
    select n.id, bm_private.note_json(n.body) j from public.bm_notes n
    where n.relationship_id=rid and n.author_id=wife and n.body like '{%"daily-reminder"%'
  ) x
  where x.j->>'type'='daily-reminder' and bm_private.reminder_on(x.j,d)
    and not coalesce(x.j->'done' ? d::text, false)
    and bm_private.reminder_locked(x.j, bm_private.reminder_approval(rid, x.id))
$$;

-- 1) 6 PM / 11 PM nudges -----------------------------------------------------------------------------
-- Runs every 5 minutes; fires once per slot per day during her local 18:00–18:59 and 23:00–23:59 hours
-- (the unique inbox key makes repeats no-ops), so a missed tick still goes out within the hour.
create function bm_private.reminder_nudges() returns void language plpgsql security definer set search_path='' as $$
declare m record; tz text; here timestamp; slot text; open_count integer; heading text; things text;
begin
  for m in
    select r.id rid, mb.user_id wife from public.bm_relationships r
    join public.bm_members mb on mb.relationship_id=r.id and mb.role='wife'
    where r.closed_at is null
  loop
    tz := bm_private.member_tz(m.rid, m.wife);
    here := now() at time zone tz;
    slot := case extract(hour from here)::integer when 18 then '6pm' when 23 then '11pm' else null end;
    continue when slot is null;
    continue when not coalesce((select p.reminder_notifications from public.bm_profiles p where p.user_id=m.wife), true);
    open_count := bm_private.reminders_open(m.rid, m.wife, here::date);
    continue when open_count = 0;
    things := open_count || ' reminder' || case when open_count=1 then '' else 's' end;
    heading := case slot when '6pm' then things || ' still red today'
      else 'Last call: ' || things || ' still red before midnight' end;
    perform bm_private.notify(m.rid, m.wife, 'reminder', 'reminder',
      md5(m.rid::text || ':' || here::date::text || ':' || slot)::uuid, heading);
  end loop;
end $$;

-- 2) Inbox rows for requests, decisions, tasks, favours and claims ------------------------------------
create function bm_private.reminder_notes_notify() returns trigger language plpgsql security definer set search_path='' as $$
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

  elsif t='wifely-favour' and new.author_id=wife and tg_op='INSERT' then
    perform bm_private.notify(rid, husband, 'favour_offer', 'favour', new.id, 'New wifely favour: “' || title || '”');

  elsif t='favour-claim' and new.author_id=husband and tg_op='INSERT' then
    perform bm_private.notify(rid, wife, 'favour_claim', 'favour', new.id,
      'He claimed “' || title || '” — ' || coalesce(j->>'cost','0') || ' pts');
  end if;
  return null;
end $$;

-- 3) Points the moment she ticks a locked reminder -----------------------------------------------------
create function bm_private.reminder_award() returns trigger language plpgsql security definer set search_path='' as $$
declare j jsonb := bm_private.note_json(new.body); o jsonb := bm_private.note_json(old.body); a jsonb;
  wife uuid; husband uuid; d text; pts integer; today date; from_day date;
begin
  if j is null or j->>'type' <> 'daily-reminder' then return null; end if;
  wife := bm_private.member_with_role(new.relationship_id,'wife');
  if wife is null or new.author_id is distinct from wife then return null; end if;
  a := bm_private.reminder_approval(new.relationship_id, new.id);
  if not bm_private.reminder_locked(j, a) then return null; end if;
  pts := case when jsonb_typeof(a->'points')='number' then least(500, greatest(0, floor((a->>'points')::numeric)::integer)) else 0 end;
  if pts <= 0 then return null; end if;
  husband := bm_private.member_with_role(new.relationship_id,'husband');
  today := (now() at time zone bm_private.member_tz(new.relationship_id, wife))::date;
  from_day := greatest(coalesce(bm_private.valid_day(a->>'approved_on'), today - 7), today - 7);
  for d in
    select jsonb_array_elements_text(case when jsonb_typeof(j->'done')='array' then j->'done' else '[]'::jsonb end)
    except
    select jsonb_array_elements_text(case when jsonb_typeof(o->'done')='array' then o->'done' else '[]'::jsonb end)
  loop
    continue when bm_private.valid_day(d) is null or d::date < from_day or d::date > today + 1;
    insert into public.bm_points_ledger(relationship_id,user_id,amount,reason,note,idempotency_key,authorized_by,source_ref)
    values (new.relationship_id, wife, pts, 'bonus', left('Daily reminder: ' || coalesce(j->>'title',''),300),
            'reminder:' || new.id || ':' || d, husband, new.id)
    on conflict (relationship_id, idempotency_key) where idempotency_key is not null do nothing;
  end loop;
  return null;
end $$;

-- 4) The lock ---------------------------------------------------------------------------------------
-- While locked she may only add today's tick (±1 day for timezones); old ticks may roll off after 30 days
-- (the app keeps the last 60). Account deletion (author set to null) is always allowed.
create function bm_private.reminder_lock() returns trigger language plpgsql security definer set search_path='' as $$
declare j jsonb := bm_private.note_json(new.body); o jsonb := bm_private.note_json(old.body); a jsonb;
  wife uuid; d text; today date;
begin
  if o is null or o->>'type' <> 'daily-reminder' or new.author_id is null then return new; end if;
  wife := bm_private.member_with_role(old.relationship_id,'wife');
  if wife is null or old.author_id is distinct from wife then return new; end if;
  a := bm_private.reminder_approval(old.relationship_id, old.id);
  if not bm_private.reminder_locked(o, a) then return new; end if;
  if j is null or (j - 'done') <> (o - 'done') or new.title is distinct from old.title
     or new.relationship_id <> old.relationship_id or new.author_id is distinct from old.author_id then
    raise exception 'This reminder is locked. Ask him to unlock it first.' using errcode='42501';
  end if;
  today := (now() at time zone bm_private.member_tz(old.relationship_id, wife))::date;
  for d in
    select jsonb_array_elements_text(case when jsonb_typeof(o->'done')='array' then o->'done' else '[]'::jsonb end)
    except
    select jsonb_array_elements_text(case when jsonb_typeof(j->'done')='array' then j->'done' else '[]'::jsonb end)
  loop
    if bm_private.valid_day(d) is not null and d::date >= today - 30 then
      raise exception 'Done is done: a locked reminder can’t be unticked.' using errcode='42501';
    end if;
  end loop;
  for d in
    select jsonb_array_elements_text(case when jsonb_typeof(j->'done')='array' then j->'done' else '[]'::jsonb end)
    except
    select jsonb_array_elements_text(case when jsonb_typeof(o->'done')='array' then o->'done' else '[]'::jsonb end)
  loop
    if bm_private.valid_day(d) is null or d::date < today - 1 or d::date > today + 1 then
      raise exception 'Only today can be ticked off.' using errcode='22023';
    end if;
  end loop;
  return new;
end $$;

-- uuid parser that never throws (bm_private.uuid_shaped already exists).
create function bm_private.valid_uuid(v text) returns uuid language sql immutable set search_path='' as $$
  select case when bm_private.uuid_shaped(lower(v)) then v::uuid else null end
$$;

create trigger bm_reminder_lock before update on public.bm_notes
  for each row when (old.body like '{%"daily-reminder"%') execute function bm_private.reminder_lock();
create trigger bm_reminder_award after update on public.bm_notes
  for each row when (new.body like '{%"daily-reminder"%') execute function bm_private.reminder_award();
create trigger bm_reminder_notes_notify after insert or update on public.bm_notes
  for each row when (new.body like '{%"daily-reminder"%' or new.body like '{%"reminder-approval"%'
    or new.body like '{%"husband-task"%' or new.body like '{%"wifely-favour"%' or new.body like '{%"favour-claim"%')
  execute function bm_private.reminder_notes_notify();

-- These note types are internal bookkeeping: no Diary activity rows (ticks would flood it).
create or replace function bm_private.note_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.bm_relationships where id = new.relationship_id and closed_at is not null) then return new; end if;
  if bm_private.note_type(new.body) in ('house-settings', 'house-rule', 'bug-report', 'bug-status', 'quote',
    'quote-reply', 'submission', 'penance-submission', 'penance-review', 'us-entry', 'scott-report',
    'daily-reminder', 'reminder-approval', 'husband-task', 'husband-task-done', 'wifely-favour',
    'favour-claim', 'favour-given') then
    return new;
  end if;
  perform bm_private.emit(new.relationship_id, case tg_op when 'INSERT' then 'note_created' else 'note_updated' end,
    'note', new.id, jsonb_build_object('title', new.title));
  return new;
end $$;

revoke all on function bm_private.note_json(text), bm_private.member_with_role(uuid,text), bm_private.member_tz(uuid,uuid),
  bm_private.valid_day(text), bm_private.reminder_approval(uuid,uuid), bm_private.reminder_locked(jsonb,jsonb),
  bm_private.reminder_on(jsonb,date), bm_private.reminders_open(uuid,uuid,date), bm_private.reminder_nudges(),
  bm_private.reminder_notes_notify(), bm_private.reminder_award(), bm_private.reminder_lock(), bm_private.valid_uuid(text)
  from public, anon, authenticated;

select cron.schedule('bm-reminder-nudges','*/5 * * * *','select bm_private.reminder_nudges()');
