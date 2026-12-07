-- An unknown partner code, or one for a closed relationship, used to reach lock_relationship(NULL) and
-- return 42501 "Relationship is unavailable" (HTTP 403). Report the documented 22023 code error instead.
-- Same signature and security settings, so existing grants (authenticated only) are unchanged.
create or replace function public.bm_join_relationship(join_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; normalized text:=upper(trim(join_code));
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if exists(select 1 from public.bm_members where user_id=auth.uid()) then raise exception 'You already belong to a relationship' using errcode='22023'; end if;
  if normalized is null or normalized !~ '^[0-9A-F]{32}$' then raise exception 'Invalid, expired, or used partner code' using errcode='22023'; end if;
  select c.relationship_id into rid from public.bm_partner_codes c join public.bm_relationships r on r.id=c.relationship_id and r.closed_at is null
    where c.code_hash=encode(extensions.digest(normalized,'sha256'),'hex');
  if rid is null then raise exception 'Invalid, expired, or used partner code' using errcode='22023'; end if;
  perform bm_private.lock_relationship(rid);
  perform 1 from public.bm_partner_codes where relationship_id=rid and code_hash=encode(extensions.digest(normalized,'sha256'),'hex') and used_at is null and expires_at>now() for update;
  if not found or exists(select 1 from public.bm_members where relationship_id=rid and role='wife') then raise exception 'Invalid, expired, or used partner code' using errcode='22023'; end if;
  insert into public.bm_members(relationship_id,user_id,role) values(rid,auth.uid(),'wife');
  insert into public.bm_profiles(user_id) values(auth.uid()) on conflict do nothing;
  update public.bm_partner_codes set used_at=now() where relationship_id=rid;
  -- This definer RPC can only attach previously unassigned records to the newly joined Wife.
  -- Direct Wife writes still fail RLS; the guard verifies that no other field changes.
  update public.bm_habits set assigned_to=auth.uid() where relationship_id=rid and assigned_to is null;
  update public.bm_rewards set assigned_to=auth.uid() where relationship_id=rid and assigned_to is null;
  update public.bm_punishments set assigned_to=auth.uid() where relationship_id=rid and assigned_to is null;
  perform bm_private.emit(rid,'partner_joined','relationship',rid);
  return jsonb_build_object('relationship_id',rid,'role','wife');
end $$;
