-- iOS/Android push for the in-app inbox, delivered through the Expo push service. Each phone registers its
-- Expo push token with bm_register_push_token; every unread inbox notification for someone who switched on
-- bm_profiles.push_notifications is queued and the send-push Edge Function delivers ONE discreet push per
-- device (no names, titles or content: "You have a private update") with the unread count as the badge.
-- A trigger wakes send-push right after the inbox write commits; a one-minute pg_cron job retries anything
-- left over and checks Expo receipts so dead devices are dropped. Tokens, the queue and the cron secret live
-- in bm_private and are never readable through the API.
-- Additive. Rollback (new migration): unschedule 'bm-push', drop the bm_push_enqueue trigger and the
-- bm_*push* functions; the bm_private push tables can be kept or dropped.

create extension if not exists pg_net with schema extensions;

create table bm_private.push_tokens (
  token text primary key check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('ios','android')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index on bm_private.push_tokens(user_id);

-- One row per inbox notification; a re-raised notification (same row, new created_at) is queued again.
create table bm_private.push_outbox (
  notification_id uuid primary key references public.bm_notifications(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  queued_at timestamptz not null default now(),
  sending_since timestamptz,
  attempts smallint not null default 0 check (attempts between 0 and 10),
  done_at timestamptz
);

create index on bm_private.push_outbox(queued_at) where done_at is null;

create index on bm_private.push_outbox(recipient_id);

-- Expo tickets awaiting their receipt check (DeviceNotRegistered there means the app was removed).
create table bm_private.push_tickets (
  ticket_id text primary key check (length(ticket_id) between 1 and 200),
  token text not null,
  created_at timestamptz not null default now()
);

create table bm_private.push_log (
  id bigint generated always as identity primary key,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  sent_at timestamptz not null default now()
);

create index on bm_private.push_log(recipient_id, sent_at);

alter table bm_private.push_tokens enable row level security;

alter table bm_private.push_outbox enable row level security;

alter table bm_private.push_tickets enable row level security;

alter table bm_private.push_log enable row level security;

revoke all on bm_private.push_tokens, bm_private.push_outbox, bm_private.push_tickets, bm_private.push_log
  from public, anon, authenticated;

-- Shared secret for the trigger/cron caller. Generated per database; never in the repo.
insert into bm_private.settings(key,value) values('push_flush_token',jsonb_build_object('token',gen_random_uuid()))
  on conflict(key) do nothing;

-- Signed-in device registration. A token that moves to another account (sign-out, sign-in as the partner on
-- the same phone) follows the latest account. At most 10 devices per account; the least recently seen go.
create function public.bm_register_push_token(token text, platform text) returns void
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Please sign in' using errcode='42501'; end if;
  if bm_register_push_token.token is null
    or bm_register_push_token.token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$' then
    raise exception 'Invalid push token' using errcode='22023';
  end if;
  if bm_register_push_token.platform is null or bm_register_push_token.platform not in ('ios','android') then
    raise exception 'Platform must be ios or android' using errcode='22023';
  end if;
  insert into bm_private.push_tokens as t(token,user_id,platform)
  values(bm_register_push_token.token,uid,bm_register_push_token.platform)
  on conflict on constraint push_tokens_pkey do update
    set user_id=excluded.user_id, platform=excluded.platform, last_seen_at=now(),
        created_at=case when t.user_id=excluded.user_id then t.created_at else now() end;
  delete from bm_private.push_tokens t where t.user_id=uid and t.token not in
    (select k.token from bm_private.push_tokens k where k.user_id=uid order by k.last_seen_at desc limit 10);
end $$;

-- Call on sign-out (or when the person switches push off on this phone) so it stops receiving pushes.
create function public.bm_unregister_push_token(token text) returns void
language sql security definer set search_path='' as $$
  delete from bm_private.push_tokens t where t.token=bm_unregister_push_token.token and t.user_id=auth.uid()
$$;

-- What the Settings screen needs: the account-wide switch and how many phones are registered.
create function public.bm_push_status() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'enabled', coalesce((select p.push_notifications from public.bm_profiles p where p.user_id=auth.uid()),false),
    'devices', (select count(*) from bm_private.push_tokens t where t.user_id=auth.uid()))
  where auth.uid() is not null
$$;

-- Wakes send-push at most once per transaction. pg_net only sends after commit, so rolled-back writes never
-- push. Uses the URL send-push registered, or the one derived from notify-partner's registration.
create function bm_private.push_kick() returns void language plpgsql security definer set search_path='' as $$
declare url text:=coalesce(
  (select s.value->>'url' from bm_private.settings s where s.key='push_endpoint'),
  (select regexp_replace(s.value->>'url','/notify-partner$','/send-push') from bm_private.settings s where s.key='journal_email_endpoint'));
begin
  if url is null or url !~ '^https://[^\s"]+/functions/v1/send-push$'
    or coalesce(current_setting('bm.push_kicked',true),'')='1' then return; end if;
  perform set_config('bm.push_kicked','1',true);
  perform net.http_post(url:=url,
    body:=jsonb_build_object('flush','push','token',(select s.value->>'token' from bm_private.settings s where s.key='push_flush_token')),
    headers:=jsonb_build_object('Content-Type','application/json'),
    timeout_milliseconds:=30000);
end $$;

create function bm_private.push_enqueue() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.bm_profiles p where p.user_id=new.user_id and p.push_notifications)
    or not exists(select 1 from bm_private.push_tokens t where t.user_id=new.user_id) then
    return null;
  end if;
  insert into bm_private.push_outbox as o(notification_id,recipient_id) values(new.id,new.user_id)
  on conflict(notification_id) do update set queued_at=now(), sending_since=null, attempts=0, done_at=null;
  perform bm_private.push_kick();
  return null;
end $$;

create trigger bm_push_enqueue after insert or update of created_at on public.bm_notifications
  for each row when (new.read_at is null) execute function bm_private.push_enqueue();

-- Service role only. send-push records its own URL per environment and checks the caller's token.
create function public.bm_push_endpoint(url text) returns void language sql security definer set search_path='' as $$
  insert into bm_private.settings(key,value) select 'push_endpoint',jsonb_build_object('url',url)
  where url ~ '^https://[^\s"]+/functions/v1/send-push$'
  on conflict(key) do update set value=excluded.value,updated_at=now()
    where bm_private.settings.value is distinct from excluded.value
$$;

create function public.bm_push_token_ok(token text) returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(token is not null and token=(select s.value->>'token' from bm_private.settings s where s.key='push_flush_token'),false)
$$;

-- Service role only. Reserves queued notifications and returns one row per (notification, device) with the
-- recipient's unread count for the badge. Items that are read, stale (>1 day), switched off, outside an open
-- relationship, without devices, or over 30 pushes/hour for that person are closed without sending.
create function public.bm_push_claim(max_count integer default 50)
returns table(notification_id uuid, token text, badge integer) language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare o bm_private.push_outbox;
begin
  for o in
    select * from bm_private.push_outbox q
    where q.done_at is null and (q.sending_since is null or q.sending_since<now()-interval '5 minutes')
    order by q.queued_at
    limit greatest(1,least(coalesce(max_count,50),100))
    for update skip locked
  loop
    if o.queued_at<now()-interval '1 day'
      or not exists(select 1 from public.bm_notifications n
                    join public.bm_members m on m.relationship_id=n.relationship_id and m.user_id=n.user_id
                    join public.bm_relationships r on r.id=n.relationship_id and r.closed_at is null
                    where n.id=o.notification_id and n.read_at is null)
      or not exists(select 1 from public.bm_profiles p where p.user_id=o.recipient_id and p.push_notifications)
      or not exists(select 1 from bm_private.push_tokens t where t.user_id=o.recipient_id)
      or (select count(*) from bm_private.push_log l where l.recipient_id=o.recipient_id and l.sent_at>now()-interval '1 hour')>=30 then
      update bm_private.push_outbox q set done_at=now(), sending_since=null where q.notification_id=o.notification_id;
      continue;
    end if;
    update bm_private.push_outbox q set sending_since=now() where q.notification_id=o.notification_id;
    return query
      select o.notification_id, t.token,
        (select count(*)::integer from public.bm_notifications n
           join public.bm_relationships r on r.id=n.relationship_id and r.closed_at is null
         where n.user_id=o.recipient_id and n.read_at is null)
      from bm_private.push_tokens t where t.user_id=o.recipient_id;
  end loop;
end $$;

-- Service role only. results: [{notification_id, token, ticket_id?, error?}]. A notification is done once any
-- of its devices accepted it; otherwise it retries up to three times. DeviceNotRegistered drops the device.
create function public.bm_push_finish(results jsonb) returns void language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r jsonb; nid uuid; n integer;
begin
  if jsonb_typeof(results)<>'array' then raise exception 'results must be an array' using errcode='22023'; end if;
  for r in select e from jsonb_array_elements(results) e loop
    if r->>'ticket_id' is not null then
      insert into bm_private.push_tickets(ticket_id,token) values(r->>'ticket_id',coalesce(r->>'token',''))
        on conflict(ticket_id) do nothing;
    end if;
    if r->>'error'='DeviceNotRegistered' then
      delete from bm_private.push_tokens t where t.token=r->>'token';
    end if;
  end loop;
  for nid in select distinct (e->>'notification_id')::uuid from jsonb_array_elements(results) e loop
    if exists(select 1 from jsonb_array_elements(results) e where (e->>'notification_id')::uuid=nid and e->>'ticket_id' is not null) then
      update bm_private.push_outbox q set done_at=now(), sending_since=null
      where q.notification_id=nid and q.sending_since is not null;
      get diagnostics n = row_count;
      if n>0 then
        insert into bm_private.push_log(recipient_id) select q.recipient_id from bm_private.push_outbox q where q.notification_id=nid;
      end if;
    else
      update bm_private.push_outbox q set sending_since=null, attempts=q.attempts+1,
        done_at=case when q.attempts+1>=3 or not exists(select 1 from bm_private.push_tokens t where t.user_id=q.recipient_id)
                     then now() end
      where q.notification_id=nid and q.sending_since is not null;
    end if;
  end loop;
end $$;

-- Service role only. Tickets old enough for Expo to have a receipt, then the outcome of that check:
-- every checked ticket is removed and DeviceNotRegistered devices are dropped.
create function public.bm_push_receipts_due(max_count integer default 300) returns table(ticket_id text)
language sql stable security definer set search_path='' as $$
  select k.ticket_id from bm_private.push_tickets k where k.created_at<now()-interval '15 minutes'
  order by k.created_at limit greatest(1,least(coalesce(max_count,300),1000))
$$;

create function public.bm_push_receipts_done(receipts jsonb) returns void language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r jsonb;
begin
  if jsonb_typeof(receipts)<>'array' then raise exception 'receipts must be an array' using errcode='22023'; end if;
  for r in select e from jsonb_array_elements(receipts) e loop
    if r->>'error'='DeviceNotRegistered' then
      delete from bm_private.push_tokens t where t.token=(select k.token from bm_private.push_tickets k where k.ticket_id=r->>'ticket_id');
    end if;
    delete from bm_private.push_tickets k where k.ticket_id=r->>'ticket_id';
  end loop;
end $$;

-- Cron: housekeeping, then wake send-push only when something is queued or a receipt check is due.
create function bm_private.push_cron() returns void language plpgsql security definer set search_path='' as $$
begin
  delete from bm_private.push_outbox q where q.queued_at<now()-interval '7 days';
  delete from bm_private.push_log l where l.sent_at<now()-interval '2 days';
  delete from bm_private.push_tickets k where k.created_at<now()-interval '2 days';
  if exists(select 1 from bm_private.push_outbox q where q.done_at is null
            and (q.sending_since is null or q.sending_since<now()-interval '5 minutes'))
    or exists(select 1 from bm_private.push_tickets k where k.created_at<now()-interval '15 minutes') then
    perform bm_private.push_kick();
  end if;
end $$;

revoke all on function bm_private.push_kick(), bm_private.push_enqueue(), bm_private.push_cron() from public, anon, authenticated;

revoke all on function public.bm_register_push_token(text,text), public.bm_unregister_push_token(text), public.bm_push_status()
  from public, anon;

grant execute on function public.bm_register_push_token(text,text), public.bm_unregister_push_token(text), public.bm_push_status()
  to authenticated;

revoke all on function public.bm_push_endpoint(text), public.bm_push_token_ok(text), public.bm_push_claim(integer),
  public.bm_push_finish(jsonb), public.bm_push_receipts_due(integer), public.bm_push_receipts_done(jsonb)
  from public, anon, authenticated;

grant execute on function public.bm_push_endpoint(text), public.bm_push_token_ok(text), public.bm_push_claim(integer),
  public.bm_push_finish(jsonb), public.bm_push_receipts_due(integer), public.bm_push_receipts_done(jsonb)
  to service_role;

select cron.schedule('bm-push','* * * * *','select bm_private.push_cron()');

notify pgrst, 'reload schema';
