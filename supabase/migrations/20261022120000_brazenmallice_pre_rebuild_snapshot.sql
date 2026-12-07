-- Pre-rebuild safety snapshot. Before the flow rebuild (docs/rebuild/README.md) changes any table, every row of every
-- public bm_* table is copied, as JSON, into the backend-only schema bm_backup, and the per-table counts are verified
-- against the live tables in the same transaction (the migration fails and nothing is applied if any count differs).
-- Later phases call bm_private.take_snapshot('<label>') again before each data move, so each step has a restore point.
-- Nobody but the backend can read bm_backup: no grants to anon/authenticated, RLS on with no policies.
-- Storage files are not copied (they are never deleted by the rebuild); auth.users stays in Auth.
-- Additive, no live rows change. Rollback (new migration): drop schema bm_backup cascade and the two functions.
-- Restore (per table, by a developer, after review): bm_private.snapshot_rows(<snapshot id>, '<table>') returns the rows.

create schema if not exists bm_backup;

revoke all on schema bm_backup from public, anon, authenticated;

create table bm_backup.snapshots (
  id bigint generated always as identity primary key,
  label text not null check (length(label) between 1 and 80),
  taken_at timestamptz not null default now(),
  counts jsonb not null default '{}'::jsonb
);

create table bm_backup.snapshot_rows (
  snapshot_id bigint not null references bm_backup.snapshots(id),
  table_name text not null,
  row_data jsonb not null
);

create index on bm_backup.snapshot_rows(snapshot_id, table_name);

alter table bm_backup.snapshots enable row level security;

alter table bm_backup.snapshot_rows enable row level security;

revoke all on all tables in schema bm_backup from public, anon, authenticated;

revoke all on all sequences in schema bm_backup from public, anon, authenticated;

-- Copies every public bm_* base table and verifies the copied counts. Returns {id, label, counts}.
create function bm_private.take_snapshot(label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare sid bigint; t text; live bigint; copied bigint; acc jsonb := '{}'::jsonb;
begin
  insert into bm_backup.snapshots(label) values (take_snapshot.label) returning id into sid;
  for t in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p') and c.relname like 'bm\_%' escape '\'
    order by c.relname
  loop
    execute format('insert into bm_backup.snapshot_rows(snapshot_id,table_name,row_data) select %s,%L,to_jsonb(x) from public.%I x', sid, t, t);
    execute format('select count(*) from public.%I', t) into live;
    select count(*) into copied from bm_backup.snapshot_rows r where r.snapshot_id = sid and r.table_name = t;
    if live <> copied then
      raise exception 'Snapshot % of % copied % of % rows', sid, t, copied, live;
    end if;
    acc := acc || jsonb_build_object(t, live);
  end loop;
  update bm_backup.snapshots set counts = acc where id = sid;
  return jsonb_build_object('id', sid, 'label', take_snapshot.label, 'counts', acc);
end $$;

-- Read back one table of one snapshot (for verification or a reviewed restore).
create function bm_private.snapshot_rows(snapshot bigint, table_name text) returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select r.row_data from bm_backup.snapshot_rows r where r.snapshot_id = snapshot and r.table_name = snapshot_rows.table_name
$$;

revoke all on function bm_private.take_snapshot(text), bm_private.snapshot_rows(bigint, text) from public, anon, authenticated;

select bm_private.take_snapshot('pre-rebuild 2026-10-22');
