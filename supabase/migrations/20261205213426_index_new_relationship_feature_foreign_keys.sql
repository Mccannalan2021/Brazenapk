create index if not exists bm_couple_preferences_user_id_idx on public.bm_couple_preferences(user_id);
create index if not exists bm_deadline_lock_codes_lock_session_id_idx on public.bm_deadline_lock_codes(lock_session_id);
create index if not exists bm_deadline_lock_codes_locked_user_id_idx on public.bm_deadline_lock_codes(locked_user_id);
create index if not exists bm_deadline_lock_sessions_locked_user_id_idx on public.bm_deadline_lock_sessions(locked_user_id);
create index if not exists bm_deadline_lock_sessions_occurrence_id_idx on public.bm_deadline_lock_sessions(occurrence_id);
create index if not exists bm_gui_copy_relationship_id_idx on public.bm_gui_copy(relationship_id);
create index if not exists bm_position_proposals_proposed_by_idx on public.bm_position_proposals(proposed_by);
