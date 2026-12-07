-- The rename helper leaves Chat with a stranger alone. bm_private.rename_word_in_couples (20261026200100) copies every row
-- it renames into bm_backup first; Chat with a stranger is wiped every morning and kept out of bm_backup on purpose
-- (20261026140000), so a later rename must not copy a chat message there. Re-created from 20261026200100 with
-- bm_stranger_messages added to the tables it skips; nothing else changes. The rename that already ran
-- (20261026200100) matched no chat message, so no data changes here and nothing needs purging from bm_backup.
-- Backend-only, as before. Rollback (new migration): re-create bm_private.rename_word_in_couples from 20261026200100.

create or replace function bm_private.rename_word_in_couples(rids uuid[], old_word text, new_word text, keep_if text, label text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  members uuid[]; sid bigint; t record; scope text; cond text; sets text; n bigint; m bigint; stored bigint;
  acc jsonb := '{}'::jsonb; total bigint := 0;
  -- Bug reports and their status events describe changes to the app, this rename included, so they keep their words.
  -- Chat with a stranger is wiped every morning and kept out of bm_backup (20261026140000), so it isn't copied here.
  skip constant text[] := array['bm_bug_reports', 'bm_bug_status_events', 'bm_stranger_messages'];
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

revoke all on function bm_private.rename_word_in_couples(uuid[], text, text, text, text) from public, anon, authenticated;
