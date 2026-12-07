-- The Good Girl level is saved on every slider release. Each save wrote a bm_activity row so the app's live
-- bar could notice it, which crowded Home's recent-activity list with hidden rows. The app now follows the
-- level through Realtime on bm_notes (published in 20261017140000), so level saves no longer log activity.
-- Rollback (new migration): restore bm_private.note_event from 20261015034246.
create or replace function bm_private.note_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.bm_relationships where id = new.relationship_id and closed_at is not null) then return new; end if;
  if bm_private.note_type(new.body) in ('house-settings', 'house-rule', 'bug-report', 'bug-status', 'quote',
    'quote-reply', 'submission', 'penance-submission', 'penance-review', 'us-entry', 'scott-report',
    'daily-reminder', 'reminder-approval', 'husband-task', 'husband-task-done', 'wifely-favour',
    'favour-claim', 'favour-given', 'good-girl-level') then
    return new;
  end if;
  perform bm_private.emit(new.relationship_id, case tg_op when 'INSERT' then 'note_created' else 'note_updated' end,
    'note', new.id, jsonb_build_object('title', new.title));
  return new;
end $$;

revoke all on function bm_private.note_event() from public, anon, authenticated;
