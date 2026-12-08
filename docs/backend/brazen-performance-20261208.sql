-- Applied on development project ponctxvihhgtkxeyczcu.
-- Migration history: 20261208025257 brazen_scoped_read_performance_indexes
-- 20261208025332 brazen_atomic_notification_read_batch.
-- Production is not changed; review and promote via the normal migration workflow.
begin;
set local lock_timeout='3s';
create index if not exists bm_notifications_scope_unread_created_idx on public.bm_notifications (relationship_id,user_id,created_at desc) where read_at is null;
create index if not exists bm_reminder_completions_scope_day_reminder_idx on public.bm_reminder_completions (relationship_id,day,reminder_id);
create index if not exists bm_notifications_scope_id_idx on public.bm_notifications (relationship_id,id);
commit;
begin;
create or replace function public.bm_mark_notifications_read(notification_ids uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
declare item uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if notification_ids is null or cardinality(notification_ids)>100 then raise exception 'Read batch must contain at most 100 IDs' using errcode='22023'; end if;
  for item in select distinct x from unnest(notification_ids) as t(x) where x is not null loop
    perform public.bm_mark_notification_read(item);
  end loop;
end;
$$;
revoke all on function public.bm_mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.bm_mark_notifications_read(uuid[]) to authenticated;
commit;
-- Rollback: drop function public.bm_mark_notifications_read(uuid[]);
-- drop index public.bm_notifications_scope_unread_created_idx;
-- drop index public.bm_reminder_completions_scope_day_reminder_idx;
-- drop index public.bm_notifications_scope_id_idx;
