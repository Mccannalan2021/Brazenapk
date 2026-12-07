-- Rebuild Part A Phase 4 (switch): couples move from bm_notes JSON to the real tables of 20261022130000.
--
-- Per couple, bm_relationships.engine_version decides who writes where:
--   1 (every couple today): the current app writes bm_notes; the mirror copies into the real tables. Direct writes
--     to the real tables are refused ("still on the current Scott.AI").
--   2 (after bm_engine_upgrade()): the new app writes the real tables directly, under the rules below; writing a
--     structured bm_notes row is refused ("Scott.AI was updated — reload"), so a stale old tab can't fork the data.
--     Plain love notes stay in bm_notes for everyone.
-- bm_engine_upgrade() snapshots the database, copies the couple's notes one final time, verifies every type for
-- that couple, then flips the version. It runs only for disposable test couples until the owner enables it after
-- the full review (bm_private.settings key 'engine_upgrade' = {"enabled": true}, set by a later migration).
--
-- Everything the backend did with note JSON is ported for switched couples: author-only edits, role rules, partner
-- alerts only through bm_register_partner_alert and immutable, Diary activity rows, reminder lock / duplicate
-- guard / payout / inbox / nudges, favour inbox items, notify-partner relays and partner emails. New server-side
-- checks the JSON could never have: favour claims check his balance and pending claims, pet purchases check her
-- paw coins and the shop price, reminder revisions are counted by the server.
-- Additive: no bm_notes row changes; v1 behaviour is unchanged (proved by the existing suites).
-- Rollback (new migration): set engine_version back to 1 for switched couples only after copying their new rows
-- back into bm_notes; then drop the triggers/functions below and restore bm_notify_partner (20261017140000),
-- bm_register_partner_alert (20261014163607), bm_email_prepare (20261014000000) and the email_deliveries FK.

-- ---------------------------------------------------------------------------------------------
-- 0) Lookups
-- ---------------------------------------------------------------------------------------------
create table bm_private.note_type_tables (
  note_type text primary key,
  table_name text not null unique,
  diary_activity boolean not null default false
);

insert into bm_private.note_type_tables(note_type, table_name, diary_activity) values
  ('partner-alert','bm_alerts',true), ('permission-request','bm_permission_requests',true),
  ('permission-answer','bm_permission_answers',true), ('permission-report','bm_permission_reports',true),
  ('submission','bm_task_submissions',false), ('penance-submission','bm_penance_submissions',false),
  ('penance-review','bm_penance_reviews',false), ('calendar-entry','bm_diary_days',true),
  ('experience','bm_experiences',true), ('experience-review','bm_experience_reviews',true),
  ('house-rule','bm_house_rules',false), ('house-settings','bm_house_settings',false),
  ('good-girl-level','bm_good_girl_levels',false), ('daily-reminder','bm_reminders',false),
  ('reminder-approval','bm_reminder_approvals',false), ('husband-task','bm_favour_tasks',false),
  ('husband-task-done','bm_favour_task_done',false), ('wifely-favour','bm_favours',false),
  ('favour-claim','bm_favour_claims',false), ('favour-given','bm_favour_given',false),
  ('pet-purchase','bm_pet_purchases',true), ('us-entry','bm_entries',false),
  ('scott-report','bm_scott_reports',false), ('quote','bm_questions',false),
  ('quote-reply','bm_question_replies',false), ('bug-report','bm_bug_reports',false),
  ('bug-status','bm_bug_status_events',false), ('position-unlock','bm_position_unlocks',true);

alter table bm_private.note_type_tables enable row level security;

revoke all on bm_private.note_type_tables from public, anon, authenticated;

create function bm_private.engine_of(rid uuid) returns smallint language sql stable security definer set search_path = '' as $$
  select r.engine_version from public.bm_relationships r where r.id = rid
$$;

-- One record by id, wherever it lives: the bm_notes row (current app) or its real table (switched couples).
-- data uses the JSON keys of the note format, so callers handle both the same way.
create function bm_private.record_json(rec uuid)
returns table(relationship_id uuid, author_id uuid, rtype text, data jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare m record; r record;
begin
  select n.relationship_id, n.author_id, bm_private.note_type(n.body) t, bm_private.note_json(n.body) j into r
    from public.bm_notes n where n.id = rec;
  if found then
    relationship_id := r.relationship_id; author_id := r.author_id; rtype := r.t; data := r.j;
    return next; return;
  end if;
  for m in select * from bm_private.note_type_tables loop
    execute format('select x.relationship_id, x.author_id, to_jsonb(x) j from public.%I x where x.id = $1', m.table_name)
      into r using rec;
    if r.relationship_id is not null then
      relationship_id := r.relationship_id; author_id := r.author_id; rtype := m.note_type;
      data := r.j || jsonb_build_object('type', m.note_type);
      if m.note_type = 'partner-alert' then
        data := (data - 'proof_path') || case when r.j->>'proof_path' is not null
          then jsonb_build_object('proof', jsonb_build_object('path', r.j->>'proof_path')) else '{}'::jsonb end;
      end if;
      return next; return;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 1) The switch
-- ---------------------------------------------------------------------------------------------
create table bm_private.engine_upgrades (
  relationship_id uuid primary key references public.bm_relationships(id),
  upgraded_by uuid,
  upgraded_at timestamptz not null default now(),
  snapshot_id bigint,
  report jsonb not null
);

alter table bm_private.engine_upgrades enable row level security;

revoke all on bm_private.engine_upgrades from public, anon, authenticated;

-- Real couples wait for the owner's go-ahead after the full review; disposable test couples may switch now.
create function bm_private.engine_upgrade_allowed(rid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select (s.value->>'enabled')::boolean from bm_private.settings s where s.key = 'engine_upgrade'), false)
    or not exists(select 1 from public.bm_members m join auth.users u on u.id = m.user_id
                  where m.relationship_id = rid
                    and not (u.email like 'delivered+bm-%@resend.dev' or u.email like '%@example.invalid'))
$$;

-- Per-type reconciliation for one couple.
create function bm_private.note_migration_report_for(rid uuid)
returns table(note_type text, notes bigint, copied bigint, unparsed bigint, ok boolean)
language plpgsql stable security definer set search_path = '' as $$
declare m record;
begin
  for m in select * from bm_private.note_type_tables order by note_type loop
    note_type := m.note_type;
    select count(*) into notes from public.bm_notes n where n.relationship_id = rid and bm_private.note_type(n.body) = m.note_type;
    execute format('select count(*) from public.%I x where x.relationship_id = $1 and exists(select 1 from public.bm_notes n where n.id = x.id)', m.table_name)
      into copied using rid;
    select count(*) into unparsed from bm_private.notes_unparsed u where u.relationship_id = rid and u.note_type = m.note_type;
    ok := notes = copied + unparsed;
    return next;
  end loop;
end $$;

create function public.bm_engine_status() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('engine_version', r.engine_version, 'can_upgrade', r.engine_version = 1 and bm_private.engine_upgrade_allowed(r.id),
    'upgraded_at', (select u.upgraded_at from bm_private.engine_upgrades u where u.relationship_id = r.id))
  from public.bm_members m join public.bm_relationships r on r.id = m.relationship_id
  where m.user_id = auth.uid() and bm_private.role_in(r.id) is not null
$$;

create function public.bm_engine_upgrade() returns jsonb language plpgsql security definer set search_path = '' as $$
declare rid uuid; n public.bm_notes; snap jsonb; rep jsonb; bad text;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  if rid is null or bm_private.role_in(rid) is null then raise exception 'Please set up a relationship' using errcode = '42501'; end if;
  perform bm_private.lock_relationship(rid);
  if bm_private.engine_of(rid) = 2 then
    return (select u.report from bm_private.engine_upgrades u where u.relationship_id = rid);
  end if;
  if not bm_private.engine_upgrade_allowed(rid) then
    raise exception 'Your couple moves to the new Scott.AI after the final review.' using errcode = '22023';
  end if;
  snap := bm_private.take_snapshot('couple ' || rid || ' before switch');
  for n in select * from public.bm_notes x where x.relationship_id = rid and left(x.body, 1) = '{' order by x.created_at, x.id loop
    perform bm_private.sync_note_safe(n);
  end loop;
  select string_agg(format('%s %s/%s/%s', r.note_type, r.notes, r.copied, r.unparsed), '; ') into bad
    from bm_private.note_migration_report_for(rid) r where not r.ok;
  if bad is not null then raise exception 'Your data didn''t copy cleanly (%). Nothing changed.', bad using errcode = '22023'; end if;
  select jsonb_object_agg(r.note_type, jsonb_build_object('notes', r.notes, 'copied', r.copied, 'unparsed', r.unparsed))
    into rep from bm_private.note_migration_report_for(rid) r where r.notes > 0;
  rep := jsonb_build_object('snapshot_id', snap->'id', 'types', coalesce(rep, '{}'::jsonb), 'upgraded_at', now());
  update public.bm_relationships set engine_version = 2 where id = rid;
  insert into bm_private.engine_upgrades(relationship_id, upgraded_by, snapshot_id, report) values (rid, auth.uid(), (snap->>'id')::bigint, rep);
  perform bm_private.emit(rid, 'engine_upgraded', 'relationship', rid, jsonb_build_object('engine_version', 2));
  return rep;
end $$;

-- New couples created from now on start empty, so a test couple switches with nothing to copy; real couples
-- follow the same gate.

-- ---------------------------------------------------------------------------------------------
-- 2) The fence: switched couples no longer write structured bm_notes; the mirror only copies the current app.
-- ---------------------------------------------------------------------------------------------
create function bm_private.note_fence() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if bm_private.note_type(new.body) is null and (tg_op = 'INSERT' or bm_private.note_type(old.body) is null) then return new; end if;
  if coalesce(bm_private.engine_of(new.relationship_id), 1) <> 2 then return new; end if;
  -- Auth's account-deletion cleanup only blanks the author.
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'author_id') = (to_jsonb(old) - 'author_id') then return new; end if;
  raise exception 'Scott.AI was updated — reload the app to keep going.' using errcode = '22023';
end $$;

create trigger bm_note_fence before insert or update on public.bm_notes
  for each row execute function bm_private.note_fence();

-- The copy marks itself so the real tables' rules and events stay out of its way.
create or replace function bm_private.sync_note_safe(n public.bm_notes) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('bm.syncing', 'on', true);
  perform bm_private.sync_note(n);
  perform set_config('bm.syncing', 'off', true);
exception when others then
  perform set_config('bm.syncing', 'off', true);
  insert into bm_private.notes_unparsed(note_id, relationship_id, note_type, reason)
  values (n.id, n.relationship_id, coalesce(bm_private.note_type(n.body), '?'), left('copy failed: ' || sqlerrm, 300))
  on conflict (note_id) do update set reason = excluded.reason, recorded_at = now();
end $$;

create or replace function bm_private.note_sync() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(bm_private.engine_of(new.relationship_id), 1) = 1 then perform bm_private.sync_note_safe(new); end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 3) Writing the real tables (switched couples)
-- ---------------------------------------------------------------------------------------------
create function bm_private.need(cond boolean, msg text) returns void language plpgsql immutable set search_path = '' as $$
begin if cond is not true then raise exception '%', msg using errcode = '22023'; end if; end $$;

create function bm_private.may(cond boolean, msg text) returns void language plpgsql immutable set search_path = '' as $$
begin if cond is not true then raise exception '%', msg using errcode = '42501'; end if; end $$;

-- The wife's paw coins: points converted (her pet_shop ledger rows) minus the first purchase of each item.
create function bm_private.paw_coins(rid uuid, wife uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select greatest(0,
    coalesce((select sum(-l.amount) from public.bm_points_ledger l where l.relationship_id = rid and l.reason = 'pet_shop'
              and (l.user_id = wife or l.user_id is null)), 0)
    - coalesce((select sum(p.cost) from (select distinct on (x.item) x.item, x.cost from public.bm_pet_purchases x
              where x.relationship_id = rid and x.author_id = wife order by x.item, x.created_at) p), 0))
$$;

create function bm_private.pet_price(item text) returns integer language sql immutable set search_path = '' as $$
  select (('{"bow":0,"tophat":40,"crown":150,"cap":20,"sunhat":30,"grad":45,"helmet":60,"flower":15,"shades":0,"specs":15,
    "goggles":35,"mask":50,"cigarette":0,"lollipop":10,"rose":25,"bone":10,"pacifier":20,"dress":60,"bikini":70,"swimsuit":50,
    "tie":45,"coat":90,"kimono":80,"chains":75,"pearls":55,"martini":25,"wine":25,"champagne":60,"balloon":10,"cash":120,
    "whip":40,"heart":15,"pony":0,"unicorn":120,"pig":30,"cow":40,"camel":60,"zebra":70,"elephant":110,"giraffe":100,
    "bison":90,"deer":80,"turtle":35,"croc":130,"shark":160,"whale":200,"trex":250,"dragon":300}'::jsonb) ->> item)::integer
$$;

-- His favour points: what he earned on her tasks (capped at each task's points) minus his claims.
create function bm_private.favour_balance(rid uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(least(coalesce(d.points, 0), coalesce(t.points, 0))) from public.bm_favour_task_done d
      join public.bm_favour_tasks t on t.id = d.task_id and t.relationship_id = rid and t.author_id = bm_private.member_with_role(rid, 'wife')
      where d.relationship_id = rid and d.author_id = bm_private.member_with_role(rid, 'husband')), 0)
    - coalesce((select sum(c.cost) from public.bm_favour_claims c
      where c.relationship_id = rid and c.author_id = bm_private.member_with_role(rid, 'husband')), 0)
$$;

create function bm_private.rid_photo(rid uuid, path text) returns boolean language sql immutable set search_path = '' as $$
  select path is null or (length(path) <= 300 and left(path, 37) = rid::text || '/')
$$;

-- Reminder rows in the note format, so the duplicate and schedule helpers serve both.
create function bm_private.rem_json(r jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('title', r->>'title', 'time', coalesce(r->>'time', ''), 'repeat', r->>'repeat',
    'date', r->>'start_date', 'status', r->>'status')
$$;

create function bm_private.reminder_approval_v2(rid uuid, reminder uuid) returns public.bm_reminder_approvals
language sql stable security definer set search_path = '' as $$
  select a.* from public.bm_reminder_approvals a
  where a.relationship_id = rid and a.reminder_id = reminder and a.author_id = bm_private.member_with_role(rid, 'husband')
  order by a.updated_at desc limit 1
$$;

create function bm_private.reminder_locked_v2(r public.bm_reminders) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select a.status = 'approved' and a.rev = r.rev from bm_private.reminder_approval_v2(r.relationship_id, r.id) a), false)
$$;

-- Table-specific rules. r = the new row as JSON, o = the old row (updates), role = caller's role.
create function bm_private.record_rules(tbl text, op text, r jsonb, o jsonb, role text) returns void
language plpgsql stable security definer set search_path = '' as $$
declare rid uuid := (r->>'relationship_id')::uuid; me uuid := auth.uid(); x record; rem public.bm_reminders; t text; today date;
begin
  today := (now() at time zone bm_private.member_tz(rid, me))::date;
  case tbl
  when 'bm_alerts' then
    -- Only bm_register_partner_alert, which checks the event, message and proof, may create one.
    perform bm_private.may(current_setting('bm.trusted_alert', true) = r->>'id', 'Share alerts from the Notify partner screen.');
  when 'bm_permission_requests' then
    perform bm_private.need(r->>'act' in ('touch','orgasm','both'), 'Choose what you are asking for.');
    perform bm_private.need(length(coalesce(r->>'message','')) <= 600, 'Keep it under 600 characters.');
  when 'bm_permission_answers' then
    select q.author_id into x from public.bm_permission_requests q where q.id = (r->>'request_id')::uuid and q.relationship_id = rid;
    perform bm_private.need(found, 'That request is gone.');
    perform bm_private.may(x.author_id is distinct from me, 'You can''t answer your own request.');
    perform bm_private.need(r->>'decision' in ('approved','denied'), 'Choose yes or not now.');
    perform bm_private.need(length(coalesce(r->>'note','')) <= 600 and length(coalesce(r->>'spot_other','')) <= 80, 'That''s too long.');
  when 'bm_permission_reports' then
    perform bm_private.may(role = 'husband', 'Only he reports back.');
    perform bm_private.need(exists(select 1 from public.bm_permission_requests q where q.id = (r->>'request_id')::uuid
      and q.relationship_id = rid and q.author_id = me and q.act <> 'touch')
      and exists(select 1 from public.bm_permission_answers a where a.request_id = (r->>'request_id')::uuid and a.decision = 'approved'),
      'Report only on your own approved request.');
    perform bm_private.need(r->>'spot' in ('inside','mouth','face','chest','tummy','back','bum','thighs','feet','tissue','his_choice','other'), 'Say where you finished.');
    perform bm_private.need(length(btrim(coalesce(r->>'description',''))) between 1 and 600, 'Describe it (up to 600 characters).');
    perform bm_private.need(r->>'proof_path' is null or left(r->>'proof_path', length(rid::text||'/'||me::text||'/'||(r->>'id')||'/photo.'))
      = rid::text||'/'||me::text||'/'||(r->>'id')||'/photo.', 'Invalid proof location.');
  when 'bm_task_submissions' then
    perform bm_private.may(role = 'wife', 'Only she submits her tasks.');
    perform bm_private.need(exists(select 1 from public.bm_habit_occurrences oc where oc.id = (r->>'occurrence_id')::uuid
      and oc.relationship_id = rid and oc.assigned_to = me), 'That task isn''t yours.');
    perform bm_private.need(length(coalesce(r->>'text','')) <= 600 and bm_private.rid_photo(rid, r->>'photo'), 'Keep it under 600 characters.');
  when 'bm_penance_submissions' then
    perform bm_private.may(role = 'wife', 'Only she pays her penance.');
    perform bm_private.need(exists(select 1 from public.bm_punishments p where p.id = (r->>'punishment_id')::uuid
      and p.relationship_id = rid and p.assigned_to = me), 'That penance isn''t yours.');
    perform bm_private.need(length(coalesce(r->>'text','')) <= 600 and bm_private.rid_photo(rid, r->>'photo'), 'Keep it under 600 characters.');
  when 'bm_penance_reviews' then
    perform bm_private.may(role = 'husband', 'Only he gives the verdict.');
    perform bm_private.need(exists(select 1 from public.bm_punishments p where p.id = (r->>'punishment_id')::uuid and p.relationship_id = rid), 'That penance is gone.');
    perform bm_private.need(r->>'verdict' in ('accepted','revise'), 'Accept it or send it back.');
    perform bm_private.need(r->>'verdict' = 'accepted' or length(btrim(coalesce(r->>'feedback',''))) > 0, 'Tell her what she still owes you.');
    perform bm_private.need(length(coalesce(r->>'feedback','')) <= 2000, 'Keep it under 2000 characters.');
  when 'bm_diary_days' then
    perform bm_private.need(r->>'day' is not null and (r->>'day')::date <= today + 1, 'Pick a day that has happened.');
    perform bm_private.need(not exists(select 1 from public.bm_diary_days d where d.relationship_id = rid and d.author_id = me
      and d.day = (r->>'day')::date and d.id <> (r->>'id')::uuid), 'You already wrote that day — open it to add more.');
    perform bm_private.need(r->>'period' in ('Not shared','No period','Period started','Light flow','Medium flow','Heavy flow','Spotting','Period ended'), 'Choose a period option.');
    perform bm_private.need(coalesce((r->>'stress')::int, 1) between 1 and 10 and coalesce((r->>'loved')::int, 1) between 1 and 10, 'Use 1 to 10.');
    perform bm_private.need(greatest(length(coalesce(r->>'positions','')), length(coalesce(r->>'toys','')), length(coalesce(r->>'acts','')),
      length(coalesce(r->>'orgasm','')), length(coalesce(r->>'liked','')), length(coalesce(r->>'disliked','')), length(coalesce(r->>'notes',''))) <= 2000,
      'Keep each part under 2000 characters.');
    perform bm_private.need(btrim(concat(r->>'positions', r->>'toys', r->>'acts', r->>'orgasm', r->>'liked', r->>'disliked', r->>'notes')) <> ''
      or r->>'stress' is not null or r->>'loved' is not null or r->>'period' <> 'Not shared' or r->>'photo' is not null, 'Write something about your day first.');
    perform bm_private.need(bm_private.rid_photo(rid, r->>'photo'), 'Invalid photo.');
  when 'bm_experiences' then
    perform bm_private.need(length(btrim(coalesce(r->>'note_title',''))) between 1 and 160, 'Name the experience.');
    perform bm_private.need(r->>'category' in ('Positions','Toys','Acts','Places','Connection','Other')
      and r->>'status' in ('Want to try','Tried','Try again','Not for us'), 'Choose a category and status.');
    perform bm_private.need(coalesce(r->>'date_text','') = '' or bm_private.valid_day(r->>'date_text') is not null, 'Use a real date.');
    perform bm_private.need(length(coalesce(r->>'notes','')) <= 5000 and bm_private.rid_photo(rid, r->>'photo'), 'Keep the notes under 5000 characters.');
  when 'bm_experience_reviews' then
    perform bm_private.need(exists(select 1 from public.bm_experiences e where e.id = (r->>'entry_id')::uuid and e.relationship_id = rid), 'That experience is gone.');
    perform bm_private.need(not exists(select 1 from public.bm_experience_reviews v where v.entry_id = (r->>'entry_id')::uuid
      and v.author_id = me and v.id <> (r->>'id')::uuid), 'You already gave feedback — edit it instead.');
    perform bm_private.need(length(coalesce(r->>'feeling','')) <= 60 and length(coalesce(r->>'notes','')) <= 2000, 'That''s too long.');
  when 'bm_house_rules' then
    perform bm_private.may(role = 'husband', 'House rules are his to set.');
    perform bm_private.need(length(btrim(coalesce(r->>'title',''))) between 1 and 120 and length(coalesce(r->>'body','')) <= 1000
      and length(coalesce(r->>'category','')) <= 40 and r->>'status' in ('draft','active','archived'), 'Give the rule a title (up to 120 characters).');
  when 'bm_house_settings' then
    perform bm_private.may(role = 'husband', 'The house economy is his to set.');
    perform bm_private.need(coalesce(jsonb_typeof(r->'multipliers'),'object') in ('object','null') and coalesce(jsonb_typeof(r->'penance_tiers'),'array') in ('array','null')
      and coalesce(jsonb_typeof(r->'reward_streams'),'object') in ('object','null') and coalesce(jsonb_typeof(r->'penance_overrides'),'object') in ('object','null')
      and coalesce(jsonb_typeof(r->'task_difficulty'),'object') in ('object','null') and coalesce(jsonb_typeof(r->'removed_ids'),'array') in ('array','null')
      and pg_column_size(r) <= 200000, 'Those settings aren''t valid.');
  when 'bm_good_girl_levels' then
    perform bm_private.may(role = 'husband', 'Her level is his to set.');
    perform bm_private.need((r->>'level')::numeric between 0 and 100, 'Use 0 to 100.');
  when 'bm_reminders' then
    perform bm_private.need(length(btrim(coalesce(r->>'title',''))) between 1 and 120 and length(coalesce(r->>'details','')) <= 600, 'Give it a title (up to 120 characters).');
    perform bm_private.need(coalesce(r->>'time','') = '' or r->>'time' ~ '^([01]\d|2[0-3]):[0-5]\d$', 'Use a time like 21:30.');
    perform bm_private.need(r->>'repeat' in ('daily','weekdays','weekends','once') and r->>'status' in ('active','archived') and r->>'start_date' is not null, 'Choose when it repeats.');
    perform bm_private.need((r->>'link' is null or (left(r->>'link',1) = '/' and length(r->>'link') <= 120)) and length(coalesce(r->>'auto','')) <= 80, 'Invalid link.');
    if op = 'UPDATE' and role = 'wife' and o->>'author_id' = me::text then
      select * into rem from public.bm_reminders where id = (o->>'id')::uuid;
      perform bm_private.may(not bm_private.reminder_locked_v2(rem), 'This reminder is locked. Ask him to unlock it first.');
    end if;
    if r->>'status' = 'active' and (op = 'INSERT' or bm_private.rem_json(o) is distinct from bm_private.rem_json(r)) then
      select y.title into t from public.bm_reminders y where y.relationship_id = rid and y.author_id = me and y.id <> (r->>'id')::uuid
        and y.status = 'active' and bm_private.reminder_same(bm_private.rem_json(to_jsonb(y)), bm_private.rem_json(r))
        and bm_private.reminder_overlap(bm_private.rem_json(to_jsonb(y)), bm_private.rem_json(r)) limit 1;
      perform bm_private.need(t is null, format('You already have “%s” for that time of day. Change that one instead.', left(t, 80)));
    end if;
  when 'bm_reminder_approvals' then
    perform bm_private.may(role = 'husband', 'Only he approves her reminders.');
    perform bm_private.need(exists(select 1 from public.bm_reminders y where y.id = (r->>'reminder_id')::uuid and y.relationship_id = rid
      and y.author_id = bm_private.member_with_role(rid, 'wife')), 'That reminder is gone.');
    perform bm_private.need(r->>'status' in ('approved','declined','unlocked') and coalesce((r->>'points')::int, 0) between 0 and 500
      and length(coalesce(r->>'note','')) <= 300, 'Choose approve, decline or unlock (0-500 points).');
  when 'bm_favour_tasks' then
    perform bm_private.may(role = 'wife', 'Only she sets his tasks.');
    perform bm_private.need(length(btrim(coalesce(r->>'title',''))) between 1 and 120 and length(coalesce(r->>'details','')) <= 600
      and coalesce((r->>'points')::int, -1) between 0 and 500, 'Give it a title and 0-500 points.');
    perform bm_private.need(coalesce(r->>'time','') = '' or r->>'time' ~ '^([01]\d|2[0-3]):[0-5]\d$', 'Use a time like 21:30.');
    perform bm_private.need(r->>'repeat' in ('daily','weekdays','weekends','once') and r->>'status' in ('active','archived') and r->>'start_date' is not null, 'Choose when it repeats.');
  when 'bm_favour_task_done' then
    perform bm_private.may(role = 'husband', 'Only he marks his tasks done.');
    select * into x from public.bm_favour_tasks f where f.id = (r->>'task_id')::uuid and f.relationship_id = rid and f.author_id = bm_private.member_with_role(rid, 'wife');
    perform bm_private.need(found and x.status = 'active', 'She took that task off your list.');
    perform bm_private.need((r->>'day')::date between today - 1 and today + 1, 'Only today can be marked done.');
  when 'bm_favours' then
    perform bm_private.may(role = 'wife', 'Only she offers wifely favours.');
    perform bm_private.need(length(btrim(coalesce(r->>'title',''))) between 1 and 120 and length(coalesce(r->>'details','')) <= 600
      and coalesce((r->>'cost')::int, 0) between 1 and 5000 and r->>'status' in ('active','archived'), 'Name the favour and set 1-5000 points.');
  when 'bm_favour_claims' then
    perform bm_private.may(role = 'husband', 'Only he claims wifely favours.');
    select * into x from public.bm_favours f where f.id = (r->>'favour_id')::uuid and f.relationship_id = rid and f.author_id = bm_private.member_with_role(rid, 'wife');
    perform bm_private.need(found and x.status = 'active', 'She’s taken this favour off the menu.');
    perform bm_private.need(not exists(select 1 from public.bm_favour_claims c where c.favour_id = x.id
      and not exists(select 1 from public.bm_favour_given g where g.claim_id = c.id)), 'You’ve already claimed this one — it’s pending until she gives it.');
    perform bm_private.need(bm_private.favour_balance(rid) >= x.cost, 'You need more points for this one.');
  when 'bm_favour_given' then
    perform bm_private.may(role = 'wife', 'Only she gives his favours.');
    perform bm_private.need(exists(select 1 from public.bm_favour_claims c where c.id = (r->>'claim_id')::uuid and c.relationship_id = rid), 'That claim is gone.');
  when 'bm_pet_purchases' then
    perform bm_private.may(role = 'wife', 'The wardrobe is hers.');
    perform bm_private.need(coalesce(bm_private.pet_price(r->>'item'), 0) > 0, 'That item isn''t for sale.');
    perform bm_private.need(not exists(select 1 from public.bm_pet_purchases p where p.relationship_id = rid and p.author_id = me and p.item = r->>'item'), 'Already in the wardrobe.');
    perform bm_private.need(bm_private.paw_coins(rid, me) >= bm_private.pet_price(r->>'item'), 'Not enough paw coins yet. Convert some points first.');
  when 'bm_entries' then
    perform bm_private.need(r->>'category' = 'Goal' or (role = 'husband' and r->>'category' in ('Reflection','Family thoughts','Readiness','Priorities'))
      or (role = 'wife' and r->>'category' in ('Reflection','Emotional check-in','Desire','Journal response')), 'Choose what kind of entry this is.');
    perform bm_private.need(length(btrim(coalesce(r->>'text',''))) between 1 and 2000 and bm_private.rid_photo(rid, r->>'photo'), 'Write something (up to 2000 characters).');
  when 'bm_scott_reports' then
    perform bm_private.may(role = 'husband', 'Only he asks Scott for the synthesis.');
    perform bm_private.need(length(btrim(coalesce(r->>'report',''))) between 1 and 15000 and coalesce((r->>'entry_count')::int, -1) >= 0, 'The report is empty.');
  when 'bm_questions' then
    perform bm_private.need(length(btrim(coalesce(r->>'excerpt',''))) between 1 and 600 and length(btrim(coalesce(r->>'question',''))) between 1 and 600, 'Ask your question (up to 600 characters).');
    perform bm_private.need(coalesce(r->>'where_path','') = '' or (r->>'where_path' ~ '^/[\w\-/()\[\]]*$' and length(r->>'where_path') <= 120), 'Invalid screen.');
  when 'bm_question_replies' then
    perform bm_private.need(exists(select 1 from public.bm_questions q where q.id = (r->>'quote_id')::uuid and q.relationship_id = rid), 'That question is gone.');
    perform bm_private.need(length(btrim(coalesce(r->>'body',''))) between 1 and 600, 'Write your answer (up to 600 characters).');
  when 'bm_bug_reports' then
    perform bm_private.need(r->>'kind' in ('bug','feature') and length(btrim(coalesce(r->>'title',''))) between 1 and 120
      and length(coalesce(r->>'details','')) <= 4000 and r->>'severity' in ('annoying','broken','blocking'), 'Give it a title (up to 120 characters).');
    perform bm_private.need(coalesce(jsonb_typeof(r->'diagnostics'),'object') in ('object','null') and pg_column_size(r->'diagnostics') <= 40000, 'Diagnostics are too large.');
  when 'bm_bug_status_events' then
    perform bm_private.need(exists(select 1 from public.bm_bug_reports b where b.id = (r->>'report_id')::uuid and b.relationship_id = rid)
      and r->>'status' in ('open','in_progress','fixed'), 'That bug is gone.');
  when 'bm_position_unlocks' then
    perform bm_private.need(exists(select 1 from public.bm_positions p where p.id = (r->>'position_id')::uuid
      and (p.relationship_id is null or p.relationship_id = rid)), 'That position is gone.');
  else
    raise exception 'Not writable' using errcode = '42501';
  end case;
end $$;

-- Shared guard for every writable real table (before insert or update).
create function bm_private.record_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare role text; r jsonb; o jsonb;
begin
  if current_setting('bm.syncing', true) = 'on' then return new; end if;
  -- Auth's account-deletion cleanup blanks the author of an already-gone account; nothing else changes.
  if tg_op = 'UPDATE' and new.author_id is null and old.author_id is not null
     and not exists(select 1 from auth.users u where u.id = old.author_id)
     and (to_jsonb(new) - 'author_id') = (to_jsonb(old) - 'author_id') then return new; end if;
  perform bm_private.lock_relationship(new.relationship_id);
  role := bm_private.role_in(new.relationship_id);
  if auth.uid() is null or role is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if bm_private.engine_of(new.relationship_id) <> 2 then
    raise exception 'Your couple is still on the current Scott.AI.' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' then
    new.author_id := auth.uid(); new.created_at := now();
    if tg_table_name = 'bm_reminders' then new.rev := 0; end if;
    if tg_table_name = 'bm_bug_reports' then new.reporter_role := role; new.logged_at := coalesce(new.logged_at, now()::text); end if;
    if tg_table_name = 'bm_bug_status_events' then new.by_role := role; end if;
    if tg_table_name = 'bm_favour_task_done' then
      new.points := (select t.points from public.bm_favour_tasks t where t.id = new.task_id);
    end if;
    if tg_table_name = 'bm_favour_claims' then
      select f.cost, f.title into new.cost, new.title from public.bm_favours f where f.id = new.favour_id;
    end if;
    if tg_table_name = 'bm_pet_purchases' then new.cost := bm_private.pet_price(new.item); end if;
  else
    if old.author_id is distinct from auth.uid() then raise exception 'Only the author can change this' using errcode = '42501'; end if;
    if (new.id, new.relationship_id, new.author_id, new.created_at) is distinct from (old.id, old.relationship_id, old.author_id, old.created_at) then
      raise exception 'This record''s identity can''t change' using errcode = '42501';
    end if;
    if tg_table_name in ('bm_alerts','bm_permission_requests','bm_permission_answers','bm_permission_reports','bm_penance_reviews',
        'bm_favour_task_done','bm_favour_claims','bm_favour_given','bm_pet_purchases','bm_scott_reports','bm_question_replies',
        'bm_bug_status_events','bm_position_unlocks') then
      raise exception 'This can''t be changed once it''s sent.' using errcode = '42501';
    end if;
    if tg_table_name = 'bm_reminders' then
      new.rev := old.rev + case when bm_private.rem_json(to_jsonb(new)) is distinct from bm_private.rem_json(to_jsonb(old))
        or (new.details, new.auto, new.link) is distinct from (old.details, old.auto, old.link) then 1 else 0 end;
    end if;
    if tg_table_name = 'bm_bug_reports' then new.reporter_role := old.reporter_role; end if;
  end if;
  new.updated_at := now();
  r := to_jsonb(new); o := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  perform bm_private.record_rules(tg_table_name, tg_op, r, o, role);
  return new;
end $$;

-- Ticked reminder days (switched couples): only the reminder's author; her locked days are permanent.
create function bm_private.completion_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare rem public.bm_reminders; d date; today date;
begin
  if current_setting('bm.syncing', true) = 'on' then return coalesce(new, old); end if;
  select * into rem from public.bm_reminders where id = coalesce(new.reminder_id, old.reminder_id);
  if not found then raise exception 'That reminder is gone.' using errcode = '22023'; end if;
  perform bm_private.lock_relationship(rem.relationship_id);
  if bm_private.engine_of(rem.relationship_id) <> 2 then raise exception 'Your couple is still on the current Scott.AI.' using errcode = '22023'; end if;
  if rem.author_id is distinct from auth.uid() or bm_private.role_in(rem.relationship_id) is null then
    raise exception 'Only you can tick your own reminders.' using errcode = '42501';
  end if;
  today := (now() at time zone bm_private.member_tz(rem.relationship_id, rem.author_id))::date;
  d := coalesce(new.day, old.day);
  if tg_op = 'DELETE' then
    if bm_private.reminder_locked_v2(rem) and d >= today - 30 then
      raise exception 'Done is done: a locked reminder can’t be unticked.' using errcode = '42501';
    end if;
    return old;
  end if;
  if bm_private.reminder_locked_v2(rem) and (d < today - 1 or d > today + 1) then
    raise exception 'Only today can be ticked off.' using errcode = '22023';
  end if;
  new.relationship_id := rem.relationship_id; new.created_at := now();
  return new;
end $$;

create trigger bm_completion_guard before insert or delete on public.bm_reminder_completions
  for each row execute function bm_private.completion_guard();

do $$ declare t text; begin
  for t in select table_name from bm_private.note_type_tables loop
    execute format('create trigger bm_record_guard before insert or update on public.%I for each row execute function bm_private.record_guard()', t);
    if t <> 'bm_alerts' then
      execute format('grant insert, update on public.%I to authenticated', t);
      execute format('create policy author_insert on public.%I for insert to authenticated with check (author_id = (select auth.uid()) and bm_private.role_in(relationship_id) is not null)', t);
      execute format('create policy author_update on public.%I for update to authenticated using (author_id = (select auth.uid()) and bm_private.role_in(relationship_id) is not null) with check (author_id = (select auth.uid()) and bm_private.role_in(relationship_id) is not null)', t);
    end if;
  end loop;
end $$;

grant insert, delete on public.bm_reminder_completions to authenticated;

create policy author_insert on public.bm_reminder_completions for insert to authenticated with check (bm_private.role_in(relationship_id) is not null);

create policy author_delete on public.bm_reminder_completions for delete to authenticated using (bm_private.role_in(relationship_id) is not null);

-- No duplicates where the app relied on deterministic ids or lookups.
create unique index bm_favour_task_done_once on public.bm_favour_task_done(task_id, day);

create unique index bm_favour_given_once on public.bm_favour_given(claim_id);

create unique index bm_position_unlocks_once on public.bm_position_unlocks(relationship_id, position_id);

create unique index bm_diary_days_once on public.bm_diary_days(relationship_id, author_id, day) where author_id is not null;

create unique index bm_experience_reviews_once on public.bm_experience_reviews(entry_id, author_id) where author_id is not null;

create unique index bm_permission_answers_once on public.bm_permission_answers(request_id);

create unique index bm_permission_reports_once on public.bm_permission_reports(request_id);

create unique index bm_pet_purchases_once on public.bm_pet_purchases(relationship_id, author_id, item) where author_id is not null;

create index on public.bm_reminder_approvals(reminder_id, updated_at desc);

create index on public.bm_favour_claims(favour_id);

create index on public.bm_task_submissions(occurrence_id);

create index on public.bm_penance_submissions(punishment_id);

create index on public.bm_penance_reviews(punishment_id);

-- ---------------------------------------------------------------------------------------------
-- 4) What used to happen around notes, for switched couples
-- ---------------------------------------------------------------------------------------------
create function bm_private.record_events() returns trigger language plpgsql security definer set search_path = '' as $$
declare rid uuid := new.relationship_id; husband uuid; wife uuid; ttl text; t text;
begin
  if current_setting('bm.syncing', true) = 'on' or bm_private.engine_of(rid) <> 2 then return null; end if;
  husband := bm_private.member_with_role(rid, 'husband'); wife := bm_private.member_with_role(rid, 'wife');
  -- Diary rows, as for the same notes before.
  if exists(select 1 from bm_private.note_type_tables m where m.table_name = tg_table_name and m.diary_activity) then
    perform bm_private.emit(rid, case tg_op when 'INSERT' then 'note_created' else 'note_updated' end, 'note', new.id,
      jsonb_build_object('title', new.note_title));
  end if;
  if tg_table_name = 'bm_reminders' then
    if new.author_id = wife and new.status = 'active' and (tg_op = 'INSERT' or old.rev is distinct from new.rev) then
      perform bm_private.notify(rid, husband, 'reminder_request', 'reminder', md5(new.id::text || ':' || new.rev)::uuid,
        '“' || left(new.title, 100) || '” needs your approval');
    end if;
  elsif tg_table_name = 'bm_reminder_approvals' then
    if new.author_id = husband and (tg_op = 'INSERT' or (old.status, old.rev, old.points) is distinct from (new.status, new.rev, new.points)) then
      select left(y.title, 80) into ttl from public.bm_reminders y where y.id = new.reminder_id;
      perform bm_private.notify(rid, wife, 'reminder_decision', 'reminder',
        md5(new.id::text || ':' || coalesce(new.rev, 0) || ':' || new.status || ':' || coalesce(new.points, 0))::uuid,
        case new.status when 'approved' then 'Approved & locked: “' || coalesce(ttl, 'Your reminder') || '” · ' || coalesce(new.points, 0) || ' pts'
          when 'declined' then 'Sent back: “' || coalesce(ttl, 'Your reminder') || '”'
          else 'Unlocked: “' || coalesce(ttl, 'Your reminder') || '” — change it and send it again' end);
    end if;
  elsif tg_op = 'INSERT' and tg_table_name = 'bm_favour_tasks' then
    perform bm_private.notify(rid, husband, 'favour_task', 'favour', new.id, 'New task: “' || left(new.title, 100) || '” · ' || coalesce(new.points, 0) || ' pts');
  elsif tg_op = 'INSERT' and tg_table_name = 'bm_favour_task_done' then
    select left(f.title, 80) into ttl from public.bm_favour_tasks f where f.id = new.task_id;
    perform bm_private.notify(rid, wife, 'favour_task_done', 'favour', new.id, 'He did “' || coalesce(ttl, 'Your task') || '” · ' || coalesce(new.points, 0) || ' pts');
  elsif tg_op = 'INSERT' and tg_table_name = 'bm_favours' then
    perform bm_private.notify(rid, husband, 'favour_offer', 'favour', new.id, 'New wifely favour: “' || left(new.title, 100) || '”');
  elsif tg_op = 'INSERT' and tg_table_name = 'bm_favour_claims' then
    perform bm_private.notify(rid, wife, 'favour_claim', 'favour', new.id, 'He claimed “' || left(new.title, 100) || '” — ' || new.cost || ' pts');
  elsif tg_op = 'INSERT' and tg_table_name = 'bm_favour_given' then
    select left(c.title, 80) into ttl from public.bm_favour_claims c where c.id = new.claim_id;
    perform bm_private.notify(rid, husband, 'favour_given', 'favour', new.id, 'She gave you “' || coalesce(ttl, 'your favour') || '”');
  end if;
  return null;
end $$;

do $$ declare t text; begin
  for t in select table_name from bm_private.note_type_tables loop
    execute format('create trigger bm_record_events after insert or update on public.%I for each row execute function bm_private.record_events()', t);
  end loop;
end $$;

-- Her ticked locked reminder pays its points once per day (twins included), as before.
create function bm_private.reminder_award_v2() returns trigger language plpgsql security definer set search_path = '' as $$
declare rem public.bm_reminders; a public.bm_reminder_approvals; wife uuid; husband uuid; today date; from_day date; pts integer;
begin
  if current_setting('bm.syncing', true) = 'on' or bm_private.engine_of(new.relationship_id) <> 2 then return null; end if;
  select * into rem from public.bm_reminders where id = new.reminder_id;
  wife := bm_private.member_with_role(rem.relationship_id, 'wife');
  if wife is null or rem.author_id is distinct from wife or not bm_private.reminder_locked_v2(rem) then return null; end if;
  a := bm_private.reminder_approval_v2(rem.relationship_id, rem.id);
  pts := least(500, greatest(0, coalesce(a.points, 0)));
  if pts <= 0 then return null; end if;
  today := (now() at time zone bm_private.member_tz(rem.relationship_id, wife))::date;
  from_day := greatest(coalesce(a.approved_on, today - 7), today - 7);
  if new.day < from_day or new.day > today + 1 then return null; end if;
  if exists(select 1 from public.bm_reminders y join public.bm_points_ledger l
      on l.relationship_id = y.relationship_id and l.idempotency_key = 'reminder:' || y.id || ':' || new.day
    where y.relationship_id = rem.relationship_id and y.author_id = wife and y.id <> rem.id
      and bm_private.reminder_same(bm_private.rem_json(to_jsonb(y)), bm_private.rem_json(to_jsonb(rem)))) then return null; end if;
  husband := bm_private.member_with_role(rem.relationship_id, 'husband');
  insert into public.bm_points_ledger(relationship_id, user_id, amount, reason, note, idempotency_key, authorized_by, source_ref)
  values (rem.relationship_id, wife, pts, 'bonus', left('Daily reminder: ' || rem.title, 300), 'reminder:' || rem.id || ':' || new.day, husband, rem.id)
  on conflict (relationship_id, idempotency_key) where idempotency_key is not null do nothing;
  return null;
end $$;

create trigger bm_reminder_award_v2 after insert on public.bm_reminder_completions
  for each row execute function bm_private.reminder_award_v2();

-- Evening nudges read whichever store the couple uses.
create or replace function bm_private.reminders_open(rid uuid, wife uuid, d date) returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  if bm_private.engine_of(rid) = 2 then
    return (with due as (
      select y.id, y.created_at, bm_private.rem_json(to_jsonb(y)) j,
        exists(select 1 from public.bm_reminder_completions c where c.reminder_id = y.id and c.day = d) done
      from public.bm_reminders y
      where y.relationship_id = rid and y.author_id = wife and bm_private.reminder_on(bm_private.rem_json(to_jsonb(y)), d)
        and bm_private.reminder_locked_v2(y))
    select count(*)::integer from due x where not x.done
      and not exists(select 1 from due z where z.id <> x.id and bm_private.reminder_same(x.j, z.j)
                     and (z.done or (z.created_at, z.id) < (x.created_at, x.id))));
  end if;
  return (with mine as (
    select n.id, n.created_at, bm_private.note_json(n.body) j from public.bm_notes n
    where n.relationship_id = rid and n.author_id = wife and n.body like '{%"daily-reminder"%'
  ), due as (
    select * from mine x where x.j->>'type' = 'daily-reminder' and bm_private.reminder_on(x.j, d)
      and bm_private.reminder_locked(x.j, bm_private.reminder_approval(rid, x.id))
  )
  select count(*)::integer from due x
  where not coalesce(x.j->'done' ? d::text, false)
    and not exists(select 1 from due y where y.id <> x.id and bm_private.reminder_same(x.j, y.j)
                   and (coalesce(y.j->'done' ? d::text, false) or (y.created_at, y.id) < (x.created_at, x.id))));
end $$;

-- notify-partner relays: same rules, whichever store the record is in.
create or replace function public.bm_notify_partner(note_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare rec record; kind text; recipient uuid; itype text; heading text; j jsonb; p public.bm_punishments; msg text;
begin
  select * into rec from bm_private.record_json(bm_notify_partner.note_id);
  if not found or auth.uid() is null or rec.author_id is distinct from auth.uid() then
    raise exception 'Not authorized for this note' using errcode = '42501';
  end if;
  perform bm_private.lock_relationship(rec.relationship_id);
  if bm_private.role_in(rec.relationship_id) is null then raise exception 'Not authorized for this relationship' using errcode = '42501'; end if;
  kind := rec.rtype; j := rec.data;
  if kind = 'penance-submission' then
    select * into p from public.bm_punishments x
      where x.id = bm_private.valid_uuid(j->>'punishment_id') and x.relationship_id = rec.relationship_id and x.assigned_to = auth.uid();
    if not found then raise exception 'This note cannot be sent as a notification' using errcode = '22023'; end if;
    select m.user_id into recipient from public.bm_members m where m.relationship_id = rec.relationship_id and m.user_id <> auth.uid();
    if recipient is null then raise exception 'Your partner has not joined yet' using errcode = '22023'; end if;
    msg := coalesce(nullif(left(btrim(coalesce(j->>'text', '')), 140), ''), 'She added to her penance.');
    if exists (select 1 from public.bm_notifications x where x.user_id = recipient and x.kind = 'proof_submitted'
        and x.item_type = 'punishment' and x.item_id = p.id and x.read_at is null and x.created_at > now() - interval '10 minutes') then
      update public.bm_notifications x set body = msg
        where x.user_id = recipient and x.kind = 'proof_submitted' and x.item_type = 'punishment' and x.item_id = p.id;
    else
      perform bm_private.notify_upsert(rec.relationship_id, recipient, 'proof_submitted', 'punishment', p.id, 'Penance update: ' || p.title, msg);
    end if;
    return jsonb_build_object('logged', true);
  elsif kind = 'partner-alert' then
    if j->>'version' is distinct from '2' or (j ? 'proof' and jsonb_typeof(j->'proof'->'path') is distinct from 'string') then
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
  select m.user_id into recipient from public.bm_members m where m.relationship_id = rec.relationship_id and m.user_id <> auth.uid();
  if recipient is null then raise exception 'Your partner has not joined yet' using errcode = '22023'; end if;
  if itype = 'house_rule' and exists (select 1 from public.bm_notifications x where x.user_id = recipient and x.kind = 'partner_alert'
      and x.item_type = 'house_rule' and x.item_id = bm_notify_partner.note_id and x.read_at is not null) then
    -- A rule switched back on after she read the last alert is news again; an unread alert stays as it is.
    perform bm_private.notify_upsert(rec.relationship_id, recipient, 'partner_alert', itype, bm_notify_partner.note_id, 'A house rule is back on', '');
  else
    perform bm_private.notify(rec.relationship_id, recipient, 'partner_alert', itype, bm_notify_partner.note_id, heading);
  end if;
  return jsonb_build_object('logged', true);
end $$;

-- Partner emails for alerts and permission steps, whichever store the record is in. The delivery log keeps the
-- record id without a foreign key to bm_notes (records of switched couples live in the real tables, and the log
-- must survive the later bm_notes archive).
alter table bm_private.email_deliveries drop constraint if exists email_deliveries_note_id_fkey;

create or replace function public.bm_email_prepare(note_id uuid, sender_id uuid, configured boolean, requested boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rec record; recipient uuid; addr text; d bm_private.email_deliveries;
begin
  insert into bm_private.settings(key,value) values('email',jsonb_build_object('enabled',coalesce(configured,false)))
    on conflict(key) do update set value=excluded.value,updated_at=now()
    where bm_private.settings.value is distinct from excluded.value;
  if not coalesce(requested,false) then return jsonb_build_object('status','not_requested'); end if;
  if not coalesce(configured,false) then return jsonb_build_object('status','unavailable'); end if;

  select * into rec from bm_private.record_json(bm_email_prepare.note_id);
  if not found or rec.author_id is distinct from bm_email_prepare.sender_id
    or not bm_private.member_of(rec.relationship_id,bm_email_prepare.sender_id)
    or not exists(select 1 from public.bm_relationships r where r.id=rec.relationship_id and r.closed_at is null) then
    raise exception 'Not authorized for this note' using errcode='42501';
  end if;
  if rec.rtype is null or rec.rtype not in ('partner-alert','permission-request','permission-answer','permission-report') then
    raise exception 'This note cannot be sent as a notification' using errcode='22023';
  end if;
  select m.user_id into recipient from public.bm_members m where m.relationship_id=rec.relationship_id and m.user_id<>bm_email_prepare.sender_id;
  if recipient is null or not bm_private.email_recipient_ok(recipient)
    or not bm_private.notify_wants(recipient,'partner_alert') then return jsonb_build_object('status','unavailable'); end if;

  perform pg_advisory_xact_lock(hashtextextended('bm-email:'||recipient::text,0));
  select * into d from bm_private.email_deliveries where email_deliveries.note_id=bm_email_prepare.note_id and recipient_id=recipient for update;
  if found then
    if d.status='sent' then return jsonb_build_object('status','sent'); end if;
    if d.status='sending' and d.updated_at>now()-interval '10 minutes' then return jsonb_build_object('status','queued'); end if;
    if d.attempts>=3 then return jsonb_build_object('status','failed'); end if;
  end if;
  if (select count(*) from bm_private.email_deliveries e where e.recipient_id=recipient and e.sent_at>now()-interval '1 hour')>=10
    or (select count(*) from bm_private.email_deliveries e where e.recipient_id=recipient and e.sent_at>now()-interval '1 day')>=40 then
    return jsonb_build_object('status','rate_limited');
  end if;
  insert into bm_private.email_deliveries(note_id,recipient_id,status) values(bm_email_prepare.note_id,recipient,'sending')
    on conflict on constraint email_deliveries_pkey do update
    set status='sending',attempts=bm_private.email_deliveries.attempts+1,updated_at=now();
  select u.email into addr from auth.users u where u.id=recipient;
  return jsonb_build_object('status','send','recipient_id',recipient,'email',addr);
end $$;

-- Partner alerts: switched couples' alerts go to bm_alerts; checks and wording unchanged.
create or replace function public.bm_register_partner_alert(relationship_id uuid, alert_id uuid, event text, description text, proof_path text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  rid uuid:=bm_register_partner_alert.relationship_id; aid uuid:=bm_register_partner_alert.alert_id;
  path text:=bm_register_partner_alert.proof_path; msg text:=trim(bm_register_partner_alert.description);
  existing record; label text; prefix text; note jsonb;
begin
  if auth.uid() is null or rid is null or aid is null then raise exception 'Not authorized' using errcode='42501'; end if;
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship' using errcode='42501'; end if;
  select * into existing from bm_private.record_json(aid);
  if found then
    -- Idempotent retry: never duplicate and never change the stored message or proof.
    if existing.author_id is distinct from auth.uid() or existing.relationship_id<>rid or existing.rtype is distinct from 'partner-alert' then
      raise exception 'This alert ID is already used' using errcode='22023';
    end if;
    return jsonb_build_object('alert_id',aid);
  end if;
  label:=case bm_register_partner_alert.event
    when 'masturbation' then 'I masturbated' when 'orgasm' then 'I just orgasmed'
    when 'touch' then 'I want to be touched' when 'cuddle' then 'I’d love a cuddle'
    when 'kiss' then 'I want a kiss' when 'miss_you' then 'I miss you'
    when 'thinking' then 'I’m thinking of you' when 'playful' then 'I’m feeling playful'
    when 'time' then 'I’d love some time together' when 'support' then 'I need reassurance'
    when 'aftercare' then 'I’d like some aftercare' when 'space' then 'I need a little space'
    when 'talk' then 'Can we talk?' when 'custom' then 'Something else' end;
  if label is null then raise exception 'Choose an update first' using errcode='22023'; end if;
  if msg is null or length(msg) not between 1 and 600 then raise exception 'Add a description up to 600 characters' using errcode='22023'; end if;
  note:=jsonb_build_object('type','partner-alert','version',2,'event',bm_register_partner_alert.event,'message',msg,'notes','');
  if path is not null then
    prefix:=rid::text||'/'||auth.uid()::text||'/'||aid::text||'/photo.';
    if left(path,length(prefix))<>prefix or substr(path,length(prefix)+1) not in ('jpg','png','webp','heic','heif') then
      raise exception 'Invalid proof location' using errcode='22023';
    end if;
    if not exists(select 1 from storage.objects o where o.bucket_id='bm-alert-proof' and o.name=path and o.owner_id=auth.uid()::text) then
      raise exception 'Upload the photo before sharing your alert' using errcode='22023';
    end if;
    note:=note||jsonb_build_object('proof',jsonb_build_object('path',path));
  end if;
  perform set_config('bm.trusted_alert',aid::text,true);
  if bm_private.engine_of(rid) = 2 then
    insert into public.bm_alerts(id,relationship_id,author_id,note_title,version,event,message,notes,proof_path)
      values(aid,rid,auth.uid(),label,2,bm_register_partner_alert.event,msg,'',path);
  else
    insert into public.bm_notes(id,relationship_id,author_id,title,body) values(aid,rid,auth.uid(),label,note::text);
  end if;
  perform set_config('bm.trusted_alert','',true);
  return jsonb_build_object('alert_id',aid);
end $$;

-- Live updates for the new tables (RLS still decides who receives what).
do $$ declare t text; begin
  for t in select table_name from bm_private.note_type_tables union all select 'bm_reminder_completions' loop
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 5) Privileges
-- ---------------------------------------------------------------------------------------------
revoke all on function bm_private.engine_of(uuid), bm_private.record_json(uuid), bm_private.engine_upgrade_allowed(uuid),
  bm_private.note_migration_report_for(uuid), bm_private.note_fence(), bm_private.sync_note_safe(public.bm_notes), bm_private.note_sync(),
  bm_private.need(boolean, text), bm_private.may(boolean, text), bm_private.paw_coins(uuid, uuid), bm_private.pet_price(text),
  bm_private.favour_balance(uuid), bm_private.rid_photo(uuid, text), bm_private.rem_json(jsonb),
  bm_private.reminder_approval_v2(uuid, uuid), bm_private.reminder_locked_v2(public.bm_reminders),
  bm_private.record_rules(text, text, jsonb, jsonb, text), bm_private.record_guard(), bm_private.completion_guard(),
  bm_private.record_events(), bm_private.reminder_award_v2(), bm_private.reminders_open(uuid, uuid, date)
  from public, anon, authenticated;

revoke all on function public.bm_engine_status(), public.bm_engine_upgrade(), public.bm_notify_partner(uuid),
  public.bm_register_partner_alert(uuid, uuid, text, text, text), public.bm_email_prepare(uuid, uuid, boolean, boolean)
  from public, anon, authenticated;

grant execute on function public.bm_engine_status(), public.bm_engine_upgrade(), public.bm_notify_partner(uuid),
  public.bm_register_partner_alert(uuid, uuid, text, text, text) to authenticated;

grant execute on function public.bm_email_prepare(uuid, uuid, boolean, boolean) to service_role;

notify pgrst, 'reload schema';
