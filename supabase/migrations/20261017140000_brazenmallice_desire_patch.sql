-- Follow-ups from the mobile audit:
-- 1) bm_desire_patch(changes): atomic, server-side merge of individual Desire keys into the caller's own
--    bm_intimacy_profiles.desire_map. The app's writers (presence heartbeat, check-ins, free use, titles, the
--    Desire screen, Scott's edits) each re-read and re-wrote the whole map, so a save landing between another
--    writer's read and write was silently reverted. With this RPC a writer sends only the keys it changes:
--    {section: {key: value}} sets, {section: {key: null}} (or "" / []) removes; sections are ratings, custom,
--    answers and notes. Same row lock, same validation (bm_private.valid_desire_map) and same owner-only RLS as a
--    direct write: the function runs with the caller's privileges (security invoker).
-- 2) A house rule switched back on after she read its earlier alert raises that alert again (notify-partner
--    previously did nothing because the inbox row already existed).
-- 3) bm_notes joins the Realtime publication so the app can follow note-backed features (Good Girl level, house
--    rules, reminders, favours) live. Postgres-changes delivery still applies the members-only RLS.
-- Additive. Rollback (new migration): drop bm_desire_patch and bm_private.desire_merge, restore bm_notify_partner
-- from 20261017130000, and `alter publication supabase_realtime drop table public.bm_notes`.

-- 1) Desire patches ---------------------------------------------------------------------------------------
create function bm_private.desire_merge(m jsonb, changes jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare section record; entry record; sec jsonb;
  merged jsonb := case when jsonb_typeof(m) = 'object' then m else '{}'::jsonb end;
begin
  if changes is null or jsonb_typeof(changes) <> 'object' then
    raise exception 'Send changes as {section: {key: value or null}}' using errcode='22023';
  end if;
  for section in select key, value from jsonb_each(changes) loop
    if section.key not in ('ratings','custom','answers','notes') or jsonb_typeof(section.value) <> 'object' then
      raise exception 'Unknown Desire section %', section.key using errcode='22023';
    end if;
    sec := case when jsonb_typeof(merged->section.key) = 'object' then merged->section.key else '{}'::jsonb end;
    for entry in select key, value from jsonb_each(section.value) loop
      if jsonb_typeof(entry.value) = 'null'
         or (jsonb_typeof(entry.value) = 'string' and btrim(entry.value #>> '{}') = '')
         or (jsonb_typeof(entry.value) = 'array' and jsonb_array_length(entry.value) = 0) then
        sec := sec - entry.key;
      else
        sec := sec || jsonb_build_object(entry.key, entry.value);
      end if;
    end loop;
    merged := merged || jsonb_build_object(section.key, sec);
  end loop;
  return merged;
end $$;

create function public.bm_desire_patch(changes jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare uid uuid := auth.uid(); latest jsonb; merged jsonb;
begin
  if uid is null then raise exception 'Please sign in' using errcode='42501'; end if;
  -- Make sure my row exists, then hold it so concurrent patches (another device, the heartbeat) apply in turn.
  insert into public.bm_intimacy_profiles(user_id) values(uid) on conflict (user_id) do nothing;
  select p.desire_map into latest from public.bm_intimacy_profiles p where p.user_id = uid for update;
  if not found then raise exception 'Your profile is unavailable' using errcode='42501'; end if;
  merged := bm_private.desire_merge(latest, changes);
  if octet_length(merged::text) > 65536 then
    raise exception 'Your desire profile is full. Remove a few extras or notes, then save again.' using errcode='22023';
  end if;
  if not bm_private.valid_desire_map(merged) then
    raise exception 'Some of those answers can’t be saved. Check their length and try again.' using errcode='22023';
  end if;
  update public.bm_intimacy_profiles p set desire_map = merged where p.user_id = uid;
  return merged;
end $$;

-- 2) House rules switched back on ---------------------------------------------------------------------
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
  if itype = 'house_rule' and exists (select 1 from public.bm_notifications x where x.user_id = recipient and x.kind = 'partner_alert'
      and x.item_type = 'house_rule' and x.item_id = n.id and x.read_at is not null) then
    -- The app relays a rule each time it takes effect; once she has read the last alert, a rule switched
    -- back on is news again. An unread alert stays as it is, so retries never double up.
    perform bm_private.notify_upsert(n.relationship_id, recipient, 'partner_alert', itype, n.id, 'A house rule is back on', '');
  else
    perform bm_private.notify(n.relationship_id, recipient, 'partner_alert', itype, n.id, heading);
  end if;
  return jsonb_build_object('logged', true);
end $$;

-- 3) Realtime for note-backed features ----------------------------------------------------------------
alter publication supabase_realtime add table public.bm_notes;

-- Privileges: new functions default to PUBLIC execute, so set them explicitly. -----------------------------
revoke all on function bm_private.desire_merge(jsonb,jsonb) from public, anon, authenticated;

-- Pure merge used by bm_desire_patch, which runs with the caller's privileges.
grant execute on function bm_private.desire_merge(jsonb,jsonb) to authenticated;

revoke all on function public.bm_desire_patch(jsonb) from public, anon;

grant execute on function public.bm_desire_patch(jsonb) to authenticated;

revoke all on function public.bm_notify_partner(uuid) from public, anon;

grant execute on function public.bm_notify_partner(uuid) to authenticated;

notify pgrst, 'reload schema';
