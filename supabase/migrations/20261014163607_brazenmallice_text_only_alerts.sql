-- Partner alerts may be text-only. When proof_path is null the alert is stored without a proof key;
-- when a photo is supplied every existing location/upload check still applies. Alerts are still created
-- only through bm_register_partner_alert (bm.trusted_alert guard unchanged) and stay immutable.
-- Additive, no data changes. Rollback (new migration): restore the 20261009090000 bodies of
-- bm_register_partner_alert and bm_notify_partner, and the 20261010130000 bm_partner_alert_capabilities.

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
    'permission_proof_available',exists(select 1 from storage.buckets where id='bm-permission-proof'),
    'text_only_available',true);
end $$;

create or replace function public.bm_register_partner_alert(relationship_id uuid, alert_id uuid, event text, description text, proof_path text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  rid uuid:=bm_register_partner_alert.relationship_id; aid uuid:=bm_register_partner_alert.alert_id;
  path text:=bm_register_partner_alert.proof_path; msg text:=trim(bm_register_partner_alert.description);
  existing public.bm_notes; label text; prefix text; note jsonb;
begin
  if auth.uid() is null or rid is null or aid is null then raise exception 'Not authorized' using errcode='42501'; end if;
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship' using errcode='42501'; end if;
  select * into existing from public.bm_notes n where n.id=aid;
  if found then
    -- Idempotent retry: never duplicate and never change the stored message or proof.
    if existing.author_id is distinct from auth.uid() or existing.relationship_id<>rid
      or bm_private.note_type(existing.body) is distinct from 'partner-alert' then
      raise exception 'This alert ID is already used' using errcode='22023';
    end if;
    return jsonb_build_object('alert_id',aid);
  end if;
  label:=case bm_register_partner_alert.event
    when 'masturbation' then 'I masturbated' when 'orgasm' then 'I just orgasmed'
    when 'touch' then 'I want to be touched' when 'cuddle' then 'I’d love a cuddle'
    when 'kiss' then 'I want a kiss' when 'miss_you' then 'I miss you'
    when 'thinking' then 'I’m thinking of you' when 'playful' then 'I’m feeling playful'
    when 'time' then 'I’d love some time together' when 'support' then 'I need reassurance'
    when 'aftercare' then 'I’d like some aftercare' when 'space' then 'I need a little space'
    when 'talk' then 'Can we talk?' when 'custom' then 'Something else' end;
  if label is null then raise exception 'Choose an update first' using errcode='22023'; end if;
  if msg is null or length(msg) not between 1 and 600 then raise exception 'Add a description up to 600 characters' using errcode='22023'; end if;
  note:=jsonb_build_object('type','partner-alert','version',2,'event',bm_register_partner_alert.event,'message',msg,'notes','');
  if path is not null then
    prefix:=rid::text||'/'||auth.uid()::text||'/'||aid::text||'/photo.';
    if left(path,length(prefix))<>prefix or substr(path,length(prefix)+1) not in ('jpg','png','webp','heic','heif') then
      raise exception 'Invalid proof location' using errcode='22023';
    end if;
    if not exists(select 1 from storage.objects o where o.bucket_id='bm-alert-proof' and o.name=path and o.owner_id=auth.uid()::text) then
      raise exception 'Upload the photo before sharing your alert' using errcode='22023';
    end if;
    note:=note||jsonb_build_object('proof',jsonb_build_object('path',path));
  end if;
  perform set_config('bm.trusted_alert',aid::text,true);
  insert into public.bm_notes(id,relationship_id,author_id,title,body) values(aid,rid,auth.uid(),label,note::text);
  perform set_config('bm.trusted_alert','',true);
  return jsonb_build_object('alert_id',aid);
end $$;

-- Version 2 alerts may omit proof; a proof key that is present must still hold a path.
create or replace function public.bm_notify_partner(note_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare n public.bm_notes; kind text; recipient uuid; itype text; heading text;
begin
  select * into n from public.bm_notes where id=bm_notify_partner.note_id;
  if not found or auth.uid() is null or n.author_id is distinct from auth.uid() then
    raise exception 'Not authorized for this note' using errcode='42501';
  end if;
  perform bm_private.lock_relationship(n.relationship_id);
  if bm_private.role_in(n.relationship_id) is null then raise exception 'Not authorized for this relationship' using errcode='42501'; end if;
  kind:=bm_private.note_type(n.body);
  if kind='partner-alert' then
    if n.body::jsonb->>'version' is distinct from '2'
      or (n.body::jsonb ? 'proof' and jsonb_typeof(n.body::jsonb->'proof'->'path') is distinct from 'string') then
      raise exception 'This alert cannot be sent' using errcode='22023';
    end if;
    itype:='partner_alert'; heading:='Your partner shared a private update';
  elsif kind in ('permission-request','permission-answer','permission-report') then
    itype:='permission';
    heading:=case kind when 'permission-request' then 'Your partner is asking permission'
      when 'permission-answer' then 'Your partner answered your request' else 'Your partner sent proof' end;
  else
    raise exception 'This note cannot be sent as a notification' using errcode='22023';
  end if;
  select m.user_id into recipient from public.bm_members m where m.relationship_id=n.relationship_id and m.user_id<>auth.uid();
  if recipient is null then raise exception 'Your partner has not joined yet' using errcode='22023'; end if;
  perform bm_private.notify(n.relationship_id,recipient,'partner_alert',itype,n.id,heading);
  return jsonb_build_object('logged',true);
end $$;
