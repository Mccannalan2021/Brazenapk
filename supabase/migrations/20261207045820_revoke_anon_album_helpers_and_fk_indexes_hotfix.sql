-- Production hotfix: remove anonymous/PUBLIC execution from storage helper
-- SECURITY DEFINER functions while preserving authenticated storage-policy use.
REVOKE EXECUTE ON FUNCTION bm_private.album_readable(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION bm_private.album_referenced(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION bm_private.album_uploadable(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION bm_private.album_readable(text) TO authenticated;
GRANT EXECUTE ON FUNCTION bm_private.album_referenced(text) TO authenticated;
GRANT EXECUTE ON FUNCTION bm_private.album_uploadable(text) TO authenticated;
CREATE INDEX IF NOT EXISTS bm_reward_proposals_claim_id_idx ON public.bm_reward_proposals (claim_id);
CREATE INDEX IF NOT EXISTS bm_reward_proposals_giver_idx ON public.bm_reward_proposals (giver);
CREATE INDEX IF NOT EXISTS bm_reward_proposals_requested_by_idx ON public.bm_reward_proposals (requested_by);
CREATE INDEX IF NOT EXISTS bm_reward_proposals_reward_id_idx ON public.bm_reward_proposals (reward_id);
CREATE INDEX IF NOT EXISTS family_planning_firsts_user_id_idx ON bm_private.family_planning_firsts (user_id);
CREATE INDEX IF NOT EXISTS stranger_chat_warned_user_id_idx ON bm_private.stranger_chat_warned (user_id);
