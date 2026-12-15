-- Recovered from the development migration ledger; already applied to BrazenMalice BE.
-- Review-only backend contract. Apply through the backend migration pipeline after review.
-- This is a resource dormancy marker, not an auth ban or data archive.

create schema if not exists bm_dormancy_private;
revoke all on schema bm_dormancy_private from public, anon, authenticated;
create table if not exists bm_dormancy_private.account_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_active_at timestamptz not null,
  wake_at timestamptz
);
alter table bm_dormancy_private.account_activity enable row level security;
revoke all on bm_dormancy_private.account_activity from public, anon, authenticated;
create or replace function bm_dormancy_private.touch()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  ts timestamptz;
  prior bm_dormancy_private.account_activity%rowtype;
begin
  if uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  insert into bm_dormancy_private.account_activity(user_id,last_active_at)
    values (uid,clock_timestamp()) on conflict (user_id) do nothing;
  select * into strict prior from bm_dormancy_private.account_activity
    where user_id=uid for update;
  ts := clock_timestamp();
  if prior.wake_at is not null then
    if prior.wake_at > ts then
      return ceil(extract(epoch from prior.wake_at-ts))::integer;
    end if;
    update bm_dormancy_private.account_activity set last_active_at=ts,wake_at=null where user_id=uid;
    return 0;
  end if;
  if prior.last_active_at <= ts - interval '24 hours' then
    update bm_dormancy_private.account_activity set wake_at=ts+interval '5 minutes' where user_id=uid;
    return 300;
  end if;
  update bm_dormancy_private.account_activity set last_active_at=ts where user_id=uid;
  return 0;
end;
$$;
revoke all on function bm_dormancy_private.touch() from public, anon, authenticated;
grant usage on schema bm_dormancy_private to authenticated;
grant execute on function bm_dormancy_private.touch() to authenticated;
create or replace function public.bm_account_activity_touch()
returns integer language sql security invoker set search_path = ''
as $$ select bm_dormancy_private.touch(); $$;
revoke all on function public.bm_account_activity_touch() from public, anon, authenticated;
grant execute on function public.bm_account_activity_touch() to authenticated;
