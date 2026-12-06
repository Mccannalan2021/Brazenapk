-- Proposed for the backend repository. Apply through its migration and test process.
-- Add a narrow Lair filter to the existing task list, preserving all other buckets and grants.
BEGIN;

CREATE OR REPLACE FUNCTION public.bm_task_list(scope text DEFAULT 'mine'::text, filter text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rid uuid; me uuid := auth.uid(); paused boolean;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if scope not in ('mine','given','hers','his') or filter not in ('all','today','overdue','awaiting_review','upcoming','completed','lair') then
    raise exception 'Unknown list' using errcode = '22023';
  end if;
  paused := bm_private.paused(rid);
  return coalesce((select jsonb_agg(row_data order by sort_at, occurrence_id) from (
    select jsonb_build_object('occurrence_id', o.id, 'habit_id', h.id, 'title', h.title, 'description', h.description, 'points', o.points,
      'due_at', o.due_at, 'deadline', d.deadline, 'deadline_enabled', h.deadline_enabled,
      'state', o.state, 'outcome', o.outcome, 'review_status', o.review_status, 'assigned_to', o.assigned_to, 'giver', bm_private.task_giver(h),
      'penance', case when h.penance_title is not null then jsonb_build_object('title', h.penance_title, 'instructions', h.penance_instructions, 'tier', h.penance_tier) end,
      'penance_id', o.penance_id, 'paused', paused, 'bucket', b.bucket) row_data, coalesce(d.deadline, o.due_at + o.deadline_shift, o.due_at) sort_at, o.id AS occurrence_id
    from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id
    cross join lateral (select bm_private.member_tz(rid, o.assigned_to) tz) z
    -- Midnight ending the due day, or later with more time / a safeword hold; null without a deadline.
    cross join lateral (select bm_private.occurrence_deadline(o.due_at, o.deadline_shift, h.deadline_enabled, h.timezone) deadline) d
    cross join lateral (select case
        when o.review_status = 'pending' or o.state = 'penance_submitted' then 'awaiting_review'
        when o.state in ('approved_done','penance_approved','skipped') then 'completed'
        when o.state = 'approved_not_completed' or o.state = 'penance_active' then 'penance'
        when d.deadline is not null and not paused and d.deadline < now() then 'overdue'
        when (o.due_at at time zone z.tz)::date = (now() at time zone z.tz)::date then 'today'
        when (o.due_at at time zone z.tz)::date > (now() at time zone z.tz)::date then 'upcoming'
        else 'today' end bucket) b
    where o.relationship_id = rid and h.active
      and case scope when 'mine' then o.assigned_to = me when 'given' then bm_private.task_giver(h) = me
        when 'hers' then o.assigned_to = bm_private.member_with_role(rid, 'wife') else o.assigned_to = bm_private.member_with_role(rid, 'husband') end
      and (filter <> 'lair' or (
        h.penance_title is not null
        and o.review_status is distinct from 'pending'
        and o.state is distinct from 'penance_submitted'
        and (o.state is null or o.state not in ('approved_done','penance_approved','skipped'))
      ))
      and (filter = 'all' or b.bucket = filter or (filter = 'today' and b.bucket in ('today','penance'))
        or (filter = 'lair' and b.bucket in ('today','overdue','penance')))
      -- Keep the menus readable: completed days from the last 60 days, upcoming within 14.
      and not (b.bucket = 'completed' and coalesce(o.reviewed_at, o.completed_at, o.due_at) < now() - interval '60 days')
      and not (b.bucket = 'upcoming' and o.due_at > now() + interval '14 days')
  ) s), '[]'::jsonb);
end $function$;

-- Mark only the caller's unread items in the requested relationship.
CREATE FUNCTION public.bm_mark_notifications_read(p_relationship_id uuid, p_notification_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  caller uuid := auth.uid();
BEGIN
  IF caller IS NULL OR bm_private.role_in(p_relationship_id) IS NULL THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF coalesce(cardinality(p_notification_ids), 0) > 1000 THEN
    RAISE EXCEPTION 'Too many notifications' USING ERRCODE = '22023';
  END IF;

  UPDATE public.bm_notifications
  SET read_at = now()
  WHERE relationship_id = p_relationship_id
    AND user_id = caller
    AND read_at IS NULL
    AND id = ANY (p_notification_ids);
END
$function$;

REVOKE ALL ON FUNCTION public.bm_mark_notifications_read(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bm_mark_notifications_read(uuid, uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
