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
