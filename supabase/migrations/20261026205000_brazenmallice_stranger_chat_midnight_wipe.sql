-- Chat with a stranger: the daily wipe moves from 6am to midnight (owner 2026-10-26, "Apply midnight").
-- bm_private.stranger_chat_sweep, re-created from 20261026140000 with one change: the cutoff is the couple's latest
-- local midnight (same time zone rule: the husband's bm_private.member_tz, else the wife's, else 'UTC'), so every
-- message sent before today's midnight goes, along with the chat's inbox items from before then. The cron job
-- bm-stranger-wipe (every 15 minutes) and the snapshot exclusion are unchanged. The first run after this applies
-- clears everything sent before the couple's latest midnight.
-- Rollback (new migration): re-create bm_private.stranger_chat_sweep from 20261026140000. Wiped messages can't be
-- brought back.

create or replace function bm_private.stranger_chat_sweep() returns integer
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
    -- The latest midnight local time at or before now.
    cutoff:=date_trunc('day',now() at time zone c.tz) at time zone c.tz;
    delete from public.bm_stranger_messages x where x.relationship_id=c.rid and x.created_at<cutoff;
    get diagnostics n=row_count;
    total:=total+n;
    delete from public.bm_notifications x
    where x.relationship_id=c.rid and x.kind='journal_stranger_message' and x.created_at<cutoff;
  end loop;
  return total;
end $$;
