-- Brazen couple experience, mutual position proposals, private voice storage and deadline unlock codes.
-- Applied to the confirmed BrazenMalice BE App backend on 2026-12-05. Do not apply to other Supabase projects.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.bm_couple_preferences (
  relationship_id uuid not null references public.bm_relationships(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (relationship_id, user_id)
);
alter table public.bm_couple_preferences enable row level security;
drop policy if exists "couple preferences own member" on public.bm_couple_preferences;
create policy "couple preferences own member" on public.bm_couple_preferences
  for all to authenticated
  using (
    user_id = (select auth.uid()) and exists (
      select 1 from public.bm_members m
      join public.bm_relationships r on r.id = m.relationship_id
      where m.relationship_id = bm_couple_preferences.relationship_id
        and m.user_id = (select auth.uid()) and r.closed_at is null
    )
  )
  with check (
    user_id = (select auth.uid()) and exists (
      select 1 from public.bm_members m
      join public.bm_relationships r on r.id = m.relationship_id
      where m.relationship_id = bm_couple_preferences.relationship_id
        and m.user_id = (select auth.uid()) and r.closed_at is null
    )
  );
grant select, insert, update on public.bm_couple_preferences to authenticated;

create table if not exists public.bm_position_proposals (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id) on delete cascade,
  position_id text not null,
  position_name text not null,
  category text not null,
  proposed_by uuid not null references auth.users(id),
  husband_response text check (husband_response in ('yes','no')),
  wife_response text check (wife_response in ('yes','no')),
  status text not null default 'pending' check (status in ('pending','unlocked','declined')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index if not exists bm_position_one_pending_per_relationship
  on public.bm_position_proposals(relationship_id) where status = 'pending';
create index if not exists bm_position_proposals_relationship_recent
  on public.bm_position_proposals(relationship_id, created_at desc);
alter table public.bm_position_proposals enable row level security;
drop policy if exists "position proposals visible to active couple" on public.bm_position_proposals;
create policy "position proposals visible to active couple" on public.bm_position_proposals
  for select to authenticated using (
    exists (
      select 1 from public.bm_members m
      join public.bm_relationships r on r.id = m.relationship_id
      where m.relationship_id = bm_position_proposals.relationship_id
        and m.user_id = (select auth.uid()) and r.closed_at is null
    )
  );
revoke insert, update, delete on public.bm_position_proposals from anon, authenticated;
grant select on public.bm_position_proposals to authenticated;

create or replace function public.bm_position_proposal_create(
  p_position_id text, p_position_name text, p_category text
) returns public.bm_position_proposals
language plpgsql security definer set search_path = public, extensions
as $$
declare v_rid uuid; v_row public.bm_position_proposals;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id into v_rid
  from bm_members m join bm_relationships r on r.id = m.relationship_id
  where m.user_id = auth.uid() and r.closed_at is null
  order by m.joined_at desc limit 1;
  if v_rid is null then raise exception 'An active partner connection is required'; end if;
  if coalesce(length(trim(p_position_id)),0) = 0 or coalesce(length(trim(p_position_name)),0) = 0 then
    raise exception 'Choose a position first';
  end if;
  if exists (select 1 from bm_position_proposals where relationship_id=v_rid and position_id=p_position_id and status='unlocked') then
    raise exception 'That position is already unlocked';
  end if;
  insert into bm_position_proposals(relationship_id,position_id,position_name,category,proposed_by)
  values(v_rid,trim(p_position_id),left(trim(p_position_name),120),left(trim(p_category),40),auth.uid())
  returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Finish the current position proposal before drawing another';
end;
$$;

create or replace function public.bm_position_proposal_current()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_rid uuid; v_row public.bm_position_proposals;
begin
  select m.relationship_id into v_rid
  from bm_members m join bm_relationships r on r.id=m.relationship_id
  where m.user_id=auth.uid() and r.closed_at is null
  order by m.joined_at desc limit 1;
  if v_rid is null then return null; end if;
  select * into v_row from bm_position_proposals
  where relationship_id=v_rid and status='pending'
  order by created_at desc limit 1;
  if not found then return null; end if;
  return jsonb_build_object(
    'id',v_row.id,'position_id',v_row.position_id,'position_name',v_row.position_name,
    'category',v_row.category,'status',v_row.status,'created_at',v_row.created_at,
    'my_response',case when exists(select 1 from bm_members where relationship_id=v_rid and user_id=auth.uid() and role='husband')
      then v_row.husband_response else v_row.wife_response end
  );
end;
$$;

create or replace function public.bm_position_proposal_respond(p_proposal_id uuid,p_decision text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_rid uuid; v_role text; v_row public.bm_position_proposals; v_unlock_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if p_decision not in ('yes','no') then raise exception 'Choose yes or no'; end if;
  select m.relationship_id,m.role into v_rid,v_role
  from bm_members m join bm_relationships r on r.id=m.relationship_id
  where m.user_id=auth.uid() and r.closed_at is null
  order by m.joined_at desc limit 1;
  if v_rid is null or v_role not in ('husband','wife') then raise exception 'Active partner connection required'; end if;
  select * into v_row from bm_position_proposals
  where id=p_proposal_id and relationship_id=v_rid for update;
  if not found or v_row.status <> 'pending' then raise exception 'This proposal is no longer active'; end if;
  if v_role='husband' then
    update bm_position_proposals set husband_response=p_decision where id=p_proposal_id returning * into v_row;
  else
    update bm_position_proposals set wife_response=p_decision where id=p_proposal_id returning * into v_row;
  end if;
  if v_row.husband_response='no' or v_row.wife_response='no' then
    update bm_position_proposals set status='declined',resolved_at=now() where id=p_proposal_id;
    return jsonb_build_object('status','declined','message','Not a mutual match this time');
  end if;
  if v_row.husband_response='yes' and v_row.wife_response='yes' then
    update bm_position_proposals set status='unlocked',resolved_at=now() where id=p_proposal_id returning * into v_row;
    insert into bm_notes(id,relationship_id,author_id,title,body)
    values(
      gen_random_uuid(),v_rid,auth.uid(),v_row.position_name,
      jsonb_build_object('type','position-unlock','version',1,'position_id',v_row.position_id,'name',v_row.position_name,'category',v_row.category,'proposal_id',v_row.id)::text
    );
    return jsonb_build_object('status','unlocked','message','You both agreed. The position is now unlocked.');
  end if;
  return jsonb_build_object('status','pending','message','Waiting for both partners');
end;
$$;

create table if not exists public.bm_deadline_lock_codes (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id) on delete cascade,
  locked_user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists bm_deadline_lock_codes_active
  on public.bm_deadline_lock_codes(relationship_id,locked_user_id,expires_at desc);
alter table public.bm_deadline_lock_codes enable row level security;
revoke all on public.bm_deadline_lock_codes from anon, authenticated;

create or replace function public.bm_deadline_code_generate()
returns text language plpgsql security definer set search_path = public, extensions
as $$
declare v_rid uuid; v_wife uuid; v_code text; v_husband_opt boolean; v_wife_opt boolean;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id into v_rid from bm_members m join bm_relationships r on r.id=m.relationship_id
  where m.user_id=auth.uid() and m.role='husband' and r.closed_at is null limit 1;
  if v_rid is null then raise exception 'Only the husband account can generate this code'; end if;
  select user_id into v_wife from bm_members where relationship_id=v_rid and role='wife' limit 1;
  if v_wife is null then raise exception 'Partner has not joined'; end if;
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_husband_opt
    from bm_couple_preferences where relationship_id=v_rid and user_id=auth.uid();
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_wife_opt
    from bm_couple_preferences where relationship_id=v_rid and user_id=v_wife;
  if not coalesce(v_husband_opt,false) or not coalesce(v_wife_opt,false) then
    raise exception 'Both partners must opt in before deadline lock can be used';
  end if;
  v_code := lpad((mod(get_byte(extensions.gen_random_bytes(4),0)::bigint*16777216 +
    get_byte(extensions.gen_random_bytes(4),1)::bigint*65536 +
    get_byte(extensions.gen_random_bytes(4),2)::bigint*256 +
    get_byte(extensions.gen_random_bytes(4),3)::bigint,1000000))::text,6,'0');
  update bm_deadline_lock_codes set used_at=coalesce(used_at,now())
    where relationship_id=v_rid and locked_user_id=v_wife and used_at is null;
  insert into bm_deadline_lock_codes(relationship_id,locked_user_id,code_hash,expires_at)
  values(v_rid,v_wife,encode(extensions.digest(v_code,'sha256'),'hex'),now()+interval '5 minutes');
  return v_code;
end;
$$;

create or replace function public.bm_deadline_code_verify(p_code text)
returns boolean language plpgsql security definer set search_path = public, extensions
as $$
declare v_rid uuid; v_row bm_deadline_lock_codes;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id into v_rid from bm_members m join bm_relationships r on r.id=m.relationship_id
  where m.user_id=auth.uid() and m.role='wife' and r.closed_at is null limit 1;
  if v_rid is null then return false; end if;
  select * into v_row from bm_deadline_lock_codes
  where relationship_id=v_rid and locked_user_id=auth.uid() and used_at is null and expires_at>now()
  order by created_at desc limit 1 for update;
  if not found or v_row.attempts >= 5 then return false; end if;
  if v_row.code_hash=encode(extensions.digest(coalesce(p_code,''),'sha256'),'hex') then
    update bm_deadline_lock_codes set used_at=now() where id=v_row.id;
    return true;
  end if;
  update bm_deadline_lock_codes set attempts=attempts+1 where id=v_row.id;
  return false;
end;
$$;

revoke all on function public.bm_position_proposal_create(text,text,text) from public, anon;
revoke all on function public.bm_position_proposal_current() from public, anon;
revoke all on function public.bm_position_proposal_respond(uuid,text) from public, anon;
revoke all on function public.bm_deadline_code_generate() from public, anon;
revoke all on function public.bm_deadline_code_verify(text) from public, anon;
grant execute on function public.bm_position_proposal_create(text,text,text) to authenticated;
grant execute on function public.bm_position_proposal_current() to authenticated;
grant execute on function public.bm_position_proposal_respond(uuid,text) to authenticated;
grant execute on function public.bm_deadline_code_generate() to authenticated;
grant execute on function public.bm_deadline_code_verify(text) to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('bm-voice-samples','bm-voice-samples',false,26214400,array['audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg','audio/webm'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "voice sample owner upload" on storage.objects;
create policy "voice sample owner upload" on storage.objects for insert to authenticated
with check (
  bucket_id='bm-voice-samples'
  and (storage.foldername(name))[2]=(select auth.uid())::text
  and exists(select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id
    where m.relationship_id=((storage.foldername(name))[1])::uuid and m.user_id=auth.uid() and r.closed_at is null)
);
drop policy if exists "voice sample owner read" on storage.objects;
create policy "voice sample owner read" on storage.objects for select to authenticated
using (bucket_id='bm-voice-samples' and (storage.foldername(name))[2]=(select auth.uid())::text);
drop policy if exists "voice sample owner delete" on storage.objects;
create policy "voice sample owner delete" on storage.objects for delete to authenticated
using (bucket_id='bm-voice-samples' and (storage.foldername(name))[2]=(select auth.uid())::text);


-- App-only deadline lock sessions. A session is created only for an overdue, enabled deadline
-- assigned to the signed-in wife, and only when both partners opted in.
create table if not exists public.bm_deadline_lock_sessions (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id) on delete cascade,
  locked_user_id uuid not null references auth.users(id) on delete cascade,
  occurrence_id uuid not null references public.bm_habit_occurrences(id) on delete cascade,
  task_title text not null,
  deadline_at timestamptz not null,
  locked_at timestamptz not null default now(),
  unlocked_at timestamptz,
  unlock_reason text check (unlock_reason in ('code','emergency'))
);
create unique index if not exists bm_deadline_one_active_lock_per_user
  on public.bm_deadline_lock_sessions(relationship_id,locked_user_id)
  where unlocked_at is null;
alter table public.bm_deadline_lock_sessions enable row level security;
drop policy if exists "deadline lock owner can read own lock" on public.bm_deadline_lock_sessions;
create policy "deadline lock owner can read own lock" on public.bm_deadline_lock_sessions
  for select to authenticated using (locked_user_id=(select auth.uid()));
revoke all on public.bm_deadline_lock_sessions from anon, authenticated;
grant select on public.bm_deadline_lock_sessions to authenticated;
alter table public.bm_deadline_lock_codes
  add column if not exists lock_session_id uuid references public.bm_deadline_lock_sessions(id) on delete cascade;

create or replace function public.bm_deadline_lock_sync()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_rid uuid; v_role text; v_partner uuid; v_own_opt boolean; v_partner_opt boolean;
        v_session bm_deadline_lock_sessions; v_task record;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id,m.role into v_rid,v_role
  from bm_members m join bm_relationships r on r.id=m.relationship_id
  where m.user_id=auth.uid() and r.closed_at is null limit 1;
  if v_rid is null or v_role <> 'wife' then return null; end if;
  select user_id into v_partner from bm_members where relationship_id=v_rid and role='husband' limit 1;
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_own_opt
    from bm_couple_preferences where relationship_id=v_rid and user_id=auth.uid();
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_partner_opt
    from bm_couple_preferences where relationship_id=v_rid and user_id=v_partner;
  if not coalesce(v_own_opt,false) or not coalesce(v_partner_opt,false) then return null; end if;
  select * into v_session from bm_deadline_lock_sessions
  where relationship_id=v_rid and locked_user_id=auth.uid() and unlocked_at is null
  order by locked_at desc limit 1;
  if found then
    return jsonb_build_object('id',v_session.id,'task_title',v_session.task_title,'deadline_at',v_session.deadline_at,'locked_at',v_session.locked_at);
  end if;
  select o.id as occurrence_id,h.title,o.due_at
    into v_task
  from bm_habit_occurrences o
  join bm_habits h on h.id=o.habit_id and h.relationship_id=o.relationship_id
  where o.relationship_id=v_rid
    and o.assigned_to=auth.uid()
    and h.deadline_enabled=true
    and o.completed_at is null
    and o.due_at <= now()
  order by o.due_at asc limit 1;
  if not found then return null; end if;
  insert into bm_deadline_lock_sessions(relationship_id,locked_user_id,occurrence_id,task_title,deadline_at)
  values(v_rid,auth.uid(),v_task.occurrence_id,v_task.title,v_task.due_at)
  returning * into v_session;
  return jsonb_build_object('id',v_session.id,'task_title',v_session.task_title,'deadline_at',v_session.deadline_at,'locked_at',v_session.locked_at);
end;
$$;

create or replace function public.bm_deadline_code_generate()
returns text language plpgsql security definer set search_path = public, extensions
as $$
declare v_rid uuid; v_wife uuid; v_code text; v_husband_opt boolean; v_wife_opt boolean; v_session uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id into v_rid from bm_members m join bm_relationships r on r.id=m.relationship_id
  where m.user_id=auth.uid() and m.role='husband' and r.closed_at is null limit 1;
  if v_rid is null then raise exception 'Only the husband account can generate this code'; end if;
  select user_id into v_wife from bm_members where relationship_id=v_rid and role='wife' limit 1;
  if v_wife is null then raise exception 'Partner has not joined'; end if;
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_husband_opt
    from bm_couple_preferences where relationship_id=v_rid and user_id=auth.uid();
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_wife_opt
    from bm_couple_preferences where relationship_id=v_rid and user_id=v_wife;
  if not coalesce(v_husband_opt,false) or not coalesce(v_wife_opt,false) then
    raise exception 'Both partners must opt in before deadline lock can be used';
  end if;
  select id into v_session from bm_deadline_lock_sessions
    where relationship_id=v_rid and locked_user_id=v_wife and unlocked_at is null
    order by locked_at desc limit 1;
  if v_session is null then raise exception 'There is no active deadline lock'; end if;
  v_code := lpad((mod(get_byte(extensions.gen_random_bytes(4),0)::bigint*16777216 +
    get_byte(extensions.gen_random_bytes(4),1)::bigint*65536 +
    get_byte(extensions.gen_random_bytes(4),2)::bigint*256 +
    get_byte(extensions.gen_random_bytes(4),3)::bigint,1000000))::text,6,'0');
  update bm_deadline_lock_codes set used_at=coalesce(used_at,now())
    where relationship_id=v_rid and locked_user_id=v_wife and used_at is null;
  insert into bm_deadline_lock_codes(relationship_id,locked_user_id,lock_session_id,code_hash,expires_at)
  values(v_rid,v_wife,v_session,encode(extensions.digest(v_code,'sha256'),'hex'),now()+interval '5 minutes');
  return v_code;
end;
$$;

create or replace function public.bm_deadline_code_verify(p_code text)
returns boolean language plpgsql security definer set search_path = public, extensions
as $$
declare v_rid uuid; v_row bm_deadline_lock_codes;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id into v_rid from bm_members m join bm_relationships r on r.id=m.relationship_id
  where m.user_id=auth.uid() and m.role='wife' and r.closed_at is null limit 1;
  if v_rid is null then return false; end if;
  select * into v_row from bm_deadline_lock_codes
  where relationship_id=v_rid and locked_user_id=auth.uid() and used_at is null and expires_at>now()
  order by created_at desc limit 1 for update;
  if not found or v_row.attempts >= 5 then return false; end if;
  if v_row.code_hash=encode(extensions.digest(coalesce(p_code,''),'sha256'),'hex') then
    update bm_deadline_lock_codes set used_at=now() where id=v_row.id;
    update bm_deadline_lock_sessions set unlocked_at=now(),unlock_reason='code' where id=v_row.lock_session_id and unlocked_at is null;
    return true;
  end if;
  update bm_deadline_lock_codes set attempts=attempts+1 where id=v_row.id;
  return false;
end;
$$;

create or replace function public.bm_deadline_lock_emergency_exit()
returns boolean language plpgsql security definer set search_path = public
as $$
declare v_rid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id into v_rid from bm_members m join bm_relationships r on r.id=m.relationship_id
  where m.user_id=auth.uid() and r.closed_at is null limit 1;
  if v_rid is null then return false; end if;
  update bm_deadline_lock_sessions set unlocked_at=now(),unlock_reason='emergency'
  where relationship_id=v_rid and locked_user_id=auth.uid() and unlocked_at is null;
  return true;
end;
$$;

revoke all on function public.bm_deadline_lock_sync() from public, anon;
revoke all on function public.bm_deadline_lock_emergency_exit() from public, anon;
grant execute on function public.bm_deadline_lock_sync() to authenticated;
grant execute on function public.bm_deadline_lock_emergency_exit() to authenticated;


-- Avoid relocking the same deadline after a valid unlock or emergency safety exit.
create or replace function public.bm_deadline_lock_sync()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_rid uuid; v_role text; v_partner uuid; v_own_opt boolean; v_partner_opt boolean;
        v_session bm_deadline_lock_sessions; v_task record;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select m.relationship_id,m.role into v_rid,v_role
  from bm_members m join bm_relationships r on r.id=m.relationship_id
  where m.user_id=auth.uid() and r.closed_at is null limit 1;
  if v_rid is null or v_role <> 'wife' then return null; end if;
  select user_id into v_partner from bm_members where relationship_id=v_rid and role='husband' limit 1;
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_own_opt
    from bm_couple_preferences where relationship_id=v_rid and user_id=auth.uid();
  select coalesce((settings->>'deadlineLockEnabled')::boolean,false) into v_partner_opt
    from bm_couple_preferences where relationship_id=v_rid and user_id=v_partner;
  if not coalesce(v_own_opt,false) or not coalesce(v_partner_opt,false) then return null; end if;
  select * into v_session from bm_deadline_lock_sessions
  where relationship_id=v_rid and locked_user_id=auth.uid() and unlocked_at is null
  order by locked_at desc limit 1;
  if found then
    return jsonb_build_object('id',v_session.id,'task_title',v_session.task_title,'deadline_at',v_session.deadline_at,'locked_at',v_session.locked_at);
  end if;
  select o.id as occurrence_id,h.title,o.due_at
    into v_task
  from bm_habit_occurrences o
  join bm_habits h on h.id=o.habit_id and h.relationship_id=o.relationship_id
  where o.relationship_id=v_rid
    and coalesce(o.assigned_to,h.assigned_to)=auth.uid()
    and h.active=true
    and h.deadline_enabled=true
    and o.completed_at is null
    and o.due_at <= now()
    and not exists (
      select 1 from bm_deadline_lock_sessions prior
      where prior.occurrence_id=o.id and prior.unlocked_at is not null
    )
  order by o.due_at asc limit 1;
  if not found then return null; end if;
  insert into bm_deadline_lock_sessions(relationship_id,locked_user_id,occurrence_id,task_title,deadline_at)
  values(v_rid,auth.uid(),v_task.occurrence_id,v_task.title,v_task.due_at)
  returning * into v_session;
  return jsonb_build_object('id',v_session.id,'task_title',v_session.task_title,'deadline_at',v_session.deadline_at,'locked_at',v_session.locked_at);
end;
$$;


-- Partner responses are never directly queryable. The SECURITY DEFINER RPC exposes only
-- the caller's own response and a neutral proposal status.
revoke select on public.bm_position_proposals from authenticated, anon;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('bm-voice-greetings','bm-voice-greetings',false,5242880,array['audio/mpeg'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
-- No authenticated storage policies are granted for this bucket. Only the Edge Function service role writes/reads it.
