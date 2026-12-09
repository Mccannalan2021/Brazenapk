create table public.bm_sentry_devices (
  relationship_id uuid not null references public.bm_relationships(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  secret_hash text not null unique check (secret_hash ~ '^[a-f0-9]{64}$'),
  push_token text not null,
  stop_both boolean not null default false,
  primary key (relationship_id, user_id)
);

create table public.bm_sentry_incidents (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id) on delete cascade,
  source_id uuid not null references auth.users(id) on delete cascade,
  target_id uuid references auth.users(id) on delete cascade,
  trigger text not null check (trigger in ('motion', 'wake', 'charger', 'button', 'touch', 'test')),
  is_test boolean not null,
  created_at timestamptz not null default now(),
  valid_until timestamptz not null,
  acknowledged_at timestamptz,
  missed_at timestamptz,
  stopped_at timestamptz
);

create index bm_sentry_incidents_source on public.bm_sentry_incidents (source_id, created_at desc);
create index bm_sentry_incidents_target on public.bm_sentry_incidents (target_id, created_at desc);
create index bm_sentry_incidents_relationship on public.bm_sentry_incidents (relationship_id, created_at desc);

alter table public.bm_sentry_devices enable row level security;
alter table public.bm_sentry_incidents enable row level security;
revoke all on public.bm_sentry_devices, public.bm_sentry_incidents from public, anon, authenticated;
grant select, insert, update, delete on public.bm_sentry_devices, public.bm_sentry_incidents to service_role;

-- The Edge Function validates a Supabase user session for registration. For alarm traffic,
-- a high-entropy device credential identifies one opt-in device in an active relationship.
create function public.bm_sentry_dispatch(
  p_action text,
  p_secret_hash text,
  p_user uuid default null,
  p_relationship uuid default null,
  p_data jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_device public.bm_sentry_devices%rowtype;
  v_peer public.bm_sentry_devices%rowtype;
  v_incident public.bm_sentry_incidents%rowtype;
  v_id uuid := nullif(p_data ->> 'id', '')::uuid;
  v_now timestamptz := clock_timestamp();
  v_started timestamptz;
  v_events jsonb;
  v_delivery text;
  v_token text;
  v_other uuid;
  v_trigger text;
begin
  if p_action = 'register' then
    if p_user is null or p_relationship is null or not exists (
      select 1 from public.bm_members m join public.bm_relationships r on r.id = m.relationship_id
      where m.user_id = p_user and m.relationship_id = p_relationship and r.closed_at is null
    ) then raise exception 'Active relationship required' using errcode = '42501'; end if;

    insert into public.bm_sentry_devices(relationship_id, user_id, secret_hash, push_token, stop_both)
    values (p_relationship, p_user, p_secret_hash, p_data ->> 'token', p_data ->> 'stopBoth' = 'true')
    on conflict (relationship_id, user_id) do update
      set secret_hash = excluded.secret_hash, push_token = excluded.push_token, stop_both = excluded.stop_both;
  end if;

  select d.* into v_device from public.bm_sentry_devices d
    join public.bm_members m on m.user_id = d.user_id and m.relationship_id = d.relationship_id
    join public.bm_relationships r on r.id = d.relationship_id
    where d.secret_hash = p_secret_hash and r.closed_at is null;
  if not found then raise exception 'Sentry device not registered' using errcode = '42501'; end if;

  select d.* into v_peer from public.bm_sentry_devices d
    join public.bm_members m on m.user_id = d.user_id and m.relationship_id = d.relationship_id
    where d.relationship_id = v_device.relationship_id and d.user_id <> v_device.user_id
    order by d.user_id limit 1;

  case p_action
    when 'register', 'status' then
      return jsonb_build_object('partnerReady', v_peer.user_id is not null);
    when 'revoke' then
      delete from public.bm_sentry_devices where secret_hash = p_secret_hash;
      return jsonb_build_object('ok', true);
    when 'publish' then
      -- Serialize new incidents per source. Repeated delivery of the same ID remains idempotent.
      perform 1 from public.bm_sentry_devices where secret_hash = p_secret_hash for update;
      if not found then raise exception 'Sentry device not registered' using errcode = '42501'; end if;
      if exists (select 1 from public.bm_sentry_incidents where id = v_id) then
        return jsonb_build_object('ok', true);
      end if;
      if exists (
        select 1 from public.bm_sentry_incidents
          where source_id = v_device.user_id and relationship_id = v_device.relationship_id
          and created_at > v_now - interval '3 seconds'
      ) then raise exception 'Sentry rate limited' using errcode = 'P0001'; end if;
      v_started := to_timestamp((p_data ->> 'startedAt')::numeric / 1000);
      v_trigger := p_data ->> 'trigger';
      insert into public.bm_sentry_incidents (id, relationship_id, source_id, target_id, trigger, is_test, valid_until)
        values (v_id, v_device.relationship_id, v_device.user_id, v_peer.user_id, v_trigger,
        v_trigger = 'test',
        case when abs(extract(epoch from v_now - v_started)) <= 45 then
          least(v_now, v_started) + interval '45 seconds' else v_now end)
        returning * into v_incident;
      delete from public.bm_sentry_incidents
        where relationship_id = v_device.relationship_id and created_at < v_now - interval '7 days';
      if v_incident.valid_until > v_now then v_token := v_peer.push_token; end if;
      return jsonb_build_object('ok', true, 'wakeToken', v_token);
    when 'pull' then
      select case
        when target_id is null then 'unavailable'
        when acknowledged_at is not null then 'acknowledged'
        when valid_until <= v_now or missed_at is not null then 'expired'
        else 'pending'
      end into v_delivery from public.bm_sentry_incidents
        where id = v_id and relationship_id = v_device.relationship_id and source_id = v_device.user_id;
      select coalesce(jsonb_agg(event order by created_at), '[]'::jsonb) into v_events
        from (
          select created_at, jsonb_build_object(
            'id', id, 'trigger', trigger, 'test', is_test, 'expired', valid_until <= v_now,
            'stopped', stopped_at is not null, 'startedAt', floor(extract(epoch from created_at) * 1000)
          ) as event
          from public.bm_sentry_incidents
          where relationship_id = v_device.relationship_id
          and (target_id = v_device.user_id or (source_id = v_device.user_id and stopped_at is not null))
          and (target_id is not null)
          and created_at > v_now - interval '1 day'
          and ((acknowledged_at is null and missed_at is null) or stopped_at is not null)
          and (not is_test or valid_until > v_now)
          order by created_at desc limit 32
        ) events;
      return jsonb_build_object('delivery', v_delivery, 'events', v_events);
    when 'ack' then
      update public.bm_sentry_incidents
        set acknowledged_at = case when p_data ->> 'missed' = 'true' then acknowledged_at else coalesce(acknowledged_at, v_now) end,
            missed_at = case when p_data ->> 'missed' = 'true' then coalesce(missed_at, v_now) else missed_at end
        where id = v_id and relationship_id = v_device.relationship_id and target_id = v_device.user_id;
      return jsonb_build_object('ok', true);
    when 'stop' then
      if not coalesce(v_device.stop_both and v_peer.stop_both, false) then
        return jsonb_build_object('ok', false);
      end if;
      update public.bm_sentry_incidents set stopped_at = v_now
        where id = v_id and relationship_id = v_device.relationship_id and stopped_at is null
          and created_at > v_now - interval '12 hours'
          and ((source_id = v_device.user_id and target_id = v_peer.user_id)
            or (source_id = v_peer.user_id and target_id = v_device.user_id))
        returning case when source_id = v_device.user_id then target_id else source_id end into v_other;
      if v_other is not null then v_token := v_peer.push_token; end if;
      return jsonb_build_object('ok', v_other is not null, 'wakeToken', v_token);
    else raise exception 'Unknown Sentry action' using errcode = '22023';
  end case;
end;
$$;

revoke all on function public.bm_sentry_dispatch(text, text, uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.bm_sentry_dispatch(text, text, uuid, uuid, jsonb) to service_role;
