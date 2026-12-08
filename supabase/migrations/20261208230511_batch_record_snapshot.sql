-- Batch the initial record-table reads without widening existing SELECT permissions.
-- Each table is bounded; a client must fall back to its paginated reads on overflow.
create or replace function public.bm_records_snapshot_v1(scope_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare result jsonb;
begin
  if auth.uid() is null or not exists (
    select 1 from public.bm_members m where m.user_id = auth.uid() and m.relationship_id = scope_id
  ) then return null; end if;
  select jsonb_build_object(
    'bm_alerts', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_alerts where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_permission_requests', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_permission_requests where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_permission_answers', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_permission_answers where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_permission_reports', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_permission_reports where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_task_submissions', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_task_submissions where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_penance_submissions', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_penance_submissions where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_penance_reviews', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_penance_reviews where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_diary_days', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_diary_days where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_experiences', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_experiences where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_experience_reviews', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_experience_reviews where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_house_rules', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_house_rules where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_house_settings', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_house_settings where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_good_girl_levels', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_good_girl_levels where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_reminders', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_reminders where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_reminder_approvals', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_reminder_approvals where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_favour_tasks', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_favour_tasks where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_favour_task_done', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_favour_task_done where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_favours', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_favours where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_favour_claims', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_favour_claims where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_favour_given', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_favour_given where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_pet_purchases', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_pet_purchases where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_entries', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_entries where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_scott_reports', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_scott_reports where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_questions', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_questions where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_question_replies', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_question_replies where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_bug_reports', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_bug_reports where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_bug_status_events', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_bug_status_events where relationship_id=scope_id order by created_at,id limit 1001) r),
    'bm_position_unlocks', (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at,r.id),'[]'::jsonb) from (select * from public.bm_position_unlocks where relationship_id=scope_id order by created_at,id limit 1001) r)
  ) into result;
  -- Avoid returning an oversized document. Old clients and large datasets keep existing reads.
  if octet_length(result::text) > 1048576 then return null; end if;
  return result;
end;
$function$;
revoke all on function public.bm_records_snapshot_v1(uuid) from public, anon;
grant execute on function public.bm_records_snapshot_v1(uuid) to authenticated;
