-- Restore least-privilege grants after the 2026-10-20 schema rebuild of the development target.
--
-- What happened: the schema was re-created from a dump. Every object first picked up this schema's default
-- privileges (ALL to anon, authenticated, service_role), and the dump only revoked PUBLIC, so every REVOKE these
-- migrations had made was lost. anon and authenticated could then execute service-only SECURITY DEFINER RPCs
-- (bm_push_claim, bm_email_prepare, bm_email_journal_claim, ...) and held full table grants. RLS stayed enabled.
--
-- Fix: strip anon / authenticated / PUBLIC from every public and bm_private table, view, sequence and function, then
-- grant back exactly what the pre-rebuild database held (taken from the dump's own GRANT statements) plus the grant
-- from 20261021120000_brazenmallice_pet_convert. anon gets nothing back: before the rebuild it held only schema usage
-- and three sequences it could never use (it has no table inserts). service_role and the owner are not touched.
-- On a target whose grants never drifted, this produces the same privileges it already has.
--
-- Data: grant changes only, no rows touched. Rollback: none intended; the previous state was the security bug. If a
-- client call breaks, grant only that one function or column to authenticated in a new migration.

do $$
declare o record;
begin
  for o in
    select p.oid::regprocedure::text as sig
    from pg_proc p
    where p.pronamespace in ('public'::regnamespace, 'bm_private'::regnamespace)
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', o.sig);
  end loop;
  for o in
    select c.oid::regclass::text as rel, c.relkind
    from pg_class c
    where c.relnamespace in ('public'::regnamespace, 'bm_private'::regnamespace)
      and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
      and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
  loop
    if o.relkind = 'S' then
      execute format('revoke all on sequence %s from public, anon, authenticated', o.rel);
    else
      execute format('revoke all on table %s from public, anon, authenticated', o.rel);
    end if;
  end loop;
end $$;

-- Schema usage (unchanged; restated so the intended state is explicit).
GRANT USAGE ON SCHEMA "bm_private" TO "authenticated";

GRANT USAGE ON SCHEMA "public" TO "authenticated";

-- Tables and columns the app reads or writes directly (RLS policies still decide which rows).
GRANT SELECT ON TABLE "public"."bm_live_events" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_live_sessions" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_positions" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_reward_claims" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_habit_occurrences" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_punishment_completions" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_journal_comments" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_journal_options" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_journal_recaps" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_journal_entries" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_journal_notes" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_journal_settings" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_live_buttons" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_points_ledger" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_position_notes" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_activity" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_body_media" TO "authenticated";

GRANT INSERT("relationship_id") ON TABLE "public"."bm_body_media" TO "authenticated";

GRANT INSERT("subject_id") ON TABLE "public"."bm_body_media" TO "authenticated";

GRANT INSERT("uploader_id") ON TABLE "public"."bm_body_media" TO "authenticated";

GRANT INSERT("body_part") ON TABLE "public"."bm_body_media" TO "authenticated";

GRANT INSERT("caption") ON TABLE "public"."bm_body_media" TO "authenticated";

GRANT INSERT("storage_path") ON TABLE "public"."bm_body_media" TO "authenticated";

GRANT INSERT("media_type") ON TABLE "public"."bm_body_media" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_contraception_proposals" TO "authenticated";

GRANT SELECT,INSERT,UPDATE ON TABLE "public"."bm_habits" TO "authenticated";

GRANT SELECT,INSERT,UPDATE ON TABLE "public"."bm_intimacy_profiles" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_members" TO "authenticated";

GRANT SELECT,INSERT,UPDATE ON TABLE "public"."bm_notes" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_notifications" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_position_status" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT INSERT("user_id") ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT INSERT("display_name"),UPDATE("display_name") ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT INSERT("timezone"),UPDATE("timezone") ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT INSERT("in_app_notifications"),UPDATE("in_app_notifications") ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT INSERT("reminder_notifications"),UPDATE("reminder_notifications") ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT INSERT("push_notifications"),UPDATE("push_notifications") ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT INSERT("email_notifications"),UPDATE("email_notifications") ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT INSERT("notify_tasks"),UPDATE("notify_tasks") ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT INSERT("notify_alerts"),UPDATE("notify_alerts") ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT INSERT("notify_live"),UPDATE("notify_live") ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT INSERT("notify_journal"),UPDATE("notify_journal") ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT INSERT("notify_contraception"),UPDATE("notify_contraception") ON TABLE "public"."bm_profiles" TO "authenticated";

GRANT SELECT,INSERT,UPDATE ON TABLE "public"."bm_punishments" TO "authenticated";

GRANT SELECT ON TABLE "public"."bm_relationships" TO "authenticated";

GRANT SELECT,INSERT,UPDATE ON TABLE "public"."bm_rewards" TO "authenticated";

-- Sequences behind identity columns that members insert into.
GRANT ALL ON SEQUENCE "public"."bm_activity_id_seq" TO "authenticated";

GRANT ALL ON SEQUENCE "public"."bm_live_events_id_seq" TO "authenticated";

GRANT ALL ON SEQUENCE "public"."bm_points_ledger_id_seq" TO "authenticated";

-- Member RPCs and the bm_private helpers that RLS and storage policies call.
GRANT EXECUTE ON FUNCTION "bm_private"."body_media_readable"("object_name" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."body_media_referenced"("object_name" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."body_media_uploadable"("object_name" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."desire_merge"("m" "jsonb", "changes" "jsonb") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."is_partner"("target" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."journal_category"("key" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."live_photo_readable"("object_name" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."live_photo_referenced"("object_name" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."live_photo_uploadable"("object_name" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."live_topic_allowed"("topic" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."member_of"("rid" "uuid", "target" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."photo_proof_uploadable"("object_name" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."proof_member"("object_name" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."proof_referenced"("object_name" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."proof_uploadable"("object_name" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."role_in"("rid" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."uuid_shaped"("v" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."valid_body_map"("m" "jsonb") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."valid_contraception_methods"("m" "text"[]) TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."valid_desire_map"("m" "jsonb") TO "authenticated";

GRANT EXECUTE ON FUNCTION "bm_private"."valid_tags"("items" "text"[]) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_claim_reward"("reward_id" "uuid", "request_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_complete_habit"("occurrence_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_complete_punishment"("punishment_id" "uuid", "proof_path" "text", "proof_type" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_contraception_status"("relationship_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_create_relationship"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_dashboard"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_delete_body_media"("media_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_desire_patch"("changes" "jsonb") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_fulfill_reward"("claim_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_join_relationship"("join_code" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_add_comment"("target_type" "text", "target_id" "uuid", "body" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_add_option"("category" "text", "label" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_delete_comment"("comment_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_delete_entry"("entry_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_delete_note"("note_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_delete_option"("option_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_delete_recap"("recap_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_menu"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_review_recap"("recap_id" "uuid", "approve" boolean, "rating" integer, "feedback" "text", "expected_revision" integer) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_save_entry"("entry_id" "uuid", "title" "text", "body" "text", "location" "text", "people" "text"[], "words" "text"[], "acts" "text"[], "positions" "text"[]) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_save_note"("note_id" "uuid", "body" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_save_recap"("recap_id" "uuid", "happened_on" "date", "title" "text", "story" "text", "rating" integer, "duration_minutes" integer, "location" "text", "people" "text"[], "words" "text"[], "acts" "text"[], "positions" "text"[], "toys" "text"[], "extras" "text"[]) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_journal_set_ink"("color" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_leave_relationship"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_live_answer_control"("session_id" "uuid", "accept" boolean) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_live_catalog"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_live_delete_archive"("session_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_live_delete_button"("button_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_live_end"("session_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_live_join"("session_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_live_request_control_switch"("session_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_live_save_button"("button_id" "uuid", "side" "text", "label" "text", "emoji" "text", "sort_order" integer) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_live_send"("session_id" "uuid", "kind" "text", "code" "text", "label" "text", "level" integer, "button_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_live_send_photo"("session_id" "uuid", "photo_path" "text", "caption" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_live_start"("controller" "text", "title" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_live_stop"("session_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_mark_notification_read"("notification_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_notify_partner"("note_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_partner_alert_capabilities"("relationship_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_points_adjust"("relationship_id" "uuid", "kind" "text", "amount" integer, "note" "text", "idempotency_key" "text", "source_ref" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_points_balance"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_position_delete_custom"("pos_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_position_delete_note"("note_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_position_detail"("pos_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_position_save_custom"("pos_id" "uuid", "name" "text", "category" "text", "intensity" integer, "summary" "text", "safety" "text", "gear" "text"[]) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_position_save_note"("note_id" "uuid", "pos_id" "uuid", "note_text" "text", "private_note" boolean) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_position_set_status"("pos_id" "uuid", "new_status" "text", "rating" integer, "tried_on" "date") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_positions_library"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_pregnancy_status"("relationship_id" "uuid") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_propose_contraception"("relationship_id" "uuid", "methods" "text"[], "note" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_push_status"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_refresh_habits"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_regenerate_partner_code"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_register_partner_alert"("relationship_id" "uuid", "alert_id" "uuid", "event" "text", "description" "text", "proof_path" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_register_push_token"("token" "text", "platform" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_relationship_context"() TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_review_contraception"("relationship_id" "uuid", "proposal_id" "uuid", "revision" integer, "approved" boolean, "feedback" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_review_habit"("occurrence_id" "uuid", "approve" boolean, "feedback" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_set_pregnancy_choice"("relationship_id" "uuid", "selected" boolean) TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_unregister_push_token"("token" "text") TO "authenticated";

GRANT EXECUTE ON FUNCTION "public"."bm_pet_convert"("relationship_id" "uuid", "amount" integer, "request_id" "uuid") TO "authenticated";

notify pgrst, 'reload schema';
