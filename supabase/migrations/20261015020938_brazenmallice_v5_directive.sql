-- v5 directive (mobile app task 8b9d2b3919): points ledger adjustments, optional penance proof,
-- On Ice stops scheduling, new partner notification kinds, mutual logout on leave.

-- 1) POINTS LEDGER ---------------------------------------------------------------------------
alter table public.bm_points_ledger
  add column if not exists note text,
  add column if not exists idempotency_key text,
  add column if not exists authorized_by uuid references auth.users(id) on delete set null,
  add column if not exists source_ref uuid;

alter table public.bm_points_ledger
  drop constraint if exists bm_points_ledger_note_check;
alter table public.bm_points_ledger
  add constraint bm_points_ledger_note_check check (note is null or length(note) <= 300);

-- Backfill keys and who authorised each existing entry.
update public.bm_points_ledger l set
  idempotency_key = coalesce(l.idempotency_key, 'award:' || l.occurrence_id),
  authorized_by = coalesce(l.authorized_by, (select o.reviewed_by from public.bm_habit_occurrences o where o.id = l.occurrence_id))
where l.reason = 'habit_completed';
update public.bm_points_ledger l set
  idempotency_key = coalesce(l.idempotency_key, 'redeem:' || l.claim_id),
  authorized_by = coalesce(l.authorized_by, l.user_id)
where l.reason = 'reward_claimed';

create unique index if not exists bm_points_ledger_idempotency_key
  on public.bm_points_ledger (relationship_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists bm_points_ledger_authorized_by_idx on public.bm_points_ledger (authorized_by);

alter table public.bm_points_ledger drop constraint if exists bm_points_ledger_reason_check;
alter table public.bm_points_ledger drop constraint if exists bm_points_ledger_check;
alter table public.bm_points_ledger add constraint bm_points_ledger_reason_check
  check (reason = any (array['habit_completed', 'reward_claimed', 'bonus', 'penance_deduction', 'correction']));
alter table public.bm_points_ledger add constraint bm_points_ledger_check check (
  (reason = 'habit_completed' and amount >= 0 and occurrence_id is not null and claim_id is null)
  or (reason = 'reward_claimed' and amount < 0 and claim_id is not null and occurrence_id is null)
  or (reason = 'bonus' and amount > 0 and occurrence_id is null and claim_id is null)
  or (reason = 'penance_deduction' and amount < 0 and occurrence_id is null and claim_id is null)
  or (reason = 'correction' and amount <> 0 and occurrence_id is null and claim_id is null)
);

-- Existing award/redeem RPCs insert without a key: default it so every entry has one.
create or replace function bm_private.ledger_defaults()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.idempotency_key is null then
    new.idempotency_key := case
      when new.reason = 'habit_completed' then 'award:' || new.occurrence_id
      when new.reason = 'reward_claimed' then 'redeem:' || new.claim_id
      else null end;
  end if;
  if new.authorized_by is null then new.authorized_by := auth.uid(); end if;
  return new;
end $$;
drop trigger if exists bm_ledger_defaults on public.bm_points_ledger;
create trigger bm_ledger_defaults before insert on public.bm_points_ledger
  for each row execute function bm_private.ledger_defaults();

-- Entries are permanent. The only change allowed is auth.users ON DELETE SET NULL
-- (account deletion) blanking user_id / authorized_by.
create or replace function bm_private.ledger_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE'
    and (to_jsonb(new) - 'user_id' - 'authorized_by') = (to_jsonb(old) - 'user_id' - 'authorized_by')
    and (new.user_id is null or new.user_id = old.user_id)
    and (new.authorized_by is null or new.authorized_by = old.authorized_by) then
    return new;
  end if;
  raise exception 'Ledger entries are permanent' using errcode = '42501';
end $$;
drop trigger if exists bm_ledger_guard on public.bm_points_ledger;
create trigger bm_ledger_guard before update or delete on public.bm_points_ledger
  for each row execute function bm_private.ledger_guard();

create or replace function public.bm_points_adjust(
  relationship_id uuid, kind text, amount integer, note text, idempotency_key text, source_ref uuid default null)
returns public.bm_points_ledger
language plpgsql security definer set search_path = '' as $$
declare
  rid uuid := bm_points_adjust.relationship_id;
  r text;
  wife uuid;
  bal bigint;
  l public.bm_points_ledger;
  n text := nullif(trim(coalesce(bm_points_adjust.note, '')), '');
  k text := trim(coalesce(bm_points_adjust.idempotency_key, ''));
  heading text;
begin
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'husband');
  if length(k) not between 3 and 120 then raise exception 'A stable idempotency key is required' using errcode = '22023'; end if;
  select * into l from public.bm_points_ledger x where x.relationship_id = rid and x.idempotency_key = k;
  if found then
    if l.amount <> bm_points_adjust.amount then raise exception 'Key already used' using errcode = '22023'; end if;
    return l;
  end if;
  r := case bm_points_adjust.kind when 'bonus' then 'bonus' when 'penance' then 'penance_deduction'
       when 'correction' then 'correction' else null end;
  if r is null then raise exception 'Choose bonus, penance or correction' using errcode = '22023'; end if;
  if amount is null or amount = 0 or abs(amount) > 100000 then raise exception 'Choose an amount' using errcode = '22023'; end if;
  if r = 'bonus' and amount < 0 then raise exception 'A bonus adds points' using errcode = '22023'; end if;
  if r = 'penance_deduction' and amount > 0 then raise exception 'A penance deduction takes points away' using errcode = '22023'; end if;
  if r = 'correction' and n is null then raise exception 'Say why you are correcting the points' using errcode = '22023'; end if;
  if n is not null and length(n) > 300 then raise exception 'Keep the reason under 300 characters' using errcode = '22023'; end if;
  select m.user_id into wife from public.bm_members m where m.relationship_id = rid and m.role = 'wife';
  if wife is null then raise exception 'Your partner has not joined yet' using errcode = '22023'; end if;
  select coalesce(sum(x.amount), 0) into bal from public.bm_points_ledger x where x.relationship_id = rid and x.user_id = wife;
  if bal + amount < 0 then raise exception 'Not enough points' using errcode = '22023'; end if;
  insert into public.bm_points_ledger(relationship_id, user_id, amount, reason, note, idempotency_key, authorized_by, source_ref)
    values (rid, wife, amount, r, n, k, auth.uid(), bm_points_adjust.source_ref)
    returning * into l;
  perform bm_private.emit(rid, 'points_adjusted', 'points', coalesce(bm_points_adjust.source_ref, rid),
    jsonb_build_object('amount', amount, 'kind', r, 'note', n));
  heading := case r
    when 'bonus' then 'A bonus: +' || amount || ' points'
    when 'penance_deduction' then 'Penance: ' || amount || ' points'
    else 'Points corrected: ' || case when amount > 0 then '+' else '' end || amount end;
  perform bm_private.notify(rid, wife, 'points_adjusted', 'points', md5(rid::text || ':' || k)::uuid, heading);
  return l;
end $$;
revoke all on function public.bm_points_adjust(uuid, text, integer, text, text, uuid) from public, anon;
grant execute on function public.bm_points_adjust(uuid, text, integer, text, text, uuid) to authenticated;

-- 2) OPTIONAL PENANCE PROOF --------------------------------------------------------------------
create or replace function public.bm_complete_punishment(punishment_id uuid, proof_path text, proof_type text)
returns public.bm_punishment_completions
language plpgsql security definer set search_path = '' as $$
declare p public.bm_punishments; c public.bm_punishment_completions; rid uuid; mime text; husband uuid;
begin
  select relationship_id into rid from public.bm_punishments where id = punishment_id;
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid, 'wife');
  select * into p from public.bm_punishments where id = punishment_id;
  if p.assigned_to is distinct from auth.uid() then raise exception 'Not your assignment' using errcode = '42501'; end if;
  select * into c from public.bm_punishment_completions where bm_punishment_completions.punishment_id = bm_complete_punishment.punishment_id;
  if found then return c; end if;
  if not p.active then raise exception 'Punishment is inactive' using errcode = '22023'; end if;
  -- A photo or video is optional. When one is supplied it must be her own upload of the right type.
  if proof_path is not null or proof_type is not null then
    if proof_type is null or proof_type not in ('photo', 'video') then raise exception 'Choose photo or video proof' using errcode = '22023'; end if;
    if proof_path is null or left(proof_path, length(rid::text || '/' || p.id::text || '/')) <> rid::text || '/' || p.id::text || '/' then
      raise exception 'Invalid proof location' using errcode = '22023';
    end if;
    select o.metadata->>'mimetype' into mime from storage.objects o
      where o.bucket_id = 'bm-penance-proof' and o.name = bm_complete_punishment.proof_path and o.owner_id = auth.uid()::text;
    if not found then raise exception 'Upload the proof before completing' using errcode = '22023'; end if;
    if mime is null or mime not like (case proof_type when 'photo' then 'image/%' else 'video/%' end) then
      raise exception 'The proof file does not match the selected proof type' using errcode = '22023';
    end if;
  end if;
  insert into public.bm_punishment_completions(punishment_id, relationship_id, completed_by, proof_path, proof_type, proof_mime)
    values (p.id, rid, auth.uid(), bm_complete_punishment.proof_path, bm_complete_punishment.proof_type, mime) returning * into c;
  perform bm_private.emit(rid, 'punishment_completed', 'punishment', p.id,
    jsonb_build_object('title', p.title, 'proof_type', bm_complete_punishment.proof_type));
  select user_id into husband from public.bm_members where relationship_id = rid and role = 'husband';
  perform bm_private.notify_upsert(rid, husband, 'proof_submitted', 'punishment', p.id,
    case when bm_complete_punishment.proof_path is null then 'Penance paid: ' else 'Proof submitted for ' end || p.title, '');
  return c;
end $$;

-- 3) ON ICE STOPS SCHEDULING -------------------------------------------------------------------
create or replace function bm_private.habit_ice()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.active and not new.active then
    delete from public.bm_habit_occurrences o
      where o.habit_id = new.id and o.completed_at is null
        and (o.review_status is null or o.review_status = 'returned')
        and (o.due_at at time zone new.timezone)::date >= (now() at time zone new.timezone)::date
        and not exists (select 1 from public.bm_points_ledger l where l.occurrence_id = o.id);
  elsif not old.active and new.active then
    perform bm_private.materialize(new.id);
  end if;
  return new;
end $$;
drop trigger if exists bm_habit_ice on public.bm_habits;
create trigger bm_habit_ice after update of active on public.bm_habits
  for each row execute function bm_private.habit_ice();

-- One-off: clear the pre-scheduled open days of habits already on ice.
delete from public.bm_habit_occurrences o
  using public.bm_habits h
  where h.id = o.habit_id and not h.active and o.completed_at is null
    and (o.review_status is null or o.review_status = 'returned')
    and (o.due_at at time zone h.timezone)::date >= (now() at time zone h.timezone)::date
    and not exists (select 1 from public.bm_points_ledger l where l.occurrence_id = o.id);

-- 4) NEW NOTIFICATION KINDS ----------------------------------------------------------------------
create or replace function public.bm_notify_partner(note_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n public.bm_notes; kind text; recipient uuid; itype text; heading text;
begin
  select * into n from public.bm_notes where id = bm_notify_partner.note_id;
  if not found or auth.uid() is null or n.author_id is distinct from auth.uid() then
    raise exception 'Not authorized for this note' using errcode = '42501';
  end if;
  perform bm_private.lock_relationship(n.relationship_id);
  if bm_private.role_in(n.relationship_id) is null then raise exception 'Not authorized for this relationship' using errcode = '42501'; end if;
  kind := bm_private.note_type(n.body);
  if kind = 'partner-alert' then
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

-- Internal app records no longer crowd the activity feed (good-girl-level keeps emitting:
-- the app's live bar listens for it).
create or replace function bm_private.note_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.bm_relationships where id = new.relationship_id and closed_at is not null) then return new; end if;
  if bm_private.note_type(new.body) in ('house-settings', 'house-rule', 'bug-report', 'bug-status', 'quote',
    'quote-reply', 'submission', 'penance-submission', 'penance-review', 'us-entry', 'scott-report') then
    return new;
  end if;
  perform bm_private.emit(new.relationship_id, case tg_op when 'INSERT' then 'note_created' else 'note_updated' end,
    'note', new.id, jsonb_build_object('title', new.title));
  return new;
end $$;

-- 5) MUTUAL LOGOUT ---------------------------------------------------------------------------------
-- Members may join the private topic bm-rel:{relationship} (and live topics as before).
create or replace function bm_private.live_topic_allowed(topic text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare sid text;
begin
  if topic is null then return false; end if;
  if left(topic, 7) = 'bm-rel:' then
    sid := substr(topic, 8);
    return bm_private.uuid_shaped(sid) and bm_private.role_in(sid::uuid) is not null;
  end if;
  if left(topic, 8) <> 'bm-live:' then return false; end if;
  sid := substr(topic, 9);
  if not bm_private.uuid_shaped(sid) then return false; end if;
  return exists (select 1 from public.bm_live_sessions s where s.id = sid::uuid and s.status <> 'ended'
    and bm_private.role_in(s.relationship_id) is not null);
end $$;

create or replace function public.bm_leave_relationship()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare rid uuid; ids uuid[];
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  select relationship_id into rid from public.bm_members where user_id = auth.uid();
  if rid is null then return jsonb_build_object('left', true); end if;
  perform bm_private.lock_relationship(rid);
  select array_agg(user_id) into ids from public.bm_members where relationship_id = rid;
  perform bm_private.emit(rid, 'relationship_closed', 'relationship', rid);
  -- Tell both devices right away; they sign out and land on the login screen.
  perform realtime.send(jsonb_build_object('relationship_id', rid), 'space_dissolved', 'bm-rel:' || rid, true);
  update public.bm_relationships set closed_at = now() where id = rid;
  update public.bm_partner_codes set used_at = coalesce(used_at, now()) where relationship_id = rid;
  delete from public.bm_pregnancy_choices where relationship_id = rid;
  update public.bm_pregnancy_plans set closed_at = now() where relationship_id = rid and closed_at is null;
  delete from public.bm_members where relationship_id = rid;
  -- Revoke both partners' sessions (refresh tokens go with them).
  delete from auth.sessions where user_id = any (ids);
  return jsonb_build_object('left', true, 'shared_data_access', 'revoked_for_both', 'sessions', 'revoked_for_both',
    'points', 'retained_in_closed_relationship');
end $$;
