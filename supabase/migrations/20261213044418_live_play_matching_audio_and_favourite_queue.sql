alter table public.bm_live_play_sync add column audio_fingerprints jsonb not null default '{}'::jsonb;
alter table public.bm_live_play_sync add constraint bm_live_play_audio_fingerprints_bound check(jsonb_typeof(audio_fingerprints)='object' and octet_length(audio_fingerprints::text)<=10000);
create or replace function public.bm_live_play_clear_shared_payload() returns trigger language plpgsql set search_path='' as $$
begin
 if new.state='ended' or new.session_id<>old.session_id then new.shared_steps:='[]'::jsonb;new.ambient_track:=null;new.audio_fingerprints:='{}'::jsonb;end if;
 return new;
end;
$$;
create function public.bm_live_play_create_shared_v2(p_relationship_id uuid,p_steps jsonb,p_audio jsonb,p_ambient_track integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare item jsonb; audio jsonb:='{}'; narration jsonb:='[]'; result jsonb; v public.bm_live_play_sync%rowtype;
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 if p_audio is null or jsonb_typeof(p_audio)<>'object' or octet_length(p_audio::text)>10000 then raise exception 'Invalid audio manifest';end if;
 if p_audio ? 'music' and p_audio->'music'<>'null'::jsonb then
  if jsonb_typeof(p_audio->'music')<>'string' or (p_audio->>'music') !~ '^[0-9a-f]{64}$' or p_ambient_track is not null then raise exception 'Invalid music fingerprint';end if;
  audio:=jsonb_build_object('music',p_audio->>'music');
 end if;
 if p_audio ? 'narration' then
  if jsonb_typeof(p_audio->'narration')<>'array' or jsonb_typeof(p_steps)<>'array' then raise exception 'Invalid narration manifest';end if;
  if jsonb_array_length(p_audio->'narration')<>jsonb_array_length(p_steps) then raise exception 'Narration timeline mismatch';end if;
  for item in select value from jsonb_array_elements(p_audio->'narration') loop
   if item<>'null'::jsonb and (jsonb_typeof(item)<>'string' or (item#>>'{}') !~ '^[0-9a-f]{64}$') then raise exception 'Invalid narration fingerprint';end if;
   narration:=narration||jsonb_build_array(item);
  end loop;
  audio:=audio||jsonb_build_object('narration',narration);
 end if;
 result:=public.bm_live_play_create_shared(p_relationship_id,p_steps,p_ambient_track);
 update public.bm_live_play_sync s set audio_fingerprints=audio,revision=s.revision+1 where s.relationship_id=p_relationship_id and s.host_id=auth.uid() and s.session_id=(result->>'session_id')::uuid returning * into v;
 if not found then raise exception 'Shared session changed';end if;
 return to_jsonb(v)||jsonb_build_object('server_now',clock_timestamp());
end;
$$;
revoke all on function public.bm_live_play_create_shared_v2(uuid,jsonb,jsonb,integer) from public,anon;
grant execute on function public.bm_live_play_create_shared_v2(uuid,jsonb,jsonb,integer) to authenticated;

create function public.bm_live_play_favourite_set(p_relationship_id uuid,p_prompt_id text,p_value boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); settings jsonb; ids jsonb; next_ids jsonb;
begin
 if owner_id is null or p_value is null or p_prompt_id is null or length(p_prompt_id) not between 1 and 100 then raise exception 'Invalid favourite change';end if;
 -- Existing guarded merge obtains the per-account row lock in the same transaction.
 settings:=public.bm_couple_preferences_merge(p_relationship_id,owner_id,'{}'::jsonb);
 ids:=settings->'livePlayFavourites';if ids is null or jsonb_typeof(ids)<>'array' then ids:='[]'::jsonb;end if;
 select coalesce(jsonb_agg(value),'[]'::jsonb) into next_ids from jsonb_array_elements(ids) where jsonb_typeof(value)='string' and (value#>>'{}')<>p_prompt_id;
 if p_value then next_ids:=next_ids||jsonb_build_array(p_prompt_id);end if;
 if jsonb_array_length(next_ids)>400 then raise exception 'Favourite limit reached';end if;
 settings:=public.bm_couple_preferences_merge(p_relationship_id,owner_id,jsonb_build_object('livePlayFavourites',next_ids));
 return settings->'livePlayFavourites';
end;
$$;
revoke all on function public.bm_live_play_favourite_set(uuid,text,boolean) from public,anon;
grant execute on function public.bm_live_play_favourite_set(uuid,text,boolean) to authenticated;

