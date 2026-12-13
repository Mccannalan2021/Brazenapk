set local lock_timeout='3s';
create index if not exists bm_notifications_scope_unread_created_idx on public.bm_notifications (relationship_id,user_id,created_at desc) where read_at is null;
create index if not exists bm_reminder_completions_scope_day_reminder_idx on public.bm_reminder_completions (relationship_id,day,reminder_id);
create index if not exists bm_notifications_scope_id_idx on public.bm_notifications (relationship_id,id);
