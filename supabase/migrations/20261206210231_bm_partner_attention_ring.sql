-- Proposed for the shared Supabase Backend app. Deploy the compatible send-push worker first.
begin;

set local lock_timeout = '5s';

alter table bm_private.push_tokens
  add column if not exists attention_sound boolean not null default false;

CREATE OR REPLACE FUNCTION public.bm_register_push_token(token text, platform text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        attention_sound=false,
        created_at=case when t.user_id=excluded.user_id then t.created_at else now() end;
  delete from bm_private.push_tokens t where t.user_id=uid and t.token not in
    (select k.token from bm_private.push_tokens k where k.user_id=uid order by k.last_seen_at desc limit 10);
end $function$;

create or replace function public.bm_register_push_token_v2(token text, platform text, attention_sound boolean)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.bm_register_push_token(token, platform);
  update bm_private.push_tokens t
     set attention_sound = coalesce(bm_register_push_token_v2.attention_sound, false)
   where t.token = bm_register_push_token_v2.token and t.user_id = auth.uid();
end;
$$;

revoke all on function public.bm_register_push_token_v2(text, text, boolean) from public, anon;
grant execute on function public.bm_register_push_token_v2(text, text, boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.bm_register_partner_alert(relationship_id uuid, alert_id uuid, event text, description text, proof_path text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  rid uuid:=bm_register_partner_alert.relationship_id; aid uuid:=bm_register_partner_alert.alert_id;
  path text:=bm_register_partner_alert.proof_path; msg text:=trim(bm_register_partner_alert.description);
  existing record; label text; prefix text; note jsonb;
begin
  if auth.uid() is null or rid is null or aid is null then raise exception 'Not authorized' using errcode='42501'; end if;
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship' using errcode='42501'; end if;
  select * into existing from bm_private.record_json(aid);
  if found then
    -- Idempotent retry: never duplicate and never change the stored message or proof.
    if existing.author_id is distinct from auth.uid() or existing.relationship_id<>rid or existing.rtype is distinct from 'partner-alert' then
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
    when 'attention' then 'Pay attention to me'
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
  if bm_private.engine_of(rid) = 2 then
    insert into public.bm_alerts(id,relationship_id,author_id,note_title,version,event,message,notes,proof_path)
      values(aid,rid,auth.uid(),label,2,bm_register_partner_alert.event,msg,'',path);
  else
    insert into public.bm_notes(id,relationship_id,author_id,title,body) values(aid,rid,auth.uid(),label,note::text);
  end if;
  perform set_config('bm.trusted_alert','',true);
  return jsonb_build_object('alert_id',aid);
end $function$;

create or replace function public.bm_push_claim_v2(max_count integer default 50)
returns table(notification_id uuid, token text, badge integer, attention_alert_id uuid)
language sql
security definer
set search_path to ''
as $$
  select c.notification_id, c.token, c.badge, a.id
  from public.bm_push_claim(max_count) c
  join public.bm_notifications n on n.id = c.notification_id
  left join bm_private.push_tokens t
    on t.token = c.token and t.user_id = n.user_id and t.attention_sound
  left join public.bm_alerts a
    on t.token is not null and n.kind = 'partner_alert' and n.item_type = 'partner_alert'
    and a.id = n.item_id and a.relationship_id = n.relationship_id
    and a.author_id is distinct from n.user_id and a.event = 'attention';
$$;

revoke all on function public.bm_push_claim_v2(integer) from public, anon, authenticated;
grant execute on function public.bm_push_claim_v2(integer) to service_role;

CREATE OR REPLACE FUNCTION public.bm_partner_alert_capabilities(relationship_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    'text_only_available',true,
    'attention_ring_available',true);
end $function$;

notify pgrst, 'reload schema';

commit;
