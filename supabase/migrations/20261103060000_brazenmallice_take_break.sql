-- Take a break (backend task 3b56f05751; owner request in the mobile thread, 2026-11-03). Us → Together's "Take a break"
-- row opens Notify partner's Send sheet on "I need a little space" and logs every tap in the Diary for whoever tapped.
--   1) public.bm_take_break() -> jsonb: the caller must be a member of an open relationship (42501 otherwise). Under the
--      relationship lock it writes one bm_activity row through bm_private.emit ('take_break', item_type 'relationship',
--      item_id = relationship id, payload {source: together}, actor = caller), unless the caller already has a
--      take_break event from the last 2 minutes: then it writes nothing and returns {logged: false, at: <that event>}.
--      Otherwise {logged: true, at: now()}. No inbox item and no push; the alert the person then sends does the
--      notifying. Activity keeps its members_read RLS, so both partners see the row.
--   2) bm_private.log_category, re-created from 20261022190000 with one more case: take_break rows get the category
--      'together', so System log shows them under All (its category filters are unchanged).
-- Both are create or replace, so the file is safe to run again. Additive: no data change, no table change.
-- Rollback (new migration): drop function public.bm_take_break(); re-create bm_private.log_category from
-- 20261022190000. Logged take_break rows stay as ordinary activity.

-- 1) Log a tap.
create or replace function public.bm_take_break() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; last_at timestamptz;
begin
  if me is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  if rid is null or bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  perform bm_private.lock_relationship(rid);
  select max(a.created_at) into last_at from public.bm_activity a
  where a.relationship_id = rid and a.actor_id = me and a.event_type = 'take_break' and a.created_at > now() - interval '2 minutes';
  if last_at is not null then return jsonb_build_object('logged', false, 'at', last_at); end if;
  perform bm_private.emit(rid, 'take_break', 'relationship', rid, jsonb_build_object('source', 'together'));
  return jsonb_build_object('logged', true, 'at', now());
end $$;

revoke all on function public.bm_take_break() from public, anon;

grant execute on function public.bm_take_break() to authenticated;

-- 2) System log: take_break rows show under All.
create or replace function bm_private.log_category(rid uuid, event text, item_type text, item uuid) returns text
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
    when event = 'take_break' then 'together'
    else null end
$$;

revoke all on function bm_private.log_category(uuid, text, text, uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
