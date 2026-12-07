-- Live session videos (mobile task 30c0f2dd38). Either partner can send a short video (≤60 s, ≤50 MB)
-- into an active session through the existing bm_live_send_photo RPC; it is stored in the same private
-- bm-live-photos bucket under the same path and access rules as photos. Images stay limited to 10 MB,
-- enforced in the send function because the bucket limit is now 50 MB. The client caps recording at
-- 60 s; duration is not inspectable server-side, so the 50 MB size limit is the enforced bound.
-- bm_live_catalog() advertises media.videos last, which is what switches recording on in the app.
-- Additive: existing photo events, paths and policies are unchanged. Rollback (new migration): restore
-- the 10 MB image-only bucket and the previous function bodies; existing 'video' events must be kept
-- (or relabelled) before the kind check can be narrowed again.

alter table public.bm_live_events drop constraint bm_live_events_kind_check;
alter table public.bm_live_events add constraint bm_live_events_kind_check
  check (kind in ('command','finish','prompt','status','level','note','photo','video','system'));

update storage.buckets set file_size_limit=52428800,
  allowed_mime_types=array['image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/quicktime','video/webm']
  where id='bm-live-photos';

-- Same signature, owner and grants; used by the existing storage insert policy.
create or replace function bm_private.live_photo_uploadable(object_name text) returns boolean language plpgsql stable security definer set search_path='' as $$
declare parts text[]:=string_to_array(object_name,'/');
begin
  if coalesce(array_length(parts,1),0)<>4 or not bm_private.uuid_shaped(parts[1]) or not bm_private.uuid_shaped(parts[2])
    or parts[3] is distinct from auth.uid()::text
    or parts[4] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|heic|heif|mp4|mov|webm)$' then return false; end if;
  return bm_private.role_in(parts[1]::uuid) is not null and exists(select 1 from public.bm_live_sessions s
    where s.id=parts[2]::uuid and s.relationship_id=parts[1]::uuid and s.status<>'ended');
end $$;

-- Attaches an uploaded photo or video. The stored MIME type must match the file extension's media
-- group, so a video can't be passed off as a photo or vice versa.
create or replace function public.bm_live_send_photo(session_id uuid, photo_path text, caption text default '') returns public.bm_live_events
language plpgsql security definer set search_path='' as $$
declare s public.bm_live_sessions; prefix text; mime text; bytes bigint; is_video boolean;
  txt text:=coalesce(trim(bm_live_send_photo.caption),'');
begin
  s:=bm_private.live_lock(bm_live_send_photo.session_id);
  if s.status<>'active' then raise exception 'This live session is not active' using errcode='22023'; end if;
  if char_length(txt)>140 then raise exception 'Caption can be up to 140 characters' using errcode='22023'; end if;
  prefix:=s.relationship_id::text||'/'||s.id::text||'/'||auth.uid()::text||'/';
  if bm_live_send_photo.photo_path is null or left(bm_live_send_photo.photo_path,length(prefix))<>prefix
    or not bm_private.live_photo_uploadable(bm_live_send_photo.photo_path) then
    raise exception 'Photo location does not match this session' using errcode='22023';
  end if;
  select o.metadata->>'mimetype',(o.metadata->>'size')::bigint into mime,bytes from storage.objects o
    where o.bucket_id='bm-live-photos' and o.name=bm_live_send_photo.photo_path and o.owner_id=auth.uid()::text;
  if not found then raise exception 'Upload the photo before sending it' using errcode='22023'; end if;
  is_video:=bm_live_send_photo.photo_path ~ '\.(mp4|mov|webm)$';
  if is_video then
    if mime is null or mime not in ('video/mp4','video/quicktime','video/webm') then
      raise exception 'Only MP4, MOV or WebM videos can be sent' using errcode='22023';
    end if;
    if bytes is not null and bytes>52428800 then raise exception 'Videos can be up to 50 MB' using errcode='22023'; end if;
  else
    if mime is null or mime not like 'image/%' then raise exception 'Only photos can be sent' using errcode='22023'; end if;
    if bytes is not null and bytes>10485760 then raise exception 'Photos can be up to 10 MB' using errcode='22023'; end if;
  end if;
  if bm_private.live_photo_referenced(bm_live_send_photo.photo_path) then
    raise exception 'This photo was already sent' using errcode='23505';
  end if;
  if is_video then
    return bm_private.live_event(s,'video','video',nullif(txt,''),'🎥',null,bm_live_send_photo.photo_path);
  end if;
  return bm_private.live_event(s,'photo','photo',nullif(txt,''),'📸',null,bm_live_send_photo.photo_path);
end $$;

-- Recap gains a videos count; otherwise identical to 20261009130000.
create or replace function bm_private.live_finish(sid uuid, reason text) returns void language plpgsql security definer set search_path='' as $$
declare s public.bm_live_sessions; recap jsonb; recipient uuid;
begin
  select * into s from public.bm_live_sessions where id=sid and status<>'ended' for update;
  if not found then return; end if;
  perform bm_private.live_event(s,'system',reason,case reason
    when 'safeword' then 'Safeword: session stopped' when 'expired' then 'Session timed out'
    when 'closed' then 'Relationship closed' else 'Session ended' end);
  with ev as (select * from public.bm_live_events where session_id=sid)
  select jsonb_build_object(
    'end_reason',reason,
    'safeword_used',reason='safeword',
    'duration_seconds',greatest(0,floor(extract(epoch from now()-coalesce(s.joined_at,s.started_at))))::int,
    'commands',coalesce((select jsonb_agg(jsonb_build_object('label',x.label,'emoji',x.emoji,'count',x.n) order by x.n desc,x.label)
      from (select label,max(emoji) emoji,count(*) n from ev where kind='command' group by label) x),'[]'::jsonb),
    'statuses',coalesce((select jsonb_agg(jsonb_build_object('label',x.label,'emoji',x.emoji,'count',x.n) order by x.n desc,x.label)
      from (select label,max(emoji) emoji,count(*) n from ev where kind='status' group by label) x),'[]'::jsonb),
    'prompts',coalesce((select jsonb_agg(label order by id) from ev where kind='prompt'),'[]'::jsonb),
    'finishes',coalesce((select jsonb_agg(label order by id) from ev where kind='finish'),'[]'::jsonb),
    'orgasms',(select count(*) from ev where kind='status' and code='orgasm'),
    'peak_level',(select max(level) from ev where kind='level'),
    'level_timeline',coalesce((select jsonb_agg(jsonb_build_array(
      floor(extract(epoch from created_at-coalesce(s.joined_at,s.started_at)))::int,level) order by id)
      from ev where kind='level'),'[]'::jsonb),
    'photos',(select count(*) from ev where kind='photo'),
    'videos',(select count(*) from ev where kind='video'),
    'control_changes',(select count(*) from ev where kind='system' and code='control_changed'),
    'events',(select count(*) from ev where kind<>'system'))
  into recap;
  update public.bm_live_sessions set status='ended',ended_at=now(),ended_by=auth.uid(),end_reason=reason,
    pending_controller_id=null,pending_requested_by=null,summary=recap where id=sid;
  if reason='closed' then return; end if;
  for recipient in select user_id from public.bm_members where relationship_id=s.relationship_id loop
    if reason='safeword' and recipient is distinct from auth.uid() then
      perform bm_private.notify_upsert(s.relationship_id,recipient,'live_safeword','live_session',s.id,
        'Live session stopped','Your partner used the safeword. Check in with them.');
    end if;
    perform bm_private.notify_upsert(s.relationship_id,recipient,'live_archive','live_session',s.id,
      'Live session saved','Your session recap is ready in the archive.');
  end loop;
end $$;

-- Shipped last: media.videos=true is what enables recording in the app.
create or replace function public.bm_live_catalog() returns jsonb language sql stable security definer set search_path='' as $$
  select bm_private.live_catalog()
    ||jsonb_build_object('media',jsonb_build_object('videos',true,'max_video_seconds',60,'max_video_bytes',52428800))
    ||jsonb_build_object('custom_buttons',coalesce((
    select jsonb_agg(jsonb_build_object('id',b.id,'side',b.side,'label',b.label,'emoji',b.emoji,'sort_order',b.sort_order)
      order by b.side,b.sort_order,b.created_at)
    from public.bm_live_buttons b where bm_private.role_in(b.relationship_id) is not null),'[]'::jsonb))
$$;

notify pgrst, 'reload schema';
