-- Cover child-side foreign keys used during parent deletion and joins.
SET LOCAL lock_timeout = '5s';
CREATE INDEX IF NOT EXISTS family_planning_firsts_user_id_idx
  ON bm_private.family_planning_firsts (user_id);
CREATE INDEX IF NOT EXISTS stranger_chat_warned_user_id_idx
  ON bm_private.stranger_chat_warned (user_id);
CREATE INDEX IF NOT EXISTS bm_reward_proposals_claim_id_idx
  ON public.bm_reward_proposals (claim_id);
CREATE INDEX IF NOT EXISTS bm_reward_proposals_giver_idx
  ON public.bm_reward_proposals (giver);
CREATE INDEX IF NOT EXISTS bm_reward_proposals_requested_by_idx
  ON public.bm_reward_proposals (requested_by);
CREATE INDEX IF NOT EXISTS bm_reward_proposals_reward_id_idx
  ON public.bm_reward_proposals (reward_id);
