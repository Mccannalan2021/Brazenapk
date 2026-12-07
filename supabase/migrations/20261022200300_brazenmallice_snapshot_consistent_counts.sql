-- bm_private.take_snapshot copied each table and then counted it in a second statement. Under READ COMMITTED every
-- statement sees the data as of its own start, so one row committed by someone else in between (a partner using the
-- app) made a complete copy look incomplete and the snapshot refused itself ("copied 2967 of 2968 rows", seen
-- 2026-10-22 during a test switch). Snapshots run before every phase migration and before each couple's switch, so on
-- a busy database those failed at random (safely: nothing was changed, but they had to be retried).
-- Now the rows are copied and counted in one statement (one view of the table), and what was stored is checked against
-- that count. Same snapshot contents and same refusal when a copy is really incomplete.
-- Rollback (new migration): re-create bm_private.take_snapshot from 20261022120000.

create or replace function bm_private.take_snapshot(label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare sid bigint; t text; live bigint; copied bigint; stored bigint; acc jsonb := '{}'::jsonb;
begin
  insert into bm_backup.snapshots(label) values (take_snapshot.label) returning id into sid;
  for t in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p') and c.relname like 'bm\_%' escape '\'
    order by c.relname
  loop
    execute format('with src as (select to_jsonb(x) as j from public.%I x), '
      || 'ins as (insert into bm_backup.snapshot_rows(snapshot_id,table_name,row_data) select %s,%L,src.j from src returning 1) '
      || 'select (select count(*) from src), (select count(*) from ins)', t, sid, t) into live, copied;
    select count(*) into stored from bm_backup.snapshot_rows r where r.snapshot_id = sid and r.table_name = t;
    if live <> copied or copied <> stored then
      raise exception 'Snapshot % of % copied % of % rows', sid, t, stored, live;
    end if;
    acc := acc || jsonb_build_object(t, live);
  end loop;
  update bm_backup.snapshots set counts = acc where id = sid;
  return jsonb_build_object('id', sid, 'label', take_snapshot.label, 'counts', acc);
end $$;

revoke all on function bm_private.take_snapshot(text) from public, anon, authenticated;
