-- Shared timer only: no private prompt text, recordings, or remote device commands.
create table public.bm_live_play_sync (
 relationship_id uuid primary key references public.bm_relationships(id) on delete cascade,
 session_id uuid not null default gen_random_uuid(),
 host_id uuid not null references auth.users(id) on delete cascade,
 guest_id uuid not null references auth.users(id) on delete cascade,
 durations integer[] not null,
 step_index integer not null default 1,
 state text not null default 'waiting' check(state in ('waiting','running','paused','ended')),
 host_ready boolean not null default false,
 guest_ready boolean not null default false,
 remaining_ms integer not null check(remaining_ms between 0 and 10800000),
 deadline_at timestamptz,
 expires_at timestamptz not null,
 revision bigint not null default 1,
 updated_at timestamptz not null default now(),
 check(host_id<>guest_id),
 check(cardinality(durations) between 1 and 100),
 check(step_index between 1 and cardinality(durations))
);
alter table public.bm_live_play_sync enable row level security;
revoke all on public.bm_live_play_sync from public,anon,authenticated;
grant select on public.bm_live_play_sync to authenticated;
create policy bm_live_play_sync_read on public.bm_live_play_sync for select to authenticated using (
 (select auth.uid()) in (host_id,guest_id)
 and expires_at>now()
 and exists(select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id where m.relationship_id=bm_live_play_sync.relationship_id and m.user_id=(select auth.uid()) and r.closed_at is null)
);
create index bm_live_play_sync_host_idx on public.bm_live_play_sync(host_id);
create index bm_live_play_sync_guest_idx on public.bm_live_play_sync(guest_id);

create or replace function public.bm_live_play_sync_command(
 p_relationship_id uuid,
 p_action text,
 p_session_id uuid default null,
 p_durations integer[] default null
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
 actor uuid:=auth.uid();
 other_id uuid;
 v public.bm_live_play_sync%rowtype;
 t timestamptz:=clock_timestamp();
begin
 if actor is null or not exists(
   select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id
   where m.relationship_id=p_relationship_id and m.user_id=actor and r.closed_at is null
 ) then raise exception 'Active membership required'; end if;
 if p_action='create' then
   select m.user_id into other_id from public.bm_members m where m.relationship_id=p_relationship_id and m.user_id<>actor limit 1;
   if other_id is null then raise exception 'Connect a partner first'; end if;
   if p_durations is null or array_ndims(p_durations)<>1 or array_lower(p_durations,1)<>1 or cardinality(p_durations) not between 1 and 100 or exists(select 1 from unnest(p_durations) n where n is null or n<1 or n>10800) or (select sum(n) from unnest(p_durations) n)>10800 then raise exception 'Choose a timeline of 1 to 100 steps and at most three hours'; end if;
   insert into public.bm_live_play_sync(relationship_id,host_id,guest_id,durations,remaining_ms,expires_at)
   values(p_relationship_id,actor,other_id,p_durations,p_durations[1]*1000,t+interval '30 minutes')
   on conflict(relationship_id) do update set session_id=gen_random_uuid(),host_id=excluded.host_id,guest_id=excluded.guest_id,durations=excluded.durations,step_index=1,state='waiting',host_ready=false,guest_ready=false,remaining_ms=excluded.remaining_ms,deadline_at=null,expires_at=excluded.expires_at,revision=public.bm_live_play_sync.revision+1,updated_at=t
   where public.bm_live_play_sync.state='ended' or public.bm_live_play_sync.expires_at<=t
   returning * into v;
   if not found then raise exception 'A shared timer already exists; open it or end it first'; end if;
 else
   select * into v from public.bm_live_play_sync s where s.relationship_id=p_relationship_id and actor in(s.host_id,s.guest_id) and s.expires_at>t for update;
   if not found then return null; end if;
   if p_action='read' then
     return to_jsonb(v)||jsonb_build_object('server_now',t);
   end if;
   if p_session_id is null or p_session_id<>v.session_id then raise exception 'Shared timer changed; reopen it'; end if;
   if p_action='stop' then
     v.state:='ended';v.deadline_at:=null;v.remaining_ms:=0;v.host_ready:=false;v.guest_ready:=false;
   elsif p_action in ('ready','unready') and v.state in ('waiting','paused') and v.remaining_ms>0 then
     if actor=v.host_id then v.host_ready:=p_action='ready'; else v.guest_ready:=p_action='ready'; end if;
   elsif p_action='start' and v.state in ('waiting','paused') and v.remaining_ms>0 and v.host_ready and v.guest_ready then
     v.state:='running';v.deadline_at:=t+v.remaining_ms*interval '1 millisecond';v.host_ready:=false;v.guest_ready:=false;
   elsif p_action='pause' and v.state='running' then
     v.remaining_ms:=greatest(0,ceil(extract(epoch from(v.deadline_at-t))*1000)::integer);
     v.state:='paused';v.deadline_at:=null;v.host_ready:=false;v.guest_ready:=false;
   elsif (p_action='skip' and v.state in ('running','paused')) or (p_action='advance' and ((v.state='running' and v.deadline_at<=t) or (v.state='paused' and v.remaining_ms=0))) then
     v.deadline_at:=null;v.host_ready:=false;v.guest_ready:=false;
     if v.step_index>=cardinality(v.durations) then v.state:='ended';v.remaining_ms:=0;
     else v.step_index:=v.step_index+1;v.state:='waiting';v.remaining_ms:=v.durations[v.step_index]*1000;end if;
   else raise exception 'This action is not available in the current timer state';end if;
   update public.bm_live_play_sync s set
     state=v.state,step_index=v.step_index,host_ready=v.host_ready,guest_ready=v.guest_ready,remaining_ms=v.remaining_ms,deadline_at=v.deadline_at,
     expires_at=case when v.state='running' then v.deadline_at+interval '30 minutes' else t+interval '30 minutes' end,
     revision=s.revision+1,updated_at=t
   where s.relationship_id=p_relationship_id returning * into v;
 end if;
 return to_jsonb(v)||jsonb_build_object('server_now',t);
end;
$$;
revoke all on function public.bm_live_play_sync_command(uuid,text,uuid,integer[]) from public,anon;
grant execute on function public.bm_live_play_sync_command(uuid,text,uuid,integer[]) to authenticated;
alter publication supabase_realtime add table public.bm_live_play_sync;

