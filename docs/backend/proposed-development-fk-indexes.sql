-- REVIEW ONLY. Not an automatic migration. Development schema only.
-- Confirm project identity, table sizes, existing index definitions and workload first.
-- Create via a reviewed migration / controlled operational procedure.
-- Run concurrent statements independently outside a transaction; do not blindly retry
-- a failed concurrent build that may have left an invalid index.
CREATE INDEX CONCURRENTLY IF NOT EXISTS bm_deadline_lock_sessions_punishment_id_idx
  ON public.bm_deadline_lock_sessions (punishment_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS bm_deadline_lock_sessions_relationship_id_idx
  ON public.bm_deadline_lock_sessions (relationship_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS bm_sentry_devices_user_id_idx
  ON public.bm_sentry_devices (user_id);
-- Re-run catalog checks and advisors; verify indisvalid and representative plans.
-- Do not drop existing unique/partial indexes. No data deletion.
