-- Covering indexes for foreign keys flagged by the performance advisor. Speeds up RLS joins on
-- relationship membership and the ON DELETE cascades / SET NULL anonymization run on account deletion.
create index if not exists bm_activity_actor_id_idx on public.bm_activity (actor_id);
create index if not exists bm_body_media_subject_id_idx on public.bm_body_media (subject_id);
create index if not exists bm_contraception_proposals_proposed_by_idx on public.bm_contraception_proposals (proposed_by);
create index if not exists bm_contraception_proposals_reviewed_by_idx on public.bm_contraception_proposals (reviewed_by);
create index if not exists bm_habit_occurrences_assigned_to_idx on public.bm_habit_occurrences (assigned_to);
create index if not exists bm_habit_occurrences_completed_by_idx on public.bm_habit_occurrences (completed_by);
create index if not exists bm_habit_occurrences_reviewed_by_idx on public.bm_habit_occurrences (reviewed_by);
create index if not exists bm_habits_assigned_to_idx on public.bm_habits (assigned_to);
create index if not exists bm_habits_created_by_idx on public.bm_habits (created_by);
create index if not exists bm_notes_author_id_idx on public.bm_notes (author_id);
create index if not exists bm_notifications_relationship_id_idx on public.bm_notifications (relationship_id);
create index if not exists bm_points_ledger_user_id_idx on public.bm_points_ledger (user_id);
create index if not exists bm_pregnancy_plans_husband_id_idx on public.bm_pregnancy_plans (husband_id);
create index if not exists bm_pregnancy_plans_wife_id_idx on public.bm_pregnancy_plans (wife_id);
create index if not exists bm_punishment_completions_completed_by_idx on public.bm_punishment_completions (completed_by);
create index if not exists bm_punishments_assigned_to_idx on public.bm_punishments (assigned_to);
create index if not exists bm_punishments_created_by_idx on public.bm_punishments (created_by);
create index if not exists bm_relationships_created_by_idx on public.bm_relationships (created_by);
create index if not exists bm_reward_claims_claimed_by_idx on public.bm_reward_claims (claimed_by);
create index if not exists bm_rewards_assigned_to_idx on public.bm_rewards (assigned_to);
create index if not exists bm_rewards_created_by_idx on public.bm_rewards (created_by);
