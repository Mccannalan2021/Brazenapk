-- Chat with a stranger: messages delete every day at 6am (owner 2026-10-26).
--   1) bm_private.stranger_chat_sweep(): for each couple with messages, deletes every message sent before the most
--      recent 6:00 in the couple's time zone (the husband's bm_private.member_tz, else the wife's; 'UTC' when none is
--      known), plus the chat's inbox items raised before then. Each run computes that cutoff, so a late or missed run
--      still clears exactly the right messages, and a message sent at 5:59 goes at 6:00. The delete reaches the app
--      through Realtime (delete events carry only the id), so an open chat empties at once.
--   2) pg_cron runs it every 15 minutes ("bm-stranger-wipe"), so zones with :30 and :45 offsets are cleared within a
--      quarter hour of their 6am. Couples without messages cost one index probe.
--   3) Snapshots (bm_private.take_snapshot, re-created from 20261022200300 with one change) skip
--      bm_stranger_messages, so a wiped message never survives in bm_backup. No snapshot has been taken since the table
--      was created (latest 2026-10-24), so there is nothing to purge. The API app's safety copies use a fixed table
--      list without this table.
-- The warning settings (bm_private.stranger_chat_warned) are kept; only messages and their inbox items go.
-- Rollback (new migration): select cron.unschedule('bm-stranger-wipe'); drop function bm_private.stranger_chat_sweep();
-- re-create bm_private.take_snapshot from 20261022200300. Wiped messages can't be brought back.

-- 1) The sweep.
create function bm_private.stranger_chat_sweep() returns integer
language plpgsql security definer set search_path='' as $$
declare c record; cutoff timestamptz; n integer; total integer:=0;
begin
  for c in
    select r.id as rid,
      bm_private.member_tz(r.id,(select m.user_id from public.bm_members m where m.relationship_id=r.id
                                 order by (m.role='husband') desc limit 1)) as tz
    from public.bm_relationships r
    where exists(select 1 from public.bm_stranger_messages x where x.relationship_id=r.id)
       or exists(select 1 from public.bm_notifications x where x.relationship_id=r.id and x.kind='journal_stranger_message')
  loop
    -- The latest 6:00 local time at or before now.
    cutoff:=(date_trunc('day',(now() at time zone c.tz)-interval '6 hours')+interval '6 hours') at time zone c.tz;
    delete from public.bm_stranger_messages x where x.relationship_id=c.rid and x.created_at<cutoff;
    get diagnostics n=row_count;
    total:=total+n;
    delete from public.bm_notifications x
    where x.relationship_id=c.rid and x.kind='journal_stranger_message' and x.created_at<cutoff;
  end loop;
  return total;
end $$;

revoke all on function bm_private.stranger_chat_sweep() from public, anon, authenticated;

-- 2) Every 15 minutes.
select cron.schedule('bm-stranger-wipe','*/15 * * * *','select bm_private.stranger_chat_sweep()');

-- 3) Snapshots leave the stranger chat out.
create or replace function bm_private.take_snapshot(label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare sid bigint; t text; live bigint; copied bigint; stored bigint; acc jsonb := '{}'::jsonb;
begin
  insert into bm_backup.snapshots(label) values (take_snapshot.label) returning id into sid;
  for t in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p') and c.relname like 'bm\_%' escape '\'
      and c.relname <> 'bm_stranger_messages'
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
