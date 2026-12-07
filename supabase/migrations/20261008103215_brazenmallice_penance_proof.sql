-- Penance completion requires photo/video proof stored privately and visible only to the couple.
-- Path convention: {relationship_id}/{punishment_id}/{uuid}.{ext}
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('bm-penance-proof','bm-penance-proof',false,52428800,
  array['image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/quicktime','video/webm']);

alter table public.bm_punishment_completions
  add column proof_path text check (length(proof_path)<=300),
  add column proof_type text check (proof_type in ('photo','video')),
  add column proof_mime text check (length(proof_mime)<=100);
-- Legacy completions predate proof; every new completion goes through the RPC below.

-- Storage policy helpers. Paths are untrusted text, so validate UUID shape before casting.
create function bm_private.proof_member(object_name text) returns boolean language sql stable security definer set search_path='' as $$
  select case when (storage.foldername(object_name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then bm_private.role_in(((storage.foldername(object_name))[1])::uuid) is not null else false end
$$;
create function bm_private.proof_uploadable(object_name text) returns boolean language plpgsql stable security definer set search_path='' as $$
declare parts text[]:=storage.foldername(object_name); uuid_shape text:='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if coalesce(array_length(parts,1),0)<>2 or parts[1] !~ uuid_shape or parts[2] !~ uuid_shape then return false; end if;
  return bm_private.role_in(parts[1]::uuid)='wife' and exists(
    select 1 from public.bm_punishments p where p.id=parts[2]::uuid and p.relationship_id=parts[1]::uuid
      and p.assigned_to=auth.uid() and p.active
      and not exists(select 1 from public.bm_punishment_completions c where c.punishment_id=p.id));
end $$;
create function bm_private.proof_referenced(object_name text) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.bm_punishment_completions where proof_path=object_name)
$$;

create policy bm_proof_insert on storage.objects for insert to authenticated
  with check (bucket_id='bm-penance-proof' and bm_private.proof_uploadable(name));
create policy bm_proof_read on storage.objects for select to authenticated
  using (bucket_id='bm-penance-proof' and bm_private.proof_member(name));
-- Uploader may clean up an abandoned upload; attached proof is immutable. No UPDATE policy.
create policy bm_proof_delete on storage.objects for delete to authenticated
  using (bucket_id='bm-penance-proof' and owner_id=auth.uid()::text and not bm_private.proof_referenced(name));

-- Remove the proof-less signature so completion cannot bypass proof.
drop function public.bm_complete_punishment(uuid);
create function public.bm_complete_punishment(punishment_id uuid, proof_path text, proof_type text)
returns public.bm_punishment_completions language plpgsql security definer set search_path='' as $$
declare p public.bm_punishments; c public.bm_punishment_completions; rid uuid; mime text; husband uuid;
begin
  select relationship_id into rid from public.bm_punishments where id=punishment_id;
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid,'wife');
  select * into p from public.bm_punishments where id=punishment_id;
  if p.assigned_to is distinct from auth.uid() then raise exception 'Not your assignment' using errcode='42501'; end if;
  select * into c from public.bm_punishment_completions where bm_punishment_completions.punishment_id=bm_complete_punishment.punishment_id;
  if found then return c; end if;
  if not p.active then raise exception 'Punishment is inactive' using errcode='22023'; end if;
  if proof_type is null or proof_type not in ('photo','video') then raise exception 'A photo or video proof is required' using errcode='22023'; end if;
  if proof_path is null or left(proof_path,length(rid::text||'/'||p.id::text||'/'))<>rid::text||'/'||p.id::text||'/' then
    raise exception 'Invalid proof location' using errcode='22023';
  end if;
  select o.metadata->>'mimetype' into mime from storage.objects o
    where o.bucket_id='bm-penance-proof' and o.name=bm_complete_punishment.proof_path and o.owner_id=auth.uid()::text;
  if not found then raise exception 'Upload the proof before completing' using errcode='22023'; end if;
  if mime is null or mime not like (case proof_type when 'photo' then 'image/%' else 'video/%' end) then
    raise exception 'The proof file does not match the selected proof type' using errcode='22023';
  end if;
  insert into public.bm_punishment_completions(punishment_id,relationship_id,completed_by,proof_path,proof_type,proof_mime)
    values(p.id,rid,auth.uid(),bm_complete_punishment.proof_path,bm_complete_punishment.proof_type,mime) returning * into c;
  perform bm_private.emit(rid,'punishment_completed','punishment',p.id,jsonb_build_object('title',p.title,'proof_type',bm_complete_punishment.proof_type));
  select user_id into husband from public.bm_members where relationship_id=rid and role='husband';
  perform bm_private.notify_upsert(rid,husband,'proof_submitted','punishment',p.id,'Proof submitted for '||p.title,'');
  return c;
end $$;

-- Account deletion must remove storage objects the user owns before Auth will delete them.
-- Service-role only: lists one user's private BrazenMallice objects for the delete-account function.
create function public.bm_owned_storage_objects(target uuid) returns table(bucket_id text, name text)
language sql stable security definer set search_path='' as $$
  select o.bucket_id,o.name from storage.objects o
  where o.owner_id=target::text and o.bucket_id in ('bm-avatars','bm-penance-proof')
$$;

revoke all on function bm_private.proof_member(text), bm_private.proof_uploadable(text), bm_private.proof_referenced(text) from public,anon,authenticated;
grant execute on function bm_private.proof_member(text), bm_private.proof_uploadable(text), bm_private.proof_referenced(text) to authenticated;
revoke all on function public.bm_complete_punishment(uuid,text,text) from public,anon;
grant execute on function public.bm_complete_punishment(uuid,text,text) to authenticated;
revoke all on function public.bm_owned_storage_objects(uuid) from public,anon,authenticated;
grant execute on function public.bm_owned_storage_objects(uuid) to service_role;
