-- "Rename 'Hoe' to 'sadboi' everywhere" (her request from the developer menu, 2026-10-25, passed on by the owner
-- 2026-10-26: all app copy, her role_title, task and reward titles, and old diary/calendar text). Her custom title was
-- already "sadboi"; this changes what is stored.
--   1) bm_intimacy_profiles.role_title: the preset "Hoe" becomes "sadboi" on every profile that has it (on development,
--      only hers), backed up first; the CHECK now allows Wife, Slave, Sub and sadboi.
--   2) In every saved text of each couple whose Wife's role_title is "Hoe" (on development one couple, elsewhere none):
--      the word "Hoe" becomes "sadboi". Tasks, Good Girl demands, rewards, penances, favours, diary and calendar
--      entries, Us entries, questions, focus, thread replies, reward requests, inbox items, the Diary's activity
--      history, the older note copies (bm_notes) and the bots' memory notes of both partners.
--        - Whole words only ("shoe", "hoed" stay); "Hoe’s"/"Hoe's" become "sadboi’s"/"sadboi's"; ALL-CAPS "HOE" becomes
--          "SADBOI" ("REWARD IDEAS FOR SADBOI:"); every other spelling becomes "sadboi", the way she writes it.
--        - Kept as written: any text about changing the name from Hoe (it contains "name from hoe": his task "Change
--          name from hoe" with its description, its Diary lines and inbox item, and his reply "…name from hoe :)"),
--          which the rename would turn into nonsense; and the bug reports with their status events, which describe
--          this very change.
--   3) bm_private.rename_word(t, old_word, new_word) and bm_private.rename_word_in_couples(rids, old_word, new_word,
--      keep_if, label) do the work, so the suite can test them on its own couple and a later rename is one call.
--      Backend-only (no grants).
-- Silent: under bm.syncing, the backend-copy switch every record and assignment guard and event trigger honours,
-- nothing is logged, nobody is notified, no updated_at moves and no occurrence is rebuilt. bm_notes' triggers don't
-- know bm.syncing (its fence refuses any edit of a switched couple's structured notes), so its one update runs with
-- session_replication_role = replica, which pauses user triggers until it is set back right after. Push and email
-- triggers fire only when created_at / read_at change, which nothing here touches. Her profile's updated_at moves.
-- Data preservation: before anything changes, each row that will change is copied into bm_backup (snapshot label
-- "before Hoe → sadboi 2026-10-26"), the copy counted against the rows changed in the same transaction, and a second
-- pass must find nothing left to rename; otherwise the migration fails and nothing is applied.
-- Restore (by a developer, after review): for each table in that snapshot, set its text and jsonb columns back from
-- bm_private.snapshot_rows(<id>, '<table>') (matched on the row's id, or user_id for profiles and bot memory), with
-- bm.syncing on, and with session_replication_role = replica for bm_notes; then re-add 'Hoe' to the CHECK.
-- Rollback of the CHECK alone (new migration): drop bm_intimacy_profiles_role_title_check and add it back with
-- ('Wife','Slave','Sub','Hoe','sadboi'). The two functions can stay.

-- 1) Whole-word rename in one text. ALL-CAPS stays all caps; any other spelling becomes new_word as given. A "\n",
-- "\r" or "\t" escape right before the word counts as a break, so JSON text (jsonb and the notes' JSON bodies) is
-- renamed like plain text.
create function bm_private.rename_word(t text, old_word text, new_word text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if old_word is null or old_word !~ '^[[:alpha:]]+$' or new_word is null or new_word !~ '^[[:alnum:]][[:alnum:] ]*$' then
    raise exception 'rename_word: old_word must be letters and new_word letters, digits or spaces' using errcode = '22023';
  end if;
  return regexp_replace(
    regexp_replace(t, '(^|[^[:alnum:]_]|\\[nrt])' || upper(old_word) || '(?![[:alnum:]_])', '\1' || upper(new_word), 'g'),
    '(^|[^[:alnum:]_]|\\[nrt])' || old_word || '(?![[:alnum:]_])', '\1' || new_word, 'gi');
end $$;

-- 2) The rename across every saved text of some couples: their rows in each public bm_* table with relationship_id,
-- and both partners' rows in the tables keyed only by user_id (profiles, intimacy profiles, bot memory). A text or
-- jsonb value matching keep_if (case-insensitive) is left as it is, and so are columns holding storage paths, app links
-- and keys (photo, *_path, *url, link, *_key, token) and the title presets (role_title, husband_title).
-- Returns {snapshot, tables: {name: rows}, total}.
create function bm_private.rename_word_in_couples(rids uuid[], old_word text, new_word text, keep_if text, label text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  members uuid[]; sid bigint; t record; scope text; cond text; sets text; n bigint; m bigint; stored bigint;
  acc jsonb := '{}'::jsonb; total bigint := 0;
  -- Bug reports and their status events describe changes to the app, this rename included, so they keep their words.
  skip constant text[] := array['bm_bug_reports', 'bm_bug_status_events'];
  -- Storage paths, app links and keys are references, not words; the title presets are changed on their own.
  keys constant text := '(path|photo|url|link|_key|token)$|^(role|husband)_title$';
begin
  perform bm_private.rename_word('', old_word, new_word);  -- checks the two words
  if coalesce(cardinality(rids), 0) = 0 then
    return jsonb_build_object('snapshot', null, 'tables', '{}'::jsonb, 'total', 0);
  end if;
  select coalesce(array_agg(x.user_id), '{}') into members from public.bm_members x where x.relationship_id = any(rids);
  insert into bm_backup.snapshots(label) values (left(coalesce(nullif(btrim(label), ''), 'rename'), 80)) returning id into sid;
  perform set_config('bm.syncing', 'on', true);
  for t in
    select c.table_name, bool_or(c.column_name = 'relationship_id') as by_rel,
      array_agg(c.column_name::text order by c.ordinal_position) filter (where c.data_type in ('text', 'jsonb') and c.column_name !~ keys) as cols,
      array_agg(c.data_type::text order by c.ordinal_position) filter (where c.data_type in ('text', 'jsonb') and c.column_name !~ keys) as types
    from information_schema.columns c
    join information_schema.tables b on b.table_schema = c.table_schema and b.table_name = c.table_name and b.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.table_name like 'bm\_%' and c.table_name <> all(skip) and c.is_generated = 'NEVER'
    group by c.table_name
    having bool_or(c.column_name in ('relationship_id', 'user_id')) and bool_or(c.data_type in ('text', 'jsonb') and c.column_name !~ keys)
    order by c.table_name
  loop
    scope := case when t.by_rel then 'x.relationship_id = any($1)' else 'x.user_id = any($2)' end;
    -- Each column's renamed value: kept when it matches keep_if, else renamed (jsonb through its text form).
    select string_agg(format('x.%1$I is distinct from %2$s', c.col, c.expr), ' or '),
           string_agg(format('%1$I = %2$s', c.col, c.expr), ', ')
      into cond, sets
    from (select u.col, case when u.typ = 'jsonb'
            then format('case when $5 is not null and x.%1$I::text ~* $5 then x.%1$I else bm_private.rename_word(x.%1$I::text, $3, $4)::jsonb end', u.col)
            else format('case when $5 is not null and x.%1$I ~* $5 then x.%1$I else bm_private.rename_word(x.%1$I, $3, $4) end', u.col) end as expr
          from unnest(t.cols, t.types) as u(col, typ)) c;
    execute format('insert into bm_backup.snapshot_rows(snapshot_id, table_name, row_data) select %s, %L, to_jsonb(x) from public.%I x where %s and (%s)',
      sid, t.table_name, t.table_name, scope, cond)
      using rids, members, old_word, new_word, keep_if;
    get diagnostics n = row_count;
    if n = 0 then continue; end if;
    -- bm_notes' guards and fence don't know bm.syncing: pause its user triggers for this one statement.
    if t.table_name = 'bm_notes' then execute 'set local session_replication_role = replica'; end if;
    execute format('update public.%I x set %s where %s and (%s)', t.table_name, sets, scope, cond)
      using rids, members, old_word, new_word, keep_if;
    get diagnostics m = row_count;
    if t.table_name = 'bm_notes' then execute 'set local session_replication_role = origin'; end if;
    if m <> n then raise exception 'rename: % backed up % rows but changed %', t.table_name, n, m; end if;
    -- Nothing left to rename in this table.
    execute format('select count(*) from public.%I x where %s and (%s)', t.table_name, scope, cond)
      into m using rids, members, old_word, new_word, keep_if;
    if m <> 0 then raise exception 'rename: % still has % rows to rename', t.table_name, m; end if;
    acc := acc || jsonb_build_object(t.table_name, n);
    total := total + n;
  end loop;
  perform set_config('bm.syncing', 'off', true);
  select count(*) into stored from bm_backup.snapshot_rows r where r.snapshot_id = sid;
  if stored <> total then raise exception 'rename: snapshot % holds % rows, % changed', sid, stored, total; end if;
  update bm_backup.snapshots s set counts = acc where s.id = sid;
  return jsonb_build_object('snapshot', sid, 'tables', acc, 'total', total);
end $$;

revoke all on function bm_private.rename_word(text, text, text), bm_private.rename_word_in_couples(uuid[], text, text, text, text)
  from public, anon, authenticated;

-- 3) Rename in every couple whose Wife is "Hoe".
do $$
declare r jsonb;
begin
  r := bm_private.rename_word_in_couples(
    (select coalesce(array_agg(distinct m.relationship_id), '{}') from public.bm_members m
       join public.bm_relationships x on x.id = m.relationship_id and x.closed_at is null
       join public.bm_intimacy_profiles p on p.user_id = m.user_id
     where m.role = 'wife' and p.role_title = 'Hoe'),
    'hoe', 'sadboi', 'name from hoe', 'before Hoe → sadboi 2026-10-26');
  raise notice 'Hoe → sadboi: %', r;
end $$;

-- 4) The preset itself, last, so the CHECK's brief exclusive lock on profiles is held only for this: every profile on
-- "Hoe" (on development, hers) gets "sadboi", backed up first, and the CHECK takes sadboi in place of Hoe.
alter table public.bm_intimacy_profiles drop constraint bm_intimacy_profiles_role_title_check;

do $$
declare sid bigint; n bigint;
begin
  if not exists(select 1 from public.bm_intimacy_profiles p where p.role_title = 'Hoe') then return; end if;
  insert into bm_backup.snapshots(label) values ('before Hoe → sadboi preset 2026-10-26') returning id into sid;
  insert into bm_backup.snapshot_rows(snapshot_id, table_name, row_data)
    select sid, 'bm_intimacy_profiles', to_jsonb(p) from public.bm_intimacy_profiles p where p.role_title = 'Hoe';
  get diagnostics n = row_count;
  update bm_backup.snapshots s set counts = jsonb_build_object('bm_intimacy_profiles', n) where s.id = sid;
  update public.bm_intimacy_profiles p set role_title = 'sadboi' where p.role_title = 'Hoe';
end $$;

alter table public.bm_intimacy_profiles add constraint bm_intimacy_profiles_role_title_check
  check (role_title in ('Wife','Slave','Sub','sadboi'));

notify pgrst, 'reload schema';
