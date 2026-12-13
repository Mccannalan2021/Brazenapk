alter table public.bm_live_play_sync add column shared_steps jsonb not null default '[]'::jsonb, add column ambient_track integer check (ambient_track between 0 and 49);
alter table public.bm_live_play_sync add constraint bm_live_play_shared_steps_bound check (jsonb_typeof(shared_steps)='array' and jsonb_array_length(shared_steps)<=100 and octet_length(shared_steps::text)<=150000);
create function public.bm_live_play_clear_shared_payload() returns trigger language plpgsql set search_path='' as $$
begin
 if new.state='ended' or new.session_id<>old.session_id then new.shared_steps:='[]'::jsonb;new.ambient_track:=null;end if;
 return new;
end;
$$;
revoke all on function public.bm_live_play_clear_shared_payload() from public,anon,authenticated;
create trigger bm_live_play_clear_shared_payload before update on public.bm_live_play_sync for each row execute function public.bm_live_play_clear_shared_payload();
create function public.bm_live_play_create_shared(p_relationship_id uuid,p_steps jsonb,p_ambient_track integer default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); step jsonb; durations integer[]:='{}'; cleaned jsonb:='[]'; result jsonb; v public.bm_live_play_sync%rowtype;
begin
 if actor is null then raise exception 'Sign in required';end if;
 if p_steps is null or jsonb_typeof(p_steps)<>'array' then raise exception 'Invalid shared timeline';end if;
 if jsonb_array_length(p_steps) not between 1 and 100 or octet_length(p_steps::text)>150000 then raise exception 'Invalid shared timeline size';end if;
 if p_ambient_track is not null and p_ambient_track not between 0 and 49 then raise exception 'Unknown ambient track';end if;
 for step in select value from jsonb_array_elements(p_steps) loop
  if jsonb_typeof(step)<>'object' or jsonb_typeof(step->'text') is distinct from 'string' or length(btrim(step->>'text')) not between 1 and 250 or jsonb_typeof(step->'seconds') is distinct from 'number' or (step->>'seconds') !~ '^[0-9]{1,5}$' or coalesce(step->>'partner','') not in ('wife','husband','both') or coalesce(step->>'countdownBeep','0') not in ('0','3','5','10') then raise exception 'Invalid shared step';end if;
  durations:=array_append(durations,(step->>'seconds')::integer);
  cleaned:=cleaned||jsonb_build_array(jsonb_build_object('text',step->>'text','seconds',(step->>'seconds')::integer,'partner',step->>'partner','countdownBeep',coalesce(step->>'countdownBeep','0')::integer));
 end loop;
 result:=public.bm_live_play_sync_command(p_relationship_id,'create',null,durations);
 update public.bm_live_play_sync s set shared_steps=cleaned,ambient_track=p_ambient_track,revision=s.revision+1 where s.relationship_id=p_relationship_id and s.host_id=actor and s.session_id=(result->>'session_id')::uuid returning * into v;
 if not found then raise exception 'Shared session changed';end if;
 return to_jsonb(v)||jsonb_build_object('server_now',clock_timestamp());
end;
$$;
revoke all on function public.bm_live_play_create_shared(uuid,jsonb,integer) from public,anon;
grant execute on function public.bm_live_play_create_shared(uuid,jsonb,integer) to authenticated;

