revoke execute on function bm_private.album_readable(text) from public, anon;
revoke execute on function bm_private.album_referenced(text) from public, anon;
revoke execute on function bm_private.album_uploadable(text) from public, anon;
grant execute on function bm_private.album_readable(text) to authenticated;
grant execute on function bm_private.album_referenced(text) to authenticated;
grant execute on function bm_private.album_uploadable(text) to authenticated;

create index if not exists bm_reward_proposals_claim_id_idx on public.bm_reward_proposals (claim_id);
create index if not exists bm_reward_proposals_giver_idx on public.bm_reward_proposals (giver);
create index if not exists bm_reward_proposals_requested_by_idx on public.bm_reward_proposals (requested_by);
create index if not exists bm_reward_proposals_reward_id_idx on public.bm_reward_proposals (reward_id);
create index if not exists family_planning_firsts_user_id_idx on bm_private.family_planning_firsts (user_id);
create index if not exists stranger_chat_warned_user_id_idx on bm_private.stranger_chat_warned (user_id);
