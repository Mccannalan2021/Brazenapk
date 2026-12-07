-- Rebuild Part B Phase 6 (the Us page): system log, Media albums, feature requests, developer tools, Family Planning
-- (period estimates and history, contraception methods and adherence, pregnancy tests and tracking), export/import
-- for the husband's developer account, and the data behind "Scott sees all".
--   6.1 bm_system_log(category): the logged activity with exactly the categories Good Girl, Penance, Tasks, Rewards,
--       Points, Reminders, Pet Tokens (personal words live in Diary / Raw Entries).
--   6.2 Media → Photos: albums the couple creates and fills (private bucket bm-album-media). Body Parts stays bm_body_media.
--   6.7 Feature requests: bm_bug_reports.kind 'feature', same log (already allowed by the Phase 4 rules).
--   6.8 Developer box tools (server-checked): inspect the couple's data and copy health; re-run the note copy (audited).
--   6.9 Family Planning: bm_cycle_status (estimates from her history, labelled honestly, wider windows for irregular
--       cycles, 28-day standard model without history), cycle history, daily heads-ups through the Inbox under the
--       contraception switch; contraception methods with schedules and one-tap adherence (due dates raise her
--       reminders); trying mode (only after a both-ready reveal), pregnancy tests, pregnancy tracking with
--       checklist, appointments and weekly notes. Get Pregnant itself is untouched: its choices stay unreadable.
--   6.10 Export (exactly the chosen categories) and import of cycle records with preview, merge (same-date records
--       flagged for his decision) and undo from an automatic copy.
--   6.11 bm_scott_couple_data: service-only read of everything the couple has, for Scott; never the Get Pregnant
--       choices.
-- Additive. Rollback (new migration): drop the new tables, functions, policies, bucket rules and the cron job.

select bm_private.take_snapshot('before Part B Phase 6');

-- ---------------------------------------------------------------------------------------------
-- 6.1 System log
-- ---------------------------------------------------------------------------------------------
create function bm_private.log_category(rid uuid, event text, item_type text, item uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when item_type = 'habit' or event like 'demand\_%' then
      case when exists(select 1 from public.bm_habits h where h.id = item and h.assigned_to = bm_private.member_with_role(rid, 'husband'))
        then 'tasks' else 'good_girl' end
    when item_type in ('punishment') or event like 'penance%' then 'penance'
    when item_type = 'reward' then 'rewards'
    when item_type = 'points' then 'points'
    when item_type = 'pet_tokens' then 'pet_tokens'
    when item_type = 'reminder' then 'reminders'
    when item_type = 'petition' then 'good_girl'
    when item_type = 'focus' then 'good_girl'
    else null end
$$;

-- category: all | good_girl | penance | tasks | rewards | points | reminders | pet_tokens
create function public.bm_system_log(category text default 'all', before timestamptz default null, max_rows integer default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rid uuid; lim int := least(greatest(coalesce(max_rows, 50), 1), 200);
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if category not in ('all','good_girl','penance','tasks','rewards','points','reminders','pet_tokens') then
    raise exception 'Unknown category' using errcode = '22023';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(e) order by e.at desc) from (
    select * from (
      select bm_private.log_category(rid, a.event_type, a.item_type, a.item_id) category, a.created_at at, a.event_type event,
        (select m.role from public.bm_members m where m.user_id = a.actor_id and m.relationship_id = rid) actor_role,
        coalesce(a.payload->>'title', a.payload->>'note', '') title, a.payload detail, a.item_type, a.item_id
      from public.bm_activity a where a.relationship_id = rid
      union all
      select 'reminders', (c.day::timestamp at time zone bm_private.member_tz(rid, y.author_id)) + interval '12 hours', 'reminder_ticked',
        (select m.role from public.bm_members m where m.user_id = y.author_id and m.relationship_id = rid), y.title,
        jsonb_build_object('day', c.day), 'reminder', y.id
      from public.bm_reminder_completions c join public.bm_reminders y on y.id = c.reminder_id where c.relationship_id = rid
      union all
      select 'reminders', a.updated_at, 'reminder_' || a.status, 'husband',
        coalesce((select y.title from public.bm_reminders y where y.id = a.reminder_id), ''),
        jsonb_build_object('points', a.points, 'tokens', a.tokens, 'note', a.note), 'reminder', a.reminder_id
      from public.bm_reminder_approvals a where a.relationship_id = rid
    ) u
    where u.category is not null and (bm_system_log.category = 'all' or u.category = bm_system_log.category)
      and (bm_system_log.before is null or u.at < bm_system_log.before)
    order by u.at desc limit lim) e), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------------------------
-- 6.2 Media → Photos albums
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('bm-album-media', 'bm-album-media', false, 52428800,
  array['image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/quicktime','video/webm'])
on conflict (id) do nothing;

create table public.bm_media_albums (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  title text not null check (length(btrim(title)) between 1 and 80),
  created_by uuid references auth.users(id) on delete set null,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on public.bm_media_albums(relationship_id);

create index on public.bm_media_albums(created_by);

create table public.bm_media_items (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  album_id uuid not null references public.bm_media_albums(id),
  uploader_id uuid references auth.users(id) on delete set null,
  storage_path text not null unique check (length(storage_path) <= 300),
  media_type text not null check (media_type in ('photo','video')),
  caption text not null default '' check (length(caption) <= 600),
  created_at timestamptz not null default now()
);

create index on public.bm_media_items(album_id, created_at desc);

create index on public.bm_media_items(relationship_id);

create index on public.bm_media_items(uploader_id);

alter table public.bm_media_albums enable row level security;

alter table public.bm_media_items enable row level security;

revoke all on public.bm_media_albums, public.bm_media_items from public, anon, authenticated;

grant select on public.bm_media_albums, public.bm_media_items to authenticated;

create policy members_read on public.bm_media_albums for select to authenticated using (bm_private.role_in(relationship_id) is not null);

create policy members_read on public.bm_media_items for select to authenticated using (bm_private.role_in(relationship_id) is not null);

-- Path: {relationship_id}/{album_id}/{uploader_id}/{uuid}.{ext}
create function bm_private.album_uploadable(object_name text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare parts text[] := string_to_array(object_name, '/');
begin
  if coalesce(array_length(parts, 1), 0) <> 4 or not bm_private.uuid_shaped(parts[1]) or not bm_private.uuid_shaped(parts[2])
     or parts[3] is distinct from auth.uid()::text
     or parts[4] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|heic|heif|mp4|mov|webm)$' then return false; end if;
  return bm_private.role_in(parts[1]::uuid) is not null
    and exists(select 1 from public.bm_media_albums a where a.id = parts[2]::uuid and a.relationship_id = parts[1]::uuid and not a.archived);
end $$;

create function bm_private.album_readable(object_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.bm_media_items i where i.storage_path = object_name and bm_private.role_in(i.relationship_id) is not null)
$$;

create function bm_private.album_referenced(object_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.bm_media_items i where i.storage_path = object_name)
$$;

create policy bm_album_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'bm-album-media' and bm_private.album_uploadable(name));

create policy bm_album_media_read on storage.objects for select to authenticated
  using (bucket_id = 'bm-album-media' and bm_private.album_readable(name));

create policy bm_album_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'bm-album-media' and owner_id = (select auth.uid())::text and not bm_private.album_referenced(name));

grant execute on function bm_private.album_uploadable(text), bm_private.album_readable(text), bm_private.album_referenced(text) to authenticated;

create function public.bm_album_save(album_id uuid, title text, archived boolean default false) returns public.bm_media_albums
language plpgsql security definer set search_path = '' as $$
declare rid uuid; a public.bm_media_albums;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if length(btrim(coalesce(title, ''))) not between 1 and 80 then raise exception 'Name the album (up to 80 characters).' using errcode = '22023'; end if;
  if album_id is null then
    if (select count(*) from public.bm_media_albums x where x.relationship_id = rid) >= 200 then raise exception 'Up to 200 albums.' using errcode = '22023'; end if;
    insert into public.bm_media_albums(relationship_id, title, created_by) values (rid, btrim(title), auth.uid()) returning * into a;
  else
    -- Albums are the couple's: either partner renames or archives one (nothing is deleted).
    update public.bm_media_albums x set title = btrim(bm_album_save.title), archived = coalesce(bm_album_save.archived, false), updated_at = now()
      where x.id = album_id and x.relationship_id = rid returning * into a;
    if not found then raise exception 'That album is gone.' using errcode = '22023'; end if;
  end if;
  return a;
end $$;

create function public.bm_album_add(album_id uuid, storage_path text, media_type text, caption text default '') returns public.bm_media_items
language plpgsql security definer set search_path = '' as $$
declare rid uuid; mime text; i public.bm_media_items;
begin
  select a.relationship_id into rid from public.bm_media_albums a where a.id = album_id;
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if media_type not in ('photo','video') then raise exception 'Photo or video' using errcode = '22023'; end if;
  if left(storage_path, length(rid::text || '/' || album_id::text || '/' || auth.uid()::text || '/')) <> rid::text || '/' || album_id::text || '/' || auth.uid()::text || '/' then
    raise exception 'Media location does not match this album' using errcode = '22023';
  end if;
  select o.metadata->>'mimetype' into mime from storage.objects o where o.bucket_id = 'bm-album-media' and o.name = storage_path and o.owner_id = auth.uid()::text;
  if not found then raise exception 'Upload the media before adding it' using errcode = '22023'; end if;
  if mime is null or mime not like (case media_type when 'photo' then 'image/%' else 'video/%' end) then
    raise exception 'The file does not match the selected media type' using errcode = '22023';
  end if;
  if length(coalesce(caption, '')) > 600 then raise exception 'Keep the caption under 600 characters.' using errcode = '22023'; end if;
  insert into public.bm_media_items(relationship_id, album_id, uploader_id, storage_path, media_type, caption)
  values (rid, album_id, auth.uid(), storage_path, media_type, coalesce(btrim(caption), '')) returning * into i;
  perform bm_private.emit(rid, 'album_media_added', 'album', album_id);
  return i;
end $$;

-- The uploader removes their own item (the file then becomes deletable by them through Storage).
create function public.bm_album_remove(item_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare i public.bm_media_items;
begin
  select * into i from public.bm_media_items where id = item_id;
  if not found then return; end if;
  if i.uploader_id is distinct from auth.uid() then raise exception 'Only the one who added it can remove it' using errcode = '42501'; end if;
  delete from public.bm_media_items where id = i.id;
end $$;

-- Account deletion also removes album media the user uploaded (from 20261009090000 / live photos).
create or replace function public.bm_owned_storage_objects(target uuid) returns table(bucket_id text, name text)
language sql stable security definer set search_path='' as $$
  select o.bucket_id,o.name from storage.objects o
  where o.owner_id=target::text and o.bucket_id in ('bm-avatars','bm-penance-proof','bm-alert-proof','bm-permission-proof','bm-body-media','bm-live-photos','bm-album-media')
  union
  select o.bucket_id,o.name from storage.objects o join public.bm_body_media m on m.storage_path=o.name
  where o.bucket_id='bm-body-media' and m.subject_id=target
$$;

-- ---------------------------------------------------------------------------------------------
-- 6.8 Developer tools (his Developer box, checked here)
-- ---------------------------------------------------------------------------------------------
create function bm_private.require_developer() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare rid uuid;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.require_role(rid, 'husband');
  if not bm_private.is_developer(auth.uid()) then raise exception 'Switch on the Developer box first.' using errcode = '42501'; end if;
  return rid;
end $$;

create function public.bm_dev_inspect() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rid uuid := bm_private.require_developer(); counts jsonb := '{}'::jsonb; t text; n bigint;
begin
  for t in select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'relationship_id'
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'bm\_%' escape '\' order by 1 loop
    execute format('select count(*) from public.%I where relationship_id = $1', t) into n using rid;
    if n > 0 then counts := counts || jsonb_build_object(t, n); end if;
  end loop;
  return jsonb_build_object(
    'engine', public.bm_engine_status(),
    'rows', counts,
    'note_copy', (select jsonb_agg(to_jsonb(r)) from bm_private.note_migration_report_for(rid) r where r.notes > 0),
    'unparsed', (select coalesce(jsonb_agg(jsonb_build_object('note_id', u.note_id, 'type', u.note_type, 'reason', u.reason)), '[]')
                 from bm_private.notes_unparsed u where u.relationship_id = rid),
    'balances', public.bm_balances(),
    'needs_approval', jsonb_array_length(public.bm_needs_approval()),
    'paused', bm_private.paused(rid),
    'snapshots', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'label', s.label, 'at', s.taken_at) order by s.id), '[]') from bm_backup.snapshots s));
end $$;

-- Re-run the note copy for this couple (repairs a copy that failed); recorded in the log.
create function public.bm_dev_resync() returns jsonb language plpgsql security definer set search_path = '' as $$
declare rid uuid := bm_private.require_developer(); n public.bm_notes; k int := 0;
begin
  perform bm_private.lock_relationship(rid);
  if bm_private.engine_of(rid) = 2 then raise exception 'Your couple has switched: nothing left to copy.' using errcode = '22023'; end if;
  for n in select * from public.bm_notes x where x.relationship_id = rid and left(x.body, 1) = '{' loop
    perform bm_private.sync_note_safe(n); k := k + 1;
  end loop;
  perform bm_private.emit(rid, 'developer_resync', 'relationship', rid, jsonb_build_object('notes', k));
  return jsonb_build_object('notes', k, 'report', (select jsonb_agg(to_jsonb(r)) from bm_private.note_migration_report_for(rid) r where r.notes > 0));
end $$;

-- ---------------------------------------------------------------------------------------------
-- 6.9 A — Period: estimates, history, heads-ups
-- ---------------------------------------------------------------------------------------------
-- Period starts: a day marked "started", or the first flow day after 2+ days without flow.
create function bm_private.period_starts(rid uuid, subject uuid) returns table(start_day date)
language sql stable security definer set search_path = '' as $$
  with flow_days as (
    select c.day, c.period_mark, c.flow is not null and c.flow <> 'spotting' or c.period_mark = 'started' as bleeding
    from public.bm_cycle_days c where c.relationship_id = rid and c.subject_id = subject
  )
  select f.day from flow_days f
  where f.period_mark = 'started'
     or (f.bleeding and not exists(select 1 from flow_days g where g.bleeding and g.day between f.day - 2 and f.day - 1))
  group by f.day
  having not exists(select 1 from flow_days h where h.period_mark = 'started' and h.day between f.day - 6 and f.day - 1)
  order by f.day
$$;

create function public.bm_cycle_status(subject uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rid uuid; who uuid; tz text; today date; starts date[]; n int; lens int[] := '{}'; plens int[] := '{}'; s date; i int;
  avg_len numeric; avg_period numeric; min_len int; max_len int; luteal numeric; last_start date; next_start date; next_end date;
  ovu date; fert_from date; fert_to date; spread numeric; status text; label text; cycles jsonb := '[]'; plen int; day_n int; late boolean;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  who := coalesce(subject, bm_private.member_with_role(rid, 'wife'));
  if not bm_private.member_of(rid, who) then raise exception 'Not in your couple' using errcode = '42501'; end if;
  tz := bm_private.member_tz(rid, who); today := (now() at time zone tz)::date;
  select array_agg(p.start_day order by p.start_day) into starts from bm_private.period_starts(rid, who) p;
  n := coalesce(array_length(starts, 1), 0);
  -- Period length of each start: consecutive bleeding/marked days until "ended" or a gap.
  for i in 1..n loop
    s := starts[i];
    select count(*) into plen from generate_series(s, s + 10, interval '1 day') g(d)
      where g.d::date <= coalesce((select min(c.day) from public.bm_cycle_days c where c.relationship_id = rid and c.subject_id = who
              and c.period_mark = 'ended' and c.day >= s), s + 10)
        and g.d::date < coalesce((select min(g2.d::date) from generate_series(s + 1, s + 11, interval '1 day') g2(d)
              where not exists(select 1 from public.bm_cycle_days c where c.relationship_id = rid and c.subject_id = who and c.day = g2.d::date
                and (c.flow is not null or c.period_mark in ('started','ended')))), s + 11);
    plens := plens || greatest(plen, 1);
    if i > 1 then lens := lens || (starts[i] - starts[i - 1]); end if;
    cycles := cycles || jsonb_build_object('start', s, 'period_days', greatest(plen, 1),
      'length', case when i < n then starts[i + 1] - s end,
      'ovulation', (select min(c.day) from public.bm_cycle_days c where c.relationship_id = rid and c.subject_id = who
        and c.ovulation_test = 'positive' and c.day > s and (i = n or c.day < starts[i + 1])));
  end loop;
  -- Use the last 6 cycles, ignoring impossible gaps (over 60 days = a missed log, not a cycle).
  select avg(x), min(x), max(x), count(*) into avg_len, min_len, max_len, i
    from (select x from unnest(lens) with ordinality u(x, o) where x between 15 and 60 order by o desc limit 6) y;
  select avg(x) into avg_period from (select x from unnest(plens) with ordinality u(x, o) order by o desc limit 6) y;
  -- Luteal phase from positive ovulation tests (days from ovulation to the next start); 14 by default.
  select avg(starts_next - ov) into luteal from (
    select (cy->>'ovulation')::date ov, (cy->>'start')::date + (cy->>'length')::int starts_next
    from jsonb_array_elements(cycles) cy where cy->>'ovulation' is not null and cy->>'length' is not null) z
    where starts_next - ov between 8 and 20;
  if coalesce(i, 0) = 0 then
    avg_len := 28; min_len := 28; max_len := 28; label := 'Standard 28-day model — log a few periods for estimates of your own.';
  else
    label := 'Estimate from your last ' || i || ' cycle' || case when i = 1 then '' else 's' end || '.';
  end if;
  avg_period := coalesce(round(avg_period), 5); luteal := coalesce(round(luteal), 14);
  last_start := case when n > 0 then starts[n] end;
  if last_start is null then
    return jsonb_build_object('subject', who, 'has_history', false, 'label', label, 'status', 'unknown', 'cycle_length', 28,
      'period_length', 5, 'cycles', cycles, 'today', today);
  end if;
  next_start := last_start + round(avg_len)::int;
  while next_start + 3 < today and next_start < today - 60 loop next_start := next_start + round(avg_len)::int; end loop;
  next_end := next_start + avg_period::int - 1;
  ovu := next_start - luteal::int;
  if ovu <= today and today < next_start and today - ovu > 1 then ovu := ovu; end if;
  spread := greatest(0, coalesce(max_len - min_len, 0));
  -- Irregular cycles widen the window instead of pretending precision.
  fert_from := ovu - 5 - case when spread > 7 then ceil(spread / 2)::int else 0 end;
  fert_to := ovu + 1 + case when spread > 7 then ceil(spread / 2)::int else 0 end;
  day_n := today - last_start + 1;
  late := today > next_start + 2 and not exists(select 1 from public.bm_cycle_days c where c.relationship_id = rid and c.subject_id = who
    and c.day >= next_start - 3 and (c.flow is not null or c.period_mark = 'started'));
  status := case when day_n between 1 and avg_period then 'on_period' when today = ovu then 'ovulation_day'
    when today between fert_from and fert_to then 'fertile_window' when late then 'late' else 'low_fertility' end;
  return jsonb_build_object('subject', who, 'has_history', true, 'label', label, 'today', today, 'status', status,
    'cycle_day', day_n, 'cycle_length', round(avg_len, 1), 'period_length', avg_period, 'shortest', min_len, 'longest', max_len,
    'irregular', spread > 7, 'luteal_days', luteal, 'last_start', last_start,
    'predicted_start', next_start, 'predicted_end', next_end, 'predicted_ovulation', ovu, 'fertile_from', fert_from, 'fertile_to', fert_to,
    'late', late, 'trying', exists(select 1 from public.bm_trying_mode t where t.relationship_id = rid and t.active),
    'cycles', cycles);
end $$;

-- ---------------------------------------------------------------------------------------------
-- 6.9 B — Contraception methods and adherence (proposals stay exactly as they are)
-- ---------------------------------------------------------------------------------------------
create table public.bm_contraception_methods (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  owner_id uuid references auth.users(id) on delete set null,
  method text not null check (bm_private.valid_contraception_methods(array[method])),
  status text not null default 'active' check (status in ('active','proposed','stopped')),
  pill_time text check (pill_time is null or pill_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  next_due date,
  interval_days integer check (interval_days between 1 and 3650),
  notes text not null default '' check (length(notes) <= 1000),
  reminder_id uuid references public.bm_reminders(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on public.bm_contraception_methods(relationship_id);

create index on public.bm_contraception_methods(owner_id);

create index on public.bm_contraception_methods(reminder_id);

create table public.bm_contraception_adherence (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  method_id uuid not null references public.bm_contraception_methods(id),
  logged_by uuid references auth.users(id) on delete set null,
  day date not null,
  status text not null check (status in ('on_time','late','missed','backup_used')),
  note text not null default '' check (length(note) <= 600),
  created_at timestamptz not null default now(),
  unique (method_id, day, status)
);

create index on public.bm_contraception_adherence(relationship_id, day desc);

create index on public.bm_contraception_adherence(logged_by);

-- A method card is its owner's. A pill time or due date for her method raises her reminder (his approval locks it
-- and her ticks pay Pet Tokens, like any reminder).
create function public.bm_contraception_method_save(method_id uuid, method text, status text default 'active', pill_time text default null,
  next_due date default null, interval_days integer default null, notes text default '') returns public.bm_contraception_methods
language plpgsql security definer set search_path = '' as $$
declare rid uuid; c public.bm_contraception_methods; rem uuid; ttl text;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if bm_private.engine_of(rid) <> 2 then raise exception 'Your couple is still on the current Scott.AI.' using errcode = '22023'; end if;
  if method_id is null then
    insert into public.bm_contraception_methods(relationship_id, owner_id, method, status, pill_time, next_due, interval_days, notes)
    values (rid, auth.uid(), method, coalesce(status, 'active'), nullif(pill_time, ''), next_due, interval_days, coalesce(notes, '')) returning * into c;
  else
    update public.bm_contraception_methods x set method = bm_contraception_method_save.method, status = coalesce(bm_contraception_method_save.status, x.status),
      pill_time = nullif(bm_contraception_method_save.pill_time, ''), next_due = bm_contraception_method_save.next_due,
      interval_days = bm_contraception_method_save.interval_days, notes = coalesce(bm_contraception_method_save.notes, ''), updated_at = now()
    where x.id = method_id and x.relationship_id = rid and x.owner_id = auth.uid() returning * into c;
    if not found then raise exception 'Only the owner changes a method card.' using errcode = '42501'; end if;
  end if;
  ttl := 'Contraception: ' || replace(initcap(replace(c.method, '_', ' ')), 'Iud', 'IUD');
  if c.status = 'active' and (c.pill_time is not null or c.next_due is not null) and c.reminder_id is null then
    rem := gen_random_uuid();
    insert into public.bm_reminders(id, relationship_id, author_id, note_title, title, details, time, repeat, start_date, status, link)
    values (rem, rid, auth.uid(), 'Daily reminder', left(ttl, 120), left(coalesce(nullif(c.notes, ''), ''), 600), coalesce(c.pill_time, ''),
      case when c.pill_time is not null then 'daily' else 'once' end, coalesce(c.next_due, (now() at time zone bm_private.member_tz(rid, auth.uid()))::date),
      'active', '/family-planning');
    update public.bm_contraception_methods set reminder_id = rem where id = c.id returning * into c;
  elsif c.status <> 'active' and c.reminder_id is not null then
    begin
      update public.bm_reminders set status = 'archived' where id = c.reminder_id;
    exception when insufficient_privilege then null;  -- a locked reminder stays until he unlocks it
    end;
  end if;
  return c;
exception when check_violation then
  raise exception 'That method card isn''t valid.' using errcode = '22023';
end $$;

create function public.bm_contraception_log(method_id uuid, day date, status text, note text default '') returns public.bm_contraception_adherence
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare rid uuid; a public.bm_contraception_adherence;
begin
  select x.relationship_id into rid from public.bm_contraception_methods x where x.id = bm_contraception_log.method_id and x.owner_id = auth.uid();
  if rid is null then raise exception 'Only the owner logs a method.' using errcode = '42501'; end if;
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if bm_contraception_log.day is null or bm_contraception_log.day > (now() at time zone bm_private.member_tz(rid, auth.uid()))::date + 1 then
    raise exception 'Pick a day that has happened.' using errcode = '22023';
  end if;
  insert into public.bm_contraception_adherence(relationship_id, method_id, logged_by, day, status, note)
  values (rid, bm_contraception_log.method_id, auth.uid(), bm_contraception_log.day, bm_contraception_log.status, left(coalesce(bm_contraception_log.note, ''), 600))
  on conflict (method_id, day, status) do update set note = excluded.note returning * into a;
  -- Injection, ring, patch and the like: taking it on time moves the next due date on.
  update public.bm_contraception_methods m set next_due = bm_contraception_log.day + m.interval_days, updated_at = now()
    where m.id = bm_contraception_log.method_id and bm_contraception_log.status in ('on_time','late') and m.interval_days is not null and m.pill_time is null;
  return a;
exception when check_violation then
  raise exception 'Choose on time, late, missed or backup used.' using errcode = '22023';
end $$;

-- ---------------------------------------------------------------------------------------------
-- 6.9 C — Pregnancy (Get Pregnant itself unchanged and unreadable)
-- ---------------------------------------------------------------------------------------------
create table public.bm_trying_mode (
  relationship_id uuid primary key references public.bm_relationships(id),
  active boolean not null default false,
  switched_by uuid references auth.users(id) on delete set null,
  switched_at timestamptz not null default now()
);

create index on public.bm_trying_mode(switched_by);

create table public.bm_pregnancy_tests (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  logged_by uuid references auth.users(id) on delete set null,
  day date not null,
  result text not null check (result in ('negative','positive','faint')),
  photo text check (photo is null or length(photo) <= 300),
  created_at timestamptz not null default now()
);

create index on public.bm_pregnancy_tests(relationship_id, day desc);

create index on public.bm_pregnancy_tests(logged_by);

create table public.bm_pregnancies (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  started_by uuid references auth.users(id) on delete set null,
  test_id uuid references public.bm_pregnancy_tests(id),
  last_period date not null,
  due_date date not null,
  status text not null default 'active' check (status in ('active','paused','ended')),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index bm_pregnancies_open on public.bm_pregnancies(relationship_id) where status <> 'ended';

create index on public.bm_pregnancies(started_by);

create index on public.bm_pregnancies(test_id);

create table public.bm_pregnancy_items (
  id uuid primary key default gen_random_uuid(),
  pregnancy_id uuid not null references public.bm_pregnancies(id),
  relationship_id uuid not null references public.bm_relationships(id),
  kind text not null check (kind in ('milestone','appointment_check','week_note','appointment')),
  week smallint check (week between 1 and 45),
  label text not null default '' check (length(label) <= 200),
  body text not null default '' check (length(body) <= 4000),
  at timestamptz,
  provider text not null default '' check (length(provider) <= 120),
  done_at timestamptz,
  author_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on public.bm_pregnancy_items(pregnancy_id, kind);

create index on public.bm_pregnancy_items(relationship_id);

create index on public.bm_pregnancy_items(author_id);

create unique index bm_pregnancy_week_note_once on public.bm_pregnancy_items(pregnancy_id, week) where kind = 'week_note';

-- Trying mode only after the double-blind "you're both ready" reveal (an open Get Pregnant plan).
create function public.bm_trying_set(active boolean) returns public.bm_trying_mode language plpgsql security definer set search_path = '' as $$
declare rid uuid; t public.bm_trying_mode;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if active and not exists(select 1 from public.bm_pregnancy_plans p where p.relationship_id = rid and p.closed_at is null) then
    raise exception 'Trying mode opens once you are both ready.' using errcode = '22023';
  end if;
  insert into public.bm_trying_mode(relationship_id, active, switched_by) values (rid, coalesce(active, false), auth.uid())
  on conflict (relationship_id) do update set active = excluded.active, switched_by = excluded.switched_by, switched_at = now() returning * into t;
  perform bm_private.emit(rid, case when t.active then 'trying_on' else 'trying_off' end, 'relationship', rid);
  return t;
end $$;

create function public.bm_pregnancy_test_log(day date, result text, photo text default null) returns public.bm_pregnancy_tests
language plpgsql security definer set search_path = '' as $$
declare rid uuid; t public.bm_pregnancy_tests;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if day is null or day > now()::date + 1 then raise exception 'Pick a day that has happened.' using errcode = '22023'; end if;
  if photo is not null and left(photo, 37) <> rid::text || '/' then raise exception 'Invalid photo.' using errcode = '22023'; end if;
  insert into public.bm_pregnancy_tests(relationship_id, logged_by, day, result, photo) values (rid, auth.uid(), day, result, photo) returning * into t;
  perform bm_private.notify_upsert(rid, bm_private.partner_of(rid, auth.uid()), 'contraception_test', 'pregnancy_test', t.id, 'A pregnancy test was logged', '');
  return t;
exception when check_violation then
  raise exception 'Negative, positive or faint.' using errcode = '22023';
end $$;

-- Tracking starts only when chosen, after a positive (or faint) test; never automatically.
create function public.bm_pregnancy_start(test_id uuid, last_period date, due_date date default null) returns public.bm_pregnancies
language plpgsql security definer set search_path = '' as $$
declare rid uuid; p public.bm_pregnancies;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if not exists(select 1 from public.bm_pregnancy_tests t where t.id = test_id and t.relationship_id = rid and t.result in ('positive','faint')) then
    raise exception 'Start tracking from a positive test.' using errcode = '22023';
  end if;
  if last_period is null or last_period > now()::date or last_period < now()::date - 320 then raise exception 'When did the last period start?' using errcode = '22023'; end if;
  insert into public.bm_pregnancies(relationship_id, started_by, test_id, last_period, due_date)
  values (rid, auth.uid(), test_id, last_period, coalesce(due_date, last_period + 280)) returning * into p;
  perform bm_private.emit(rid, 'pregnancy_tracking_started', 'relationship', p.id);
  return p;
exception when unique_violation then
  raise exception 'Tracking is already on.' using errcode = '22023';
end $$;

-- Either partner pauses, resumes, ends or edits the due date; history is kept.
create function public.bm_pregnancy_update(pregnancy_id uuid, status text default null, due_date date default null) returns public.bm_pregnancies
language plpgsql security definer set search_path = '' as $$
declare p public.bm_pregnancies;
begin
  select * into p from public.bm_pregnancies x where x.id = pregnancy_id;
  if not found or bm_private.role_in(p.relationship_id) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p.status = 'ended' then raise exception 'This tracking has ended; its history stays.' using errcode = '22023'; end if;
  update public.bm_pregnancies x set status = coalesce(bm_pregnancy_update.status, x.status), due_date = coalesce(bm_pregnancy_update.due_date, x.due_date),
    ended_at = case when bm_pregnancy_update.status = 'ended' then now() else x.ended_at end, updated_at = now()
  where x.id = p.id returning * into p;
  return p;
exception when check_violation then
  raise exception 'Active, paused or ended.' using errcode = '22023';
end $$;

-- Checklist items, appointments and weekly notes (either partner).
create function public.bm_pregnancy_item_save(item_id uuid, pregnancy_id uuid, kind text, week integer default null, label text default '',
  body text default '', at timestamptz default null, provider text default '', done boolean default null) returns public.bm_pregnancy_items
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare p public.bm_pregnancies; i public.bm_pregnancy_items;
begin
  select * into p from public.bm_pregnancies x where x.id = bm_pregnancy_item_save.pregnancy_id;
  if not found or bm_private.role_in(p.relationship_id) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if bm_pregnancy_item_save.item_id is null then
    insert into public.bm_pregnancy_items(pregnancy_id, relationship_id, kind, week, label, body, at, provider, done_at, author_id)
    values (p.id, p.relationship_id, bm_pregnancy_item_save.kind, bm_pregnancy_item_save.week, coalesce(bm_pregnancy_item_save.label, ''),
      coalesce(bm_pregnancy_item_save.body, ''), bm_pregnancy_item_save.at, coalesce(bm_pregnancy_item_save.provider, ''),
      case when bm_pregnancy_item_save.done then now() end, auth.uid())
    on conflict (pregnancy_id, week) where kind = 'week_note' do update set body = excluded.body, updated_at = now()
    returning * into i;
  else
    update public.bm_pregnancy_items x set label = coalesce(bm_pregnancy_item_save.label, x.label), body = coalesce(bm_pregnancy_item_save.body, x.body),
      at = coalesce(bm_pregnancy_item_save.at, x.at), provider = coalesce(bm_pregnancy_item_save.provider, x.provider),
      done_at = case when bm_pregnancy_item_save.done is null then x.done_at when bm_pregnancy_item_save.done then coalesce(x.done_at, now()) else null end,
      updated_at = now()
    where x.id = bm_pregnancy_item_save.item_id and x.pregnancy_id = p.id returning * into i;
  end if;
  return i;
exception when check_violation then
  raise exception 'That entry isn''t valid.' using errcode = '22023';
end $$;

-- Heads-ups through the Inbox (contraception switch), at her 9 AM: period in 2 days, fertile window opens,
-- ovulation day, late period. Each fires once per day.
create function bm_private.cycle_headsups() returns void language plpgsql security definer set search_path = '' as $$
declare c record; st jsonb; tz text; today date; kind text; heading text; h uuid;
begin
  for c in select r.id rid, bm_private.member_with_role(r.id, 'wife') wife, bm_private.member_with_role(r.id, 'husband') husband
           from public.bm_relationships r where r.closed_at is null and r.engine_version = 2 loop
    continue when c.wife is null;
    tz := bm_private.member_tz(c.rid, c.wife);
    continue when extract(hour from now() at time zone tz) <> 9;
    perform set_config('request.jwt.claim.sub', c.wife::text, true);
    begin st := public.bm_cycle_status(c.wife); exception when others then continue; end;
    continue when not coalesce((st->>'has_history')::boolean, false);
    today := (st->>'today')::date; kind := null;
    if (st->>'predicted_start')::date = today + 2 then kind := 'period_soon'; heading := 'Period expected in 2 days';
    elsif (st->>'fertile_from')::date = today then kind := 'fertile_window'; heading := 'The fertile window opens today';
    elsif (st->>'predicted_ovulation')::date = today then kind := 'ovulation_day'; heading := 'Estimated ovulation day';
    elsif (st->>'late')::boolean then kind := 'late'; heading := 'Period is late — log it or take a test?';
    end if;
    continue when kind is null;
    foreach h in array array[c.wife, c.husband] loop
      perform bm_private.notify(c.rid, h, 'contraception_cycle', 'cycle', md5(c.rid::text || ':' || kind || ':' || today)::uuid, heading);
    end loop;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

select cron.schedule('bm-cycle-headsups', '5 * * * *', 'select bm_private.cycle_headsups()');

-- ---------------------------------------------------------------------------------------------
-- 6.10 Export / import (his account, Developer box)
-- ---------------------------------------------------------------------------------------------
-- categories: family_planning, diary, points, pet, tasks_history, system_log, profiles
create function public.bm_export(categories text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare rid uuid := bm_private.require_developer(); wife uuid; out jsonb := '{}'::jsonb; k text;
begin
  wife := bm_private.member_with_role(rid, 'wife');
  if coalesce(cardinality(categories), 0) = 0 then raise exception 'Choose what to export.' using errcode = '22023'; end if;
  foreach k in array categories loop
    if k not in ('family_planning','diary','points','pet','tasks_history','system_log','profiles') then raise exception 'Unknown category %', k using errcode = '22023'; end if;
  end loop;
  if 'family_planning' = any(categories) then
    out := out || jsonb_build_object('family_planning', jsonb_build_object(
      'cycle_days', (select coalesce(jsonb_agg(to_jsonb(c) - 'relationship_id' order by c.day), '[]') from public.bm_cycle_days c where c.relationship_id = rid),
      'cycle_status', public.bm_cycle_status(wife),
      -- A plain day-by-day list (date, period flow, symptoms, ovulation) that cycle trackers can read; the Flo file
      -- layout itself isn't published, so this is a generic format, not Flo's own.
      'cycle_days_simple', (select coalesce(jsonb_agg(jsonb_build_object('date', c.day, 'period', coalesce(c.flow, c.period_mark), 'symptoms', c.symptoms,
          'pain', c.pain, 'mucus', c.mucus, 'basal_temperature', c.temperature, 'ovulation_test', c.ovulation_test, 'signs', c.signs) order by c.day), '[]')
        from public.bm_cycle_days c where c.relationship_id = rid and c.subject_id = wife),
      'contraception_proposal', bm_private.contraception_state(rid),
      'contraception_methods', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.bm_contraception_methods x where x.relationship_id = rid),
      'contraception_adherence', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.bm_contraception_adherence x where x.relationship_id = rid),
      'pregnancy_tests', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.bm_pregnancy_tests x where x.relationship_id = rid),
      'pregnancies', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.bm_pregnancies x where x.relationship_id = rid),
      'pregnancy_items', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.bm_pregnancy_items x where x.relationship_id = rid)));
  end if;
  if 'diary' = any(categories) then
    out := out || jsonb_build_object('diary', jsonb_build_object(
      'days', (select coalesce(jsonb_agg(to_jsonb(x) order by x.day), '[]') from public.bm_diary_days x where x.relationship_id = rid),
      'raw_entries', public.bm_raw_entries('all', null, null, 200)));
  end if;
  if 'points' = any(categories) then
    out := out || jsonb_build_object('points', jsonb_build_object('balances', public.bm_balances(),
      'ledger', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.bm_points_ledger x where x.relationship_id = rid)));
  end if;
  if 'pet' = any(categories) then
    out := out || jsonb_build_object('pet', jsonb_build_object('status', public.bm_pet_status(),
      'token_ledger', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.bm_pet_token_ledger x where x.relationship_id = rid),
      'purchases', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.bm_pet_purchases x where x.relationship_id = rid)));
  end if;
  if 'tasks_history' = any(categories) then
    out := out || jsonb_build_object('tasks_history', jsonb_build_object(
      'tasks', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.bm_habits x where x.relationship_id = rid),
      'occurrences', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.bm_habit_occurrences x where x.relationship_id = rid and x.state <> 'open'),
      'penances', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.bm_punishments x where x.relationship_id = rid),
      'rewards', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.bm_rewards x where x.relationship_id = rid),
      'claims', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.bm_reward_claims x where x.relationship_id = rid),
      'petitions', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.bm_petitions x where x.relationship_id = rid)));
  end if;
  if 'system_log' = any(categories) then
    out := out || jsonb_build_object('system_log', public.bm_system_log('all', null, 200));
  end if;
  if 'profiles' = any(categories) then
    out := out || jsonb_build_object('profiles', (select coalesce(jsonb_agg(to_jsonb(p) - 'avatar_path'), '[]') from public.bm_intimacy_profiles p
      where bm_private.member_of(rid, p.user_id)));
  end if;
  perform bm_private.emit(rid, 'exported', 'relationship', rid, jsonb_build_object('categories', to_jsonb(categories)));
  return jsonb_build_object('exported_at', now(), 'categories', to_jsonb(categories)) || out;
end $$;

-- Import (cycle records for her, e.g. converted from a Flo export): preview → apply (merge) → undo.
-- payload: {"source": "flo", "days": [{date, flow?, period_mark?, symptoms?, pain?, mucus?, temperature?, ovulation_test?, signs?, notes?}]}
create table bm_private.import_batches (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  created_by uuid references auth.users(id) on delete set null,
  source text not null,
  days jsonb not null,
  preview jsonb not null,
  status text not null default 'previewed' check (status in ('previewed','applied','undone')),
  undo jsonb,
  snapshot_id bigint,
  created_at timestamptz not null default now()
);

alter table bm_private.import_batches enable row level security;

revoke all on bm_private.import_batches from public, anon, authenticated;

create function bm_private.import_day(d jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'period_mark', case when d->>'period_mark' in ('started','ended','none') then d->>'period_mark' end,
    'flow', case when lower(d->>'flow') in ('spotting','light','medium','heavy') then lower(d->>'flow') end,
    'symptoms', (select jsonb_agg(distinct s) from jsonb_array_elements_text(case when jsonb_typeof(d->'symptoms') = 'array' then d->'symptoms' else '[]' end) s
      where s in ('cramps','back_pain','headache','bloating','tender_breasts','fatigue','mood_swings','cravings','acne','nausea')),
    'pain', case when jsonb_typeof(d->'pain') = 'number' and (d->>'pain')::numeric between 0 and 10 then round((d->>'pain')::numeric) end,
    'mucus', case when d->>'mucus' in ('dry','sticky','creamy','egg_white') then d->>'mucus' end,
    'temperature', case when jsonb_typeof(d->'temperature') = 'number' and (d->>'temperature')::numeric between 34 and 43 then (d->>'temperature')::numeric end,
    'ovulation_test', case when d->>'ovulation_test' in ('positive','negative') then d->>'ovulation_test' end,
    'signs', (select jsonb_agg(distinct s) from jsonb_array_elements_text(case when jsonb_typeof(d->'signs') = 'array' then d->'signs' else '[]' end) s
      where s in ('mittelschmerz','libido_up','tender_breasts','spotting')),
    'notes', left(d->>'notes', 2000)))
$$;

create function public.bm_import_preview(payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare rid uuid := bm_private.require_developer(); wife uuid; v_days jsonb := '[]'; d jsonb; d_day date; clean jsonb; b uuid;
  conflicts jsonb := '[]'; skipped int := 0; fresh int := 0;
begin
  wife := bm_private.member_with_role(rid, 'wife');
  if jsonb_typeof(payload->'days') <> 'array' then raise exception 'Nothing to import: expected a list of days.' using errcode = '22023'; end if;
  if jsonb_array_length(payload->'days') > 20000 then raise exception 'Too many days in one import.' using errcode = '22023'; end if;
  for d in select * from jsonb_array_elements(payload->'days') loop
    d_day := bm_private.valid_day(d->>'date');
    clean := bm_private.import_day(d);
    if d_day is null or clean = '{}'::jsonb or d_day > now()::date + 1 then skipped := skipped + 1; continue; end if;
    v_days := v_days || jsonb_build_array(jsonb_build_object('date', d_day) || clean);
    if exists(select 1 from public.bm_cycle_days c where c.relationship_id = rid and c.subject_id = wife and c.day = d_day) then
      conflicts := conflicts || jsonb_build_array(jsonb_build_object('date', d_day, 'existing',
        (select to_jsonb(c) - 'id' - 'relationship_id' - 'subject_id' from public.bm_cycle_days c where c.relationship_id = rid and c.subject_id = wife and c.day = d_day),
        'incoming', clean));
    else fresh := fresh + 1; end if;
  end loop;
  insert into bm_private.import_batches(relationship_id, created_by, source, days, preview)
  values (rid, auth.uid(), left(coalesce(payload->>'source', 'file'), 40), v_days, '{}') returning id into b;
  update bm_private.import_batches set preview = jsonb_build_object('batch_id', b, 'days', jsonb_array_length(v_days), 'new_days', fresh,
    'conflicts', conflicts, 'skipped', skipped,
    'from', (select min((x->>'date')::date) from jsonb_array_elements(v_days) x), 'to', (select max((x->>'date')::date) from jsonb_array_elements(v_days) x))
  where id = b;
  return (select preview from bm_private.import_batches where id = b);
end $$;

-- overwrite: the conflicting dates he chose to replace; every other conflict keeps what is there (never silently).
create function public.bm_import_apply(batch_id uuid, overwrite date[] default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare rid uuid := bm_private.require_developer(); wife uuid; b bm_private.import_batches; d jsonb; d_day date; existing public.bm_cycle_days;
  added int := 0; replaced int := 0; kept int := 0; v_undo jsonb := '[]'; snap jsonb;
begin
  wife := bm_private.member_with_role(rid, 'wife');
  perform bm_private.lock_relationship(rid);
  select * into b from bm_private.import_batches x where x.id = batch_id and x.relationship_id = rid for update;
  if not found then raise exception 'That import is gone.' using errcode = '22023'; end if;
  if b.status <> 'previewed' then raise exception 'This import was already applied.' using errcode = '22023'; end if;
  snap := bm_private.take_snapshot('before import ' || batch_id);
  for d in select * from jsonb_array_elements(b.days) loop
    d_day := (d->>'date')::date;
    select * into existing from public.bm_cycle_days c where c.relationship_id = rid and c.subject_id = wife and c.day = d_day;
    if found and not (d_day = any(coalesce(overwrite, '{}'))) then kept := kept + 1; continue; end if;
    v_undo := v_undo || jsonb_build_array(jsonb_build_object('date', d_day, 'before', case when found then to_jsonb(existing) end));
    insert into public.bm_cycle_days(relationship_id, subject_id, day, period_mark, flow, symptoms, pain, mucus, temperature, ovulation_test, signs, notes, source, updated_by)
    values (rid, wife, d_day, d->>'period_mark', d->>'flow', coalesce((select array_agg(s) from jsonb_array_elements_text(d->'symptoms') s), '{}'),
      (d->>'pain')::smallint, d->>'mucus', (d->>'temperature')::numeric, d->>'ovulation_test',
      coalesce((select array_agg(s) from jsonb_array_elements_text(d->'signs') s), '{}'), coalesce(d->>'notes', ''), 'import', auth.uid())
    on conflict (relationship_id, subject_id, day) where subject_id is not null do update set
      period_mark = excluded.period_mark, flow = excluded.flow, symptoms = excluded.symptoms, pain = excluded.pain, mucus = excluded.mucus,
      temperature = excluded.temperature, ovulation_test = excluded.ovulation_test, signs = excluded.signs, notes = excluded.notes,
      source = 'import', updated_by = excluded.updated_by, updated_at = now();
    if existing.id is not null then replaced := replaced + 1; else added := added + 1; end if;
    existing := null;
  end loop;
  update bm_private.import_batches set status = 'applied', undo = v_undo, snapshot_id = (snap->>'id')::bigint where id = b.id;
  perform bm_private.emit(rid, 'imported', 'relationship', rid, jsonb_build_object('source', b.source, 'added', added, 'replaced', replaced, 'kept', kept));
  return jsonb_build_object('added', added, 'replaced', replaced, 'kept', kept, 'snapshot_id', snap->'id');
end $$;

-- Undo: imported-only days are removed (they were created by the import); replaced days get their old values back.
create function public.bm_import_undo(batch_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare rid uuid := bm_private.require_developer(); wife uuid; b bm_private.import_batches; u jsonb; restored int := 0; removed int := 0; before jsonb;
begin
  wife := bm_private.member_with_role(rid, 'wife');
  perform bm_private.lock_relationship(rid);
  select * into b from bm_private.import_batches x where x.id = batch_id and x.relationship_id = rid for update;
  if not found or b.status <> 'applied' then raise exception 'Nothing to undo.' using errcode = '22023'; end if;
  for u in select * from jsonb_array_elements(b.undo) loop
    before := u->'before';
    if before is null or before = 'null'::jsonb then
      delete from public.bm_cycle_day_history h using public.bm_cycle_days c
        where h.cycle_day_id = c.id and c.relationship_id = rid and c.subject_id = wife and c.day = (u->>'date')::date and c.source = 'import';
      delete from public.bm_cycle_days c where c.relationship_id = rid and c.subject_id = wife and c.day = (u->>'date')::date and c.source = 'import';
      removed := removed + 1;
    else
      update public.bm_cycle_days c set period_mark = before->>'period_mark', flow = before->>'flow',
        symptoms = coalesce((select array_agg(s) from jsonb_array_elements_text(before->'symptoms') s), '{}'), pain = (before->>'pain')::smallint,
        mucus = before->>'mucus', temperature = (before->>'temperature')::numeric, ovulation_test = before->>'ovulation_test',
        signs = coalesce((select array_agg(s) from jsonb_array_elements_text(before->'signs') s), '{}'), notes = coalesce(before->>'notes', ''),
        source = before->>'source', updated_by = auth.uid(), updated_at = now()
      where c.relationship_id = rid and c.subject_id = wife and c.day = (u->>'date')::date;
      restored := restored + 1;
    end if;
  end loop;
  update bm_private.import_batches set status = 'undone' where id = b.id;
  perform bm_private.emit(rid, 'import_undone', 'relationship', rid, jsonb_build_object('restored', restored, 'removed', removed));
  return jsonb_build_object('restored', restored, 'removed', removed);
end $$;

-- ---------------------------------------------------------------------------------------------
-- 6.11 Scott sees all (service role only; bm-host verifies the caller first)
-- Everything the couple has, both partners' private marks and notes included (owner's decision: Scott sees all).
-- Never the Get Pregnant choices: only whether both are ready, which both already know once it happens.
-- ---------------------------------------------------------------------------------------------
create function public.bm_scott_couple_data(caller uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rid uuid; me text; d jsonb;
begin
  select m.relationship_id, m.role into rid, me from public.bm_members m
    join public.bm_relationships r on r.id = m.relationship_id and r.closed_at is null where m.user_id = caller;
  if rid is null then return null; end if;
  -- Couples on the current app keep today's view (bm-host falls back to the caller-session reads); Scott sees all
  -- from the moment a couple switches, when the new app also tells both partners.
  if bm_private.engine_of(rid) <> 2 then return null; end if;
  perform set_config('request.jwt.claim.sub', caller::text, true);
  d := jsonb_build_object(
    'me', me,
    'members', (select jsonb_agg(jsonb_build_object('role', m.role, 'name', coalesce(p.display_name, ''))) from public.bm_members m
      left join public.bm_profiles p on p.user_id = m.user_id where m.relationship_id = rid),
    'profiles', (select jsonb_object_agg(m.role, to_jsonb(ip) - 'avatar_path' - 'user_id') from public.bm_members m
      join public.bm_intimacy_profiles ip on ip.user_id = m.user_id where m.relationship_id = rid),
    'balances', public.bm_balances(),
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('title', h.title, 'for', (select m.role from public.bm_members m where m.user_id = h.assigned_to),
        'points', h.points, 'active', h.active, 'frequency', h.frequency, 'penance', h.penance_title, 'deadline', h.deadline_enabled)), '[]')
      from (select * from public.bm_habits x where x.relationship_id = rid order by x.created_at desc limit 60) h),
    'task_days', (select coalesce(jsonb_agg(jsonb_build_object('task', h.title, 'due', o.due_at, 'state', o.state, 'outcome', o.outcome,
        'review', o.review_status, 'feedback', left(o.review_feedback, 300))), '[]')
      from (select * from public.bm_habit_occurrences x where x.relationship_id = rid and x.due_at > now() - interval '21 days' and x.due_at < now() + interval '1 day'
            order by x.due_at desc limit 100) o join public.bm_habits h on h.id = o.habit_id),
    'rewards', (select coalesce(jsonb_agg(jsonb_build_object('title', r.title, 'cost', r.cost, 'currency', r.currency, 'for',
        (select m.role from public.bm_members m where m.user_id = r.assigned_to), 'active', r.active, 'locked', r.locked)), '[]')
      from public.bm_rewards r where r.relationship_id = rid),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('reward', (select r.title from public.bm_rewards r where r.id = c.reward_id),
        'status', c.status, 'cost', c.cost, 'at', c.claimed_at)), '[]')
      from (select * from public.bm_reward_claims x where x.relationship_id = rid order by x.claimed_at desc limit 30) c),
    'penances', (select coalesce(jsonb_agg(jsonb_build_object('title', p.title, 'tier', p.tier, 'active', p.active,
        'served', exists(select 1 from public.bm_punishment_completions c where c.punishment_id = p.id))), '[]')
      from (select * from public.bm_punishments x where x.relationship_id = rid order by x.created_at desc limit 40) p),
    'petitions', (select coalesce(jsonb_agg(jsonb_build_object('kind', p.kind, 'status', p.status, 'verdict', p.verdict, 'note', p.note, 'at', p.created_at)), '[]')
      from (select * from public.bm_petitions x where x.relationship_id = rid order by x.created_at desc limit 20) p),
    'focus', (select f.body from public.bm_focus f where f.relationship_id = rid and f.ended_at is null),
    'obedience', public.bm_obedience_record(),
    'safeword_paused', bm_private.paused(rid),
    'house_rules', (select coalesce(jsonb_agg(jsonb_build_object('title', x.title, 'body', left(x.body, 400), 'status', x.status)), '[]')
      from public.bm_house_rules x where x.relationship_id = rid),
    'reminders', (select coalesce(jsonb_agg(jsonb_build_object('title', y.title, 'by', (select m.role from public.bm_members m where m.user_id = y.author_id),
        'time', y.time, 'repeat', y.repeat, 'status', y.status)), '[]') from public.bm_reminders y where y.relationship_id = rid and y.status = 'active'),
    'pet', public.bm_pet_status(),
    'check_ins', (select coalesce(jsonb_agg(to_jsonb(c) - 'relationship_id' - 'photo' order by c.shared_at desc), '[]')
      from (select * from public.bm_check_ins x where x.relationship_id = rid order by x.shared_at desc limit 10) c),
    'diary', public.bm_raw_entries('all', null, null, 60),
    'cycle', public.bm_cycle_status(null),
    'cycle_days', (select coalesce(jsonb_agg(to_jsonb(c) - 'id' - 'relationship_id' - 'test_photo' order by c.day desc), '[]')
      from (select * from public.bm_cycle_days x where x.relationship_id = rid and x.day > now()::date - 120 order by x.day desc) c),
    'contraception', jsonb_build_object('plan', (bm_private.contraception_state(rid))->'proposal',
      'methods', (select coalesce(jsonb_agg(jsonb_build_object('method', x.method, 'status', x.status, 'owner', (select m.role from public.bm_members m where m.user_id = x.owner_id),
        'next_due', x.next_due)), '[]') from public.bm_contraception_methods x where x.relationship_id = rid)),
    'pregnancy', jsonb_build_object(
      'both_ready', exists(select 1 from public.bm_pregnancy_plans p where p.relationship_id = rid and p.closed_at is null),
      'trying', exists(select 1 from public.bm_trying_mode t where t.relationship_id = rid and t.active),
      'tests', (select coalesce(jsonb_agg(jsonb_build_object('day', t.day, 'result', t.result)), '[]') from public.bm_pregnancy_tests t where t.relationship_id = rid),
      'tracking', (select to_jsonb(p) - 'relationship_id' from public.bm_pregnancies p where p.relationship_id = rid and p.status <> 'ended')),
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'category', p.category,
        'marks', (select jsonb_object_agg(m.role, jsonb_build_object('status', s.status, 'rating', s.rating)) from public.bm_position_status s
                  join public.bm_members m on m.user_id = s.user_id and m.relationship_id = rid where s.position_id = p.id and s.relationship_id = rid),
        'notes', (select jsonb_agg(jsonb_build_object('by', n.author_role, 'private', n.is_private, 'body', left(n.body, 300))) from public.bm_position_notes n
                  where n.position_id = p.id and n.relationship_id = rid))), '[]')
      from public.bm_positions p where (p.relationship_id is null or p.relationship_id = rid)
        and (exists(select 1 from public.bm_position_status s where s.position_id = p.id and s.relationship_id = rid)
          or exists(select 1 from public.bm_position_notes n where n.position_id = p.id and n.relationship_id = rid))),
    'live_sessions', (select coalesce(jsonb_agg(jsonb_build_object('title', s.title, 'at', s.started_at, 'end', s.end_reason, 'summary', s.summary)), '[]')
      from (select * from public.bm_live_sessions x where x.relationship_id = rid and x.status = 'ended' order by x.started_at desc limit 5) s),
    'media', jsonb_build_object('body_items', (select count(*) from public.bm_body_media x where x.relationship_id = rid),
      'albums', (select coalesce(jsonb_agg(jsonb_build_object('title', a.title, 'items', (select count(*) from public.bm_media_items i where i.album_id = a.id))), '[]')
        from public.bm_media_albums a where a.relationship_id = rid and not a.archived)),
    'scott_reports', (select coalesce(jsonb_agg(jsonb_build_object('at', x.generated_at, 'report', left(x.report, 1500))), '[]')
      from (select * from public.bm_scott_reports y where y.relationship_id = rid order by y.created_at desc limit 2) x));
  perform set_config('request.jwt.claim.sub', '', true);
  return d;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Privileges, RLS, realtime
-- ---------------------------------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['bm_contraception_methods','bm_contraception_adherence','bm_trying_mode','bm_pregnancy_tests','bm_pregnancies','bm_pregnancy_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy members_read on public.%I for select to authenticated using (bm_private.role_in(relationship_id) is not null)', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;

alter publication supabase_realtime add table public.bm_media_albums, public.bm_media_items;

revoke all on function bm_private.log_category(uuid, text, text, uuid), bm_private.require_developer(), bm_private.period_starts(uuid, uuid),
  bm_private.cycle_headsups(), bm_private.import_day(jsonb) from public, anon, authenticated;

revoke all on function public.bm_system_log(text, timestamptz, integer), public.bm_album_save(uuid, text, boolean),
  public.bm_album_add(uuid, text, text, text), public.bm_album_remove(uuid), public.bm_dev_inspect(), public.bm_dev_resync(),
  public.bm_cycle_status(uuid), public.bm_contraception_method_save(uuid, text, text, text, date, integer, text),
  public.bm_contraception_log(uuid, date, text, text), public.bm_trying_set(boolean), public.bm_pregnancy_test_log(date, text, text),
  public.bm_pregnancy_start(uuid, date, date), public.bm_pregnancy_update(uuid, text, date),
  public.bm_pregnancy_item_save(uuid, uuid, text, integer, text, text, timestamptz, text, boolean), public.bm_export(text[]),
  public.bm_import_preview(jsonb), public.bm_import_apply(uuid, date[]), public.bm_import_undo(uuid), public.bm_scott_couple_data(uuid)
  from public, anon, authenticated;

grant execute on function public.bm_system_log(text, timestamptz, integer), public.bm_album_save(uuid, text, boolean),
  public.bm_album_add(uuid, text, text, text), public.bm_album_remove(uuid), public.bm_dev_inspect(), public.bm_dev_resync(),
  public.bm_cycle_status(uuid), public.bm_contraception_method_save(uuid, text, text, text, date, integer, text),
  public.bm_contraception_log(uuid, date, text, text), public.bm_trying_set(boolean), public.bm_pregnancy_test_log(date, text, text),
  public.bm_pregnancy_start(uuid, date, date), public.bm_pregnancy_update(uuid, text, date),
  public.bm_pregnancy_item_save(uuid, uuid, text, integer, text, text, timestamptz, text, boolean), public.bm_export(text[]),
  public.bm_import_preview(jsonb), public.bm_import_apply(uuid, date[]), public.bm_import_undo(uuid)
  to authenticated;

grant execute on function public.bm_scott_couple_data(uuid) to service_role;

notify pgrst, 'reload schema';
