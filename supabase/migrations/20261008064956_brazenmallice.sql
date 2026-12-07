-- BrazenMallice: private two-member relationships. No client writes to accounting or history.
create schema if not exists bm_private;
revoke all on schema bm_private from public, anon, authenticated;
grant usage on schema bm_private to authenticated;

create table public.bm_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (length(display_name) <= 80),
  timezone text not null default 'UTC',
  in_app_notifications boolean not null default true,
  reminder_notifications boolean not null default true,
  push_notifications boolean not null default false,
  updated_at timestamptz not null default now()
);
create table public.bm_relationships (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create table public.bm_members (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  role text not null check (role in ('husband','wife')),
  joined_at timestamptz not null default now(),
  unique (relationship_id,role), unique (relationship_id,user_id)
);
create table public.bm_partner_codes (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null unique references public.bm_relationships(id),
  code_hash text not null unique,
  expires_at timestamptz not null default (now()+interval '7 days'),
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.bm_habits (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  title text not null check (length(trim(title)) between 1 and 160),
  description text not null default '' check (length(description)<=10000),
  assigned_to uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  active boolean not null default true,
  due_at timestamptz not null,
  timezone text not null default 'UTC',
  frequency text not null default 'once' check (frequency in ('once','daily','weekly','custom')),
  interval_days integer check (interval_days between 1 and 365),
  points integer not null default 0 check (points between 0 and 1000000),
  reminder_minutes integer check (reminder_minutes between 0 and 10080),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check ((frequency='custom' and interval_days is not null) or (frequency<>'custom' and interval_days is null))
);
create table public.bm_habit_occurrences (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  habit_id uuid not null references public.bm_habits(id),
  assigned_to uuid references auth.users(id) on delete set null,
  due_at timestamptz not null,
  points integer not null check (points between 0 and 1000000),
  completed_at timestamptz,
  completed_by uuid references auth.users(id) on delete set null,
  unique(habit_id,due_at)
);
create table public.bm_rewards (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  title text not null check (length(trim(title)) between 1 and 160),
  description text not null default '' check (length(description)<=10000),
  assigned_to uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  active boolean not null default true,
  cost integer not null check (cost between 1 and 1000000),
  availability_limit integer check (availability_limit between 1 and 1000000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.bm_reward_claims (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  reward_id uuid not null references public.bm_rewards(id),
  claimed_by uuid references auth.users(id) on delete set null,
  request_id uuid not null,
  cost integer not null check(cost>0),
  status text not null default 'claimed' check (status in ('claimed','fulfilled')),
  claimed_at timestamptz not null default now(), fulfilled_at timestamptz,
  unique (relationship_id,request_id)
);
create table public.bm_punishments (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  title text not null check (length(trim(title)) between 1 and 160),
  description text not null default '' check (length(description)<=10000),
  assigned_to uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  active boolean not null default true,
  due_at timestamptz not null,
  reminder_minutes integer check (reminder_minutes between 0 and 10080),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.bm_notes (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 160),
  body text not null default '' check (length(body)<=20000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.bm_activity (
  id bigint generated always as identity primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null, item_type text not null, item_id uuid,
  payload jsonb not null default '{}', created_at timestamptz not null default now()
);
create table public.bm_points_ledger (
  id bigint generated always as identity primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  user_id uuid references auth.users(id) on delete set null,
  amount integer not null,
  reason text not null check (reason in ('habit_completed','reward_claimed')),
  occurrence_id uuid unique references public.bm_habit_occurrences(id),
  claim_id uuid unique references public.bm_reward_claims(id),
  created_at timestamptz not null default now(),
  check ((reason='habit_completed' and amount>=0 and occurrence_id is not null and claim_id is null)
    or (reason='reward_claimed' and amount<0 and claim_id is not null and occurrence_id is null))
);
create table public.bm_notifications (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null, item_type text not null, item_id uuid not null,
  title text not null, body text not null default '',
  created_at timestamptz not null default now(), read_at timestamptz,
  unique (user_id,kind,item_type,item_id)
);
create index on public.bm_activity(relationship_id,created_at desc);
create index on public.bm_points_ledger(relationship_id,user_id);
create index on public.bm_habit_occurrences(relationship_id,assigned_to,due_at);
create index on public.bm_habit_occurrences(habit_id);
create index on public.bm_reward_claims(reward_id);
create index on public.bm_notifications(user_id,created_at desc);
create index on public.bm_habits(relationship_id);
create index on public.bm_rewards(relationship_id);
create index on public.bm_punishments(relationship_id);
create index on public.bm_notes(relationship_id);

create function bm_private.role_in(rid uuid) returns text language sql stable security definer set search_path='' as $$
  select m.role from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id
  where m.relationship_id=rid and m.user_id=auth.uid() and r.closed_at is null
$$;
create function bm_private.require_role(rid uuid, expected text) returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or bm_private.role_in(rid) is distinct from expected then
    raise exception 'Not authorized for this relationship action' using errcode='42501';
  end if;
end $$;
create function bm_private.lock_relationship(rid uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.bm_relationships where id=rid and closed_at is null for update;
  if not found then raise exception 'Relationship is unavailable' using errcode='42501'; end if;
end $$;
create function bm_private.emit(rid uuid, event text, kind text, item uuid, data jsonb default '{}') returns void
language sql security definer set search_path='' as $$
  insert into public.bm_activity(relationship_id,actor_id,event_type,item_type,item_id,payload)
  values(rid,auth.uid(),event,kind,item,data)
$$;
create function bm_private.notify(rid uuid, recipient uuid, event text, kind text, item uuid, heading text) returns void
language sql security definer set search_path='' as $$
  insert into public.bm_notifications(relationship_id,user_id,kind,item_type,item_id,title)
  select rid,recipient,event,kind,item,heading where recipient is not null and
    coalesce((select in_app_notifications from public.bm_profiles where user_id=recipient),true)
  on conflict(user_id,kind,item_type,item_id) do nothing
$$;

-- Fixed calendar-day recurrence in an IANA timezone; 90-day rolling horizon, immutable completions.
create function bm_private.materialize(hid uuid) returns void language plpgsql security definer set search_path='' as $$
declare h public.bm_habits; step_days integer; first_n integer; last_n integer;
begin
  select * into h from public.bm_habits where id=hid;
  if not found or not h.active or h.assigned_to is null then return; end if;
  if h.frequency='once' then
    insert into public.bm_habit_occurrences(relationship_id,habit_id,assigned_to,due_at,points)
    values(h.relationship_id,h.id,h.assigned_to,h.due_at,h.points) on conflict(habit_id,due_at) do nothing;
  else
    step_days:=case h.frequency when 'daily' then 1 when 'weekly' then 7 else h.interval_days end;
    first_n:=greatest(0,floor(((now() at time zone h.timezone)::date-(h.due_at at time zone h.timezone)::date)::numeric/step_days)::integer-1);
    last_n:=greatest(-1,floor((((now() at time zone h.timezone)::date+90)-(h.due_at at time zone h.timezone)::date)::numeric/step_days)::integer);
    insert into public.bm_habit_occurrences(relationship_id,habit_id,assigned_to,due_at,points)
    select h.relationship_id,h.id,h.assigned_to,((h.due_at at time zone h.timezone)+n*step_days*interval '1 day') at time zone h.timezone,h.points
    from generate_series(first_n,last_n) n on conflict(habit_id,due_at) do nothing;
  end if;
end $$;

create function bm_private.assignment_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare wife uuid;
begin
  perform bm_private.lock_relationship(new.relationship_id);
  if not (tg_op='UPDATE' and bm_private.role_in(new.relationship_id)='wife'
    and old.assigned_to is null and new.assigned_to=auth.uid()
    and (to_jsonb(new)-'assigned_to')=(to_jsonb(old)-'assigned_to')) then
    perform bm_private.require_role(new.relationship_id,'husband');
  end if;
  if tg_op='UPDATE' then
    if (new.id,new.relationship_id,new.created_by,new.created_at) is distinct from (old.id,old.relationship_id,old.created_by,old.created_at) then
      raise exception 'Assignment identity is immutable' using errcode='42501';
    end if;
  else
    new.created_by:=auth.uid(); new.created_at:=now();
  end if;
  select user_id into wife from public.bm_members where relationship_id=new.relationship_id and role='wife';
  if new.assigned_to is null then new.assigned_to:=wife; end if;
  if new.assigned_to is not null and new.assigned_to is distinct from wife then
    raise exception 'Assignments must belong to the Wife' using errcode='42501';
  end if;
  if tg_table_name='bm_habits' and not exists(select 1 from pg_timezone_names where name=to_jsonb(new)->>'timezone') then
    raise exception 'Invalid IANA timezone' using errcode='22023';
  end if;
  new.updated_at:=now(); return new;
end $$;
create function bm_private.assignment_events() returns trigger language plpgsql security definer set search_path='' as $$
declare kind text:=substr(tg_table_name,4,length(tg_table_name)-4);
begin
  if tg_op='INSERT' then
    perform bm_private.emit(new.relationship_id,kind||'_created',kind,new.id,jsonb_build_object('title',new.title));
  else
    perform bm_private.emit(new.relationship_id,kind||'_updated',kind,new.id,jsonb_build_object('title',new.title,'active',new.active));
  end if;
  if new.assigned_to is not null and (tg_op='INSERT' or old.assigned_to is distinct from new.assigned_to) then
    perform bm_private.emit(new.relationship_id,kind||'_assigned',kind,new.id,jsonb_build_object('title',new.title,'assigned_to',new.assigned_to));
    perform bm_private.notify(new.relationship_id,new.assigned_to,'assigned',kind,new.id,new.title);
  end if;
  if tg_table_name='bm_habits' then
    if tg_op='UPDATE' and (to_jsonb(new)->'due_at',to_jsonb(new)->'points',to_jsonb(new)->'frequency',to_jsonb(new)->'interval_days',to_jsonb(new)->'timezone',new.assigned_to) is distinct from
      (to_jsonb(old)->'due_at',to_jsonb(old)->'points',to_jsonb(old)->'frequency',to_jsonb(old)->'interval_days',to_jsonb(old)->'timezone',old.assigned_to) then
      delete from public.bm_habit_occurrences where habit_id=new.id and completed_at is null;
    end if;
    perform bm_private.materialize(new.id);
  end if;
  return new;
end $$;
create trigger bm_habit_guard before insert or update on public.bm_habits for each row execute function bm_private.assignment_guard();
create trigger bm_reward_guard before insert or update on public.bm_rewards for each row execute function bm_private.assignment_guard();
create trigger bm_punishment_guard before insert or update on public.bm_punishments for each row execute function bm_private.assignment_guard();
create trigger bm_habit_events after insert or update on public.bm_habits for each row execute function bm_private.assignment_events();
create trigger bm_reward_events after insert or update on public.bm_rewards for each row execute function bm_private.assignment_events();
create trigger bm_punishment_events after insert or update on public.bm_punishments for each row execute function bm_private.assignment_events();

create function bm_private.note_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform bm_private.lock_relationship(new.relationship_id);
  if bm_private.role_in(new.relationship_id) is null then raise exception 'Not authorized' using errcode='42501'; end if;
  if tg_op='INSERT' then new.author_id:=auth.uid(); new.created_at:=now();
  elsif old.author_id is distinct from auth.uid() or (new.id,new.relationship_id,new.author_id,new.created_at) is distinct from
    (old.id,old.relationship_id,old.author_id,old.created_at) then raise exception 'Only the author can edit this note' using errcode='42501';
  end if;
  new.updated_at:=now(); return new;
end $$;
create function bm_private.note_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform bm_private.emit(new.relationship_id,case tg_op when 'INSERT' then 'note_created' else 'note_updated' end,'note',new.id,jsonb_build_object('title',new.title));
  return new;
end $$;
create trigger bm_note_guard before insert or update on public.bm_notes for each row execute function bm_private.note_guard();
create trigger bm_note_event after insert or update on public.bm_notes for each row execute function bm_private.note_event();
create function bm_private.profile_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if not exists(select 1 from pg_timezone_names where name=new.timezone) then raise exception 'Invalid IANA timezone' using errcode='22023'; end if;
  new.updated_at:=now(); return new;
end $$;
create trigger bm_profile_guard before insert or update on public.bm_profiles for each row execute function bm_private.profile_guard();

create function public.bm_create_relationship() returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; code text;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if exists(select 1 from public.bm_members where user_id=auth.uid()) then raise exception 'You already belong to a relationship' using errcode='22023'; end if;
  insert into public.bm_relationships(created_by) values(auth.uid()) returning id into rid;
  insert into public.bm_members(relationship_id,user_id,role) values(rid,auth.uid(),'husband');
  insert into public.bm_profiles(user_id) values(auth.uid()) on conflict do nothing;
  code:=upper(encode(extensions.gen_random_bytes(16),'hex'));
  insert into public.bm_partner_codes(relationship_id,code_hash) values(rid,encode(extensions.digest(code,'sha256'),'hex'));
  perform bm_private.emit(rid,'relationship_created','relationship',rid);
  return jsonb_build_object('relationship_id',rid,'role','husband','partner_code',code,'expires_at',now()+interval '7 days');
end $$;
create function public.bm_regenerate_partner_code() returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; code text;
begin
  select relationship_id into rid from public.bm_members where user_id=auth.uid();
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid,'husband');
  if exists(select 1 from public.bm_members where relationship_id=rid and role='wife') then raise exception 'Your partner has already joined' using errcode='22023'; end if;
  code:=upper(encode(extensions.gen_random_bytes(16),'hex'));
  update public.bm_partner_codes set code_hash=encode(extensions.digest(code,'sha256'),'hex'),used_at=null,expires_at=now()+interval '7 days' where relationship_id=rid;
  return jsonb_build_object('partner_code',code,'expires_at',now()+interval '7 days');
end $$;
create function public.bm_join_relationship(join_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; normalized text:=upper(trim(join_code));
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if exists(select 1 from public.bm_members where user_id=auth.uid()) then raise exception 'You already belong to a relationship' using errcode='22023'; end if;
  if normalized is null or normalized !~ '^[0-9A-F]{32}$' then raise exception 'Invalid, expired, or used partner code' using errcode='22023'; end if;
  select relationship_id into rid from public.bm_partner_codes where code_hash=encode(extensions.digest(normalized,'sha256'),'hex');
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

create function public.bm_complete_habit(occurrence_id uuid) returns public.bm_habit_occurrences language plpgsql security definer set search_path='' as $$
declare o public.bm_habit_occurrences; rid uuid; h public.bm_habits;
begin
  select relationship_id into rid from public.bm_habit_occurrences where id=occurrence_id;
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid,'wife');
  select * into o from public.bm_habit_occurrences where id=occurrence_id for update;
  if o.assigned_to is distinct from auth.uid() then raise exception 'Not your assignment' using errcode='42501'; end if;
  if o.completed_at is not null then return o; end if;
  select * into h from public.bm_habits where id=o.habit_id;
  if not h.active then raise exception 'Habit is inactive' using errcode='22023'; end if;
  if (o.due_at at time zone h.timezone)::date>(now() at time zone h.timezone)::date then raise exception 'This occurrence is scheduled for a future day' using errcode='22023'; end if;
  update public.bm_habit_occurrences set completed_at=now(),completed_by=auth.uid() where id=o.id returning * into o;
  insert into public.bm_points_ledger(relationship_id,user_id,amount,reason,occurrence_id) values(rid,auth.uid(),o.points,'habit_completed',o.id);
  perform bm_private.emit(rid,'habit_completed','habit',o.habit_id,jsonb_build_object('title',h.title,'occurrence_id',o.id,'points',o.points));
  perform bm_private.emit(rid,'points_earned','points',o.id,jsonb_build_object('amount',o.points,'habit_id',o.habit_id));
  return o;
end $$;
create function public.bm_claim_reward(reward_id uuid, request_id uuid) returns public.bm_reward_claims language plpgsql security definer set search_path='' as $$
declare r public.bm_rewards; c public.bm_reward_claims; rid uuid; balance bigint;
begin
  if request_id is null then raise exception 'A stable request_id is required' using errcode='22023'; end if;
  select relationship_id into rid from public.bm_rewards where id=reward_id;
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid,'wife');
  select * into c from public.bm_reward_claims where relationship_id=rid and bm_reward_claims.request_id=bm_claim_reward.request_id;
  if found then
    if c.reward_id<>reward_id or c.claimed_by is distinct from auth.uid() then raise exception 'Request ID already used' using errcode='22023'; end if;
    return c;
  end if;
  select * into r from public.bm_rewards where id=reward_id for update;
  if not r.active or r.assigned_to is distinct from auth.uid() then raise exception 'Reward is unavailable' using errcode='42501'; end if;
  if r.availability_limit is not null and (select count(*) from public.bm_reward_claims where bm_reward_claims.reward_id=r.id)>=r.availability_limit then raise exception 'Reward availability limit reached' using errcode='22023'; end if;
  select coalesce(sum(amount),0) into balance from public.bm_points_ledger where relationship_id=rid and user_id=auth.uid();
  if balance<r.cost then raise exception 'Not enough points' using errcode='22023'; end if;
  insert into public.bm_reward_claims(relationship_id,reward_id,claimed_by,request_id,cost) values(rid,r.id,auth.uid(),request_id,r.cost) returning * into c;
  insert into public.bm_points_ledger(relationship_id,user_id,amount,reason,claim_id) values(rid,auth.uid(),-r.cost,'reward_claimed',c.id);
  perform bm_private.emit(rid,'reward_claimed','reward',r.id,jsonb_build_object('title',r.title,'claim_id',c.id,'cost',r.cost));
  perform bm_private.emit(rid,'points_spent','points',c.id,jsonb_build_object('amount',-r.cost,'reward_id',r.id));
  return c;
end $$;
create function public.bm_fulfill_reward(claim_id uuid) returns public.bm_reward_claims language plpgsql security definer set search_path='' as $$
declare c public.bm_reward_claims; rid uuid;
begin
  select relationship_id into rid from public.bm_reward_claims where id=claim_id;
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid,'husband');
  update public.bm_reward_claims set status='fulfilled',fulfilled_at=coalesce(fulfilled_at,now()) where id=claim_id returning * into c;
  return c;
end $$;
-- Completion lives in a separate record so the Wife never receives assignment UPDATE privileges.
create table public.bm_punishment_completions (
  punishment_id uuid primary key references public.bm_punishments(id),
  relationship_id uuid not null references public.bm_relationships(id),
  completed_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz not null default now()
);
create index on public.bm_punishment_completions(relationship_id);
create function public.bm_complete_punishment(punishment_id uuid) returns public.bm_punishment_completions language plpgsql security definer set search_path='' as $$
declare p public.bm_punishments; c public.bm_punishment_completions; rid uuid;
begin
  select relationship_id into rid from public.bm_punishments where id=punishment_id;
  perform bm_private.lock_relationship(rid); perform bm_private.require_role(rid,'wife');
  select * into p from public.bm_punishments where id=punishment_id;
  if p.assigned_to is distinct from auth.uid() then raise exception 'Not your assignment' using errcode='42501'; end if;
  select * into c from public.bm_punishment_completions where bm_punishment_completions.punishment_id=bm_complete_punishment.punishment_id;
  if found then return c; end if;
  if not p.active then raise exception 'Punishment is inactive' using errcode='22023'; end if;
  insert into public.bm_punishment_completions(punishment_id,relationship_id,completed_by) values(p.id,rid,auth.uid()) returning * into c;
  perform bm_private.emit(rid,'punishment_completed','punishment',p.id,jsonb_build_object('title',p.title));
  return c;
end $$;

create function public.bm_leave_relationship() returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  select relationship_id into rid from public.bm_members where user_id=auth.uid();
  if rid is null then return jsonb_build_object('left',true); end if;
  perform bm_private.lock_relationship(rid);
  perform bm_private.emit(rid,'relationship_closed','relationship',rid);
  update public.bm_relationships set closed_at=now() where id=rid;
  update public.bm_partner_codes set used_at=coalesce(used_at,now()) where relationship_id=rid;
  delete from public.bm_members where relationship_id=rid;
  return jsonb_build_object('left',true,'shared_data_access','revoked_for_both','points','retained_in_closed_relationship');
end $$;
create function public.bm_points_balance() returns bigint language sql stable security definer set search_path='' as $$
  select coalesce(sum(l.amount),0) from public.bm_points_ledger l join public.bm_members m
    on m.relationship_id=l.relationship_id and m.role='wife' and m.user_id=l.user_id
  where bm_private.role_in(l.relationship_id) is not null
$$;
create function public.bm_mark_notification_read(notification_id uuid) returns void language sql security definer set search_path='' as $$
  update public.bm_notifications set read_at=coalesce(read_at,now()) where id=notification_id and user_id=auth.uid() and bm_private.role_in(relationship_id) is not null
$$;
create function bm_private.tick() returns void language plpgsql security definer set search_path='' as $$
declare h record;
begin
  for h in select r.id from public.bm_relationships r where r.closed_at is null loop
    perform bm_private.lock_relationship(h.id);
    perform bm_private.materialize(b.id) from public.bm_habits b where b.relationship_id=h.id and b.active;
  end loop;
  insert into public.bm_notifications(relationship_id,user_id,kind,item_type,item_id,title)
  select o.relationship_id,o.assigned_to,'reminder','habit',o.id,h.title
  from public.bm_habit_occurrences o join public.bm_habits h on h.id=o.habit_id
  join public.bm_relationships r on r.id=o.relationship_id and r.closed_at is null
  left join public.bm_profiles p on p.user_id=o.assigned_to
  where h.active and h.reminder_minutes is not null and o.completed_at is null and o.assigned_to is not null
    and o.due_at-h.reminder_minutes*interval '1 minute'<=now() and o.due_at>now()-interval '1 day'
    and coalesce(p.in_app_notifications,true) and coalesce(p.reminder_notifications,true)
  on conflict(user_id,kind,item_type,item_id) do nothing;
  insert into public.bm_notifications(relationship_id,user_id,kind,item_type,item_id,title)
  select a.relationship_id,a.assigned_to,'reminder','punishment',a.id,a.title
  from public.bm_punishments a join public.bm_relationships r on r.id=a.relationship_id and r.closed_at is null
  left join public.bm_profiles p on p.user_id=a.assigned_to
  where a.active and a.reminder_minutes is not null and a.assigned_to is not null
    and not exists(select 1 from public.bm_punishment_completions c where c.punishment_id=a.id)
    and a.due_at-a.reminder_minutes*interval '1 minute'<=now() and a.due_at>now()-interval '1 day'
    and coalesce(p.in_app_notifications,true) and coalesce(p.reminder_notifications,true)
  on conflict(user_id,kind,item_type,item_id) do nothing;
end $$;
create function public.bm_refresh_habits() returns void language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
  select relationship_id into rid from public.bm_members where user_id=auth.uid();
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode='42501'; end if;
  perform bm_private.materialize(h.id) from public.bm_habits h where h.relationship_id=rid and h.active;
end $$;

-- Every public table is protected; core writes go through narrow RPCs.
do $$ declare t text; begin
  foreach t in array array['bm_relationships','bm_members','bm_partner_codes','bm_habits','bm_habit_occurrences','bm_rewards','bm_reward_claims','bm_punishments','bm_punishment_completions','bm_notes','bm_activity','bm_points_ledger','bm_notifications','bm_profiles'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon, authenticated',t);
  end loop;
  foreach t in array array['bm_members','bm_habits','bm_habit_occurrences','bm_rewards','bm_reward_claims','bm_punishments','bm_punishment_completions','bm_notes','bm_activity','bm_points_ledger'] loop
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy members_read on public.%I for select to authenticated using (bm_private.role_in(relationship_id) is not null)',t);
  end loop;
  foreach t in array array['bm_habits','bm_rewards','bm_punishments'] loop
    execute format('grant insert,update on public.%I to authenticated',t);
    execute format('create policy husband_insert on public.%I for insert to authenticated with check (bm_private.role_in(relationship_id)=''husband'' and created_by=auth.uid())',t);
    execute format('create policy husband_update on public.%I for update to authenticated using (bm_private.role_in(relationship_id)=''husband'') with check (bm_private.role_in(relationship_id)=''husband'')',t);
  end loop;
end $$;
grant select on public.bm_relationships,public.bm_notifications,public.bm_profiles to authenticated;
create policy members_read on public.bm_relationships for select to authenticated using (bm_private.role_in(id) is not null);
create policy own_notifications on public.bm_notifications for select to authenticated using (user_id=auth.uid() and bm_private.role_in(relationship_id) is not null);
create policy own_profile on public.bm_profiles for select to authenticated using (user_id=auth.uid());
grant insert(user_id,display_name,timezone,in_app_notifications,reminder_notifications,push_notifications),update(display_name,timezone,in_app_notifications,reminder_notifications,push_notifications) on public.bm_profiles to authenticated;
create policy own_profile_insert on public.bm_profiles for insert to authenticated with check (user_id=auth.uid());
create policy own_profile_update on public.bm_profiles for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
grant insert,update on public.bm_notes to authenticated;
create policy members_insert on public.bm_notes for insert to authenticated with check (author_id=auth.uid() and bm_private.role_in(relationship_id) is not null);
create policy author_update on public.bm_notes for update to authenticated using (author_id=auth.uid() and bm_private.role_in(relationship_id) is not null) with check (author_id=auth.uid() and bm_private.role_in(relationship_id) is not null);

-- Do not expose email addresses or the partner's personal notification preferences.
create function public.bm_relationship_context() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('relationship_id',m.relationship_id,'role',m.role,'partner_joined',
    exists(select 1 from public.bm_members p where p.relationship_id=m.relationship_id and p.user_id<>auth.uid()),
    'members',(select jsonb_agg(jsonb_build_object('user_id',p.user_id,'role',p.role,'display_name',coalesce(pr.display_name,'')))
    from public.bm_members p left join public.bm_profiles pr on pr.user_id=p.user_id where p.relationship_id=m.relationship_id))
  from public.bm_members m where m.user_id=auth.uid() and bm_private.role_in(m.relationship_id) is not null
$$;

-- No attachments are required in V1. Optional avatars remain private to their owner.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('bm-avatars','bm-avatars',false,2097152,array['image/jpeg','image/png','image/webp']);
create policy bm_avatar_read on storage.objects for select to authenticated using (bucket_id='bm-avatars' and (storage.foldername(name))[1]=auth.uid()::text);
create policy bm_avatar_insert on storage.objects for insert to authenticated with check (bucket_id='bm-avatars' and (storage.foldername(name))[1]=auth.uid()::text);
create policy bm_avatar_update on storage.objects for update to authenticated using (bucket_id='bm-avatars' and (storage.foldername(name))[1]=auth.uid()::text) with check (bucket_id='bm-avatars' and (storage.foldername(name))[1]=auth.uid()::text);
create policy bm_avatar_delete on storage.objects for delete to authenticated using (bucket_id='bm-avatars' and (storage.foldername(name))[1]=auth.uid()::text);

revoke all on all functions in schema bm_private from public,anon,authenticated;
grant execute on function bm_private.role_in(uuid) to authenticated;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'bm\_%' escape '\' loop
    execute format('revoke all on function %s from public,anon,authenticated',f.signature);
    execute format('grant execute on function %s to authenticated',f.signature);
  end loop;
end $$;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('bm-reminders','*/5 * * * *','select bm_private.tick()');
alter publication supabase_realtime add table public.bm_activity,public.bm_notifications,public.bm_habit_occurrences,public.bm_reward_claims,public.bm_punishment_completions;
