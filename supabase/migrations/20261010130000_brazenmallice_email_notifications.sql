-- Partner email notifications (task 585cabd104). notify-partner keeps creating the in-app item under the
-- caller's session, then asks the service-only bm_email_prepare RPC whether a discreet email may be sent:
-- it re-checks authorship, membership and note type, applies the recipient's opt-out, idempotency per
-- note and per-recipient rate limits, and returns the recipient's address to the Edge Function only.
-- Email content never includes note details. The "email_enabled" flag mirrors whether the SMTP secrets
-- are present; SQL cannot read Edge secrets, so notify-partner reports it on every call.
-- Additive. Rollback (new migration): restore email_available=false in bm_partner_alert_capabilities and
-- drop the two service RPCs; the log table and opt-out column can be kept.

create table bm_private.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table bm_private.settings enable row level security;
revoke all on bm_private.settings from public, anon, authenticated;

create table bm_private.email_deliveries (
  note_id uuid not null references public.bm_notes(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('sending','sent','failed')),
  attempts smallint not null default 1 check (attempts between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (note_id, recipient_id)
);
create index on bm_private.email_deliveries(recipient_id, sent_at);
alter table bm_private.email_deliveries enable row level security;
revoke all on bm_private.email_deliveries from public, anon, authenticated;

-- Per-user opt-out, editable by the owner alongside the other notification preferences.
alter table public.bm_profiles add column email_notifications boolean not null default true;
grant insert(email_notifications), update(email_notifications) on public.bm_profiles to authenticated;

create function bm_private.email_enabled() returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select (value->>'enabled')::boolean from bm_private.settings where key='email'),false)
$$;
create function bm_private.email_recipient_ok(recipient uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from auth.users u where u.id=recipient and u.email is not null and u.email<>'')
    and coalesce((select p.email_notifications from public.bm_profiles p where p.user_id=recipient),true)
$$;

-- Same signature, owner and grants. Email shows only when mail is configured and the partner can receive it.
create or replace function public.bm_partner_alert_capabilities(relationship_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare partner uuid;
begin
  if auth.uid() is null or bm_private.role_in(bm_partner_alert_capabilities.relationship_id) is null then
    raise exception 'Not authorized for this relationship' using errcode='42501';
  end if;
  select m.user_id into partner from public.bm_members m
    where m.relationship_id=bm_partner_alert_capabilities.relationship_id and m.user_id<>auth.uid();
  return jsonb_build_object(
    'email_available',partner is not null and bm_private.email_enabled() and bm_private.email_recipient_ok(partner),
    'proof_available',exists(select 1 from storage.buckets where id='bm-alert-proof'),
    'permission_proof_available',exists(select 1 from storage.buckets where id='bm-permission-proof'));
end $$;

-- Service role only. Records whether mail is configured and, when an email is requested, reserves one
-- delivery. Status: not_requested | unavailable | rate_limited | queued (another attempt in flight) |
-- sent (already delivered) | send (caller should send now to the returned address).
create function public.bm_email_prepare(note_id uuid, sender_id uuid, configured boolean, requested boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare n public.bm_notes; kind text; recipient uuid; addr text; d bm_private.email_deliveries;
begin
  insert into bm_private.settings(key,value) values('email',jsonb_build_object('enabled',coalesce(configured,false)))
    on conflict(key) do update set value=excluded.value,updated_at=now()
    where bm_private.settings.value is distinct from excluded.value;
  if not coalesce(requested,false) then return jsonb_build_object('status','not_requested'); end if;
  if not coalesce(configured,false) then return jsonb_build_object('status','unavailable'); end if;

  select * into n from public.bm_notes where id=bm_email_prepare.note_id;
  if not found or n.author_id is distinct from bm_email_prepare.sender_id
    or not bm_private.member_of(n.relationship_id,bm_email_prepare.sender_id)
    or not exists(select 1 from public.bm_relationships r where r.id=n.relationship_id and r.closed_at is null) then
    raise exception 'Not authorized for this note' using errcode='42501';
  end if;
  kind:=bm_private.note_type(n.body);
  if kind is null or kind not in ('partner-alert','permission-request','permission-answer','permission-report') then
    raise exception 'This note cannot be sent as a notification' using errcode='22023';
  end if;
  select m.user_id into recipient from public.bm_members m where m.relationship_id=n.relationship_id and m.user_id<>bm_email_prepare.sender_id;
  if recipient is null or not bm_private.email_recipient_ok(recipient) then return jsonb_build_object('status','unavailable'); end if;

  -- Serialize per recipient so the rate limit and reservation can't race.
  perform pg_advisory_xact_lock(hashtextextended('bm-email:'||recipient::text,0));
  select * into d from bm_private.email_deliveries where email_deliveries.note_id=n.id and recipient_id=recipient for update;
  if found then
    if d.status='sent' then return jsonb_build_object('status','sent'); end if;
    if d.status='sending' and d.updated_at>now()-interval '10 minutes' then return jsonb_build_object('status','queued'); end if;
    if d.attempts>=3 then return jsonb_build_object('status','failed'); end if;
  end if;
  if (select count(*) from bm_private.email_deliveries e where e.recipient_id=recipient and e.sent_at>now()-interval '1 hour')>=10
    or (select count(*) from bm_private.email_deliveries e where e.recipient_id=recipient and e.sent_at>now()-interval '1 day')>=40 then
    return jsonb_build_object('status','rate_limited');
  end if;
  insert into bm_private.email_deliveries(note_id,recipient_id,status) values(n.id,recipient,'sending')
    on conflict on constraint email_deliveries_pkey do update
    set status='sending',attempts=bm_private.email_deliveries.attempts+1,updated_at=now();
  select u.email into addr from auth.users u where u.id=recipient;
  return jsonb_build_object('status','send','recipient_id',recipient,'email',addr);
end $$;

-- Service role only. Completes the reservation made by bm_email_prepare.
create function public.bm_email_finish(note_id uuid, recipient_id uuid, sent boolean) returns void
language sql security definer set search_path='' as $$
  update bm_private.email_deliveries e set status=case when sent then 'sent' else 'failed' end,
    sent_at=case when sent then now() end, updated_at=now()
  where e.note_id=bm_email_finish.note_id and e.recipient_id=bm_email_finish.recipient_id and e.status='sending'
$$;

revoke all on function bm_private.email_enabled(), bm_private.email_recipient_ok(uuid) from public, anon, authenticated;
revoke all on function public.bm_email_prepare(uuid,uuid,boolean,boolean), public.bm_email_finish(uuid,uuid,boolean)
  from public, anon, authenticated;
grant execute on function public.bm_email_prepare(uuid,uuid,boolean,boolean), public.bm_email_finish(uuid,uuid,boolean)
  to service_role;

notify pgrst, 'reload schema';
