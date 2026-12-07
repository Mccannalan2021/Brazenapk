-- Reminder ticks undone on the current app came back after the switch (Backend task d6547b9d54).
-- On the current app a daily reminder's ticked days live in its note's `done` list, which keeps the last 60 ticks.
-- The copy into bm_reminder_completions (20261022130000) only ever added days, so a day ticked and then unticked stayed
-- ticked in the table. After bm_engine_upgrade the new app reads ticks from the table, so the reminder showed as done.
-- Fix: whenever a daily-reminder note is copied (every current-app write, and the switch's final copy), copied days the
-- note no longer has are removed, but only:
--   - for couples still on the current app (after the switch the table is the record and the note is frozen);
--   - where the note still covers that day: once its list may have been trimmed (50 or more entries; the app keeps 60
--     and an untick only ever removes today), days older than its oldest entry are history and stay;
--   - if the day was never paid, in points or Pet Tokens: a paid day is permanent (and a locked reminder can't be
--     unticked on the current app anyway).
-- bm_private.sync_note_safe is 20261022140000's exactly, plus one line (a repository test compares the two).
-- A one-time pass applies the same rule to the copies made so far. On development on 2026-10-22 it removes nothing (no
-- couple on the current app has an unticked day left in the table), so it takes a snapshot only if it would remove one.
-- Rollback (new migration): re-create sync_note_safe from 20261022140000 and drop bm_private.reminder_unticks. Removed
-- rows, if any, are in that snapshot.

create function bm_private.reminder_unticks(n public.bm_notes) returns integer
language plpgsql security definer set search_path = '' as $$
declare j jsonb; done date[]; total integer; k integer;
begin
  if bm_private.note_type(n.body) is distinct from 'daily-reminder' or coalesce(bm_private.engine_of(n.relationship_id), 1) <> 1
     or not exists(select 1 from public.bm_reminders y where y.id = n.id) then
    return 0;
  end if;
  j := bm_private.note_json(n.body);
  select coalesce(array_agg(v.day order by v.day) filter (where v.day is not null), '{}'), count(*) into done, total
    from (select bm_private.valid_day(x) as day
          from jsonb_array_elements_text(case when jsonb_typeof(j->'done') = 'array' then j->'done' else '[]'::jsonb end) x) v;
  delete from public.bm_reminder_completions c
   where c.reminder_id = n.id
     and not (c.day = any(done))
     and (total < 50 or c.day > done[1])
     and not exists(select 1 from public.bm_points_ledger l where l.relationship_id = c.relationship_id
                    and l.idempotency_key = 'reminder:' || c.reminder_id || ':' || to_char(c.day, 'YYYY-MM-DD'))
     and not exists(select 1 from public.bm_pet_token_ledger t where t.relationship_id = c.relationship_id
                    and t.idempotency_key = 'reminder:' || c.reminder_id || ':' || to_char(c.day, 'YYYY-MM-DD'));
  get diagnostics k = row_count;
  return k;
end $$;

-- The copy marks itself so the real tables' rules and events stay out of its way.
create or replace function bm_private.sync_note_safe(n public.bm_notes) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('bm.syncing', 'on', true);
  perform bm_private.sync_note(n);
  perform bm_private.reminder_unticks(n);
  perform set_config('bm.syncing', 'off', true);
exception when others then
  perform set_config('bm.syncing', 'off', true);
  insert into bm_private.notes_unparsed(note_id, relationship_id, note_type, reason)
  values (n.id, n.relationship_id, coalesce(bm_private.note_type(n.body), '?'), left('copy failed: ' || sqlerrm, 300))
  on conflict (note_id) do update set reason = excluded.reason, recorded_at = now();
end $$;

revoke all on function bm_private.reminder_unticks(public.bm_notes) from public, anon, authenticated;

-- The copies made so far: count first (rolled back), snapshot only if something will go, then remove.
do $$
declare n public.bm_notes; k integer := 0; removed integer := 0;
begin
  perform set_config('bm.syncing', 'on', true);
  begin
    for n in select * from public.bm_notes x where bm_private.note_type(x.body) = 'daily-reminder' loop
      k := k + bm_private.reminder_unticks(n);
    end loop;
    raise exception using errcode = 'BMDRY';
  exception when sqlstate 'BMDRY' then null;
  end;
  if k > 0 then
    perform bm_private.take_snapshot('before the reminder untick fix');
    for n in select * from public.bm_notes x where bm_private.note_type(x.body) = 'daily-reminder' loop
      removed := removed + bm_private.reminder_unticks(n);
    end loop;
  end if;
  perform set_config('bm.syncing', 'off', true);
  raise notice 'reminder untick fix: % copied tick(s) removed', removed;
end $$;
