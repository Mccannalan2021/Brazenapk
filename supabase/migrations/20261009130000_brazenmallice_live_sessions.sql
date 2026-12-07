-- Live sessions: a realtime page where one partner is in control and sends commands, prompts and
-- finish decisions while the other reports status and arousal level. Either partner can send photos
-- and can stop everything with the safeword at any time. Every event is kept and an archive summary
-- is assembled when the session ends.
-- Additive only. Rollback: export bm_live_* rows, then drop the bm_live_* RPCs, the cron job
-- 'bm-live-expire', the realtime.messages and storage policies, the bm-live-photos bucket and the
-- bm_live_* tables in a later migration; bm_owned_storage_objects keeps its signature.

-- ---------------------------------------------------------------------------------------------
-- Built-in buttons. Labels and emoji are copied onto each event so the archive stays readable.
-- ---------------------------------------------------------------------------------------------
create function bm_private.live_catalog() returns jsonb language sql immutable set search_path='' as $$
  select $json${
    "safeword": {"code": "stop", "label": "STOP", "emoji": "🛑"},
    "groups": {
      "pace":    {"title": "Pace",       "color": "#7C5CFF"},
      "play":    {"title": "Play",       "color": "#FF5C8A"},
      "climax":  {"title": "Climax",     "color": "#FF8A3D"},
      "feel":    {"title": "How I feel", "color": "#2EC4B6"}
    },
    "buttons": [
      {"code": "faster",     "label": "Faster",            "emoji": "⏩", "kind": "command", "side": "controller", "group": "pace"},
      {"code": "slower",     "label": "Slower",            "emoji": "🐢", "kind": "command", "side": "controller", "group": "pace"},
      {"code": "harder",     "label": "Harder",            "emoji": "💥", "kind": "command", "side": "controller", "group": "pace"},
      {"code": "softer",     "label": "Softer",            "emoji": "🪶", "kind": "command", "side": "controller", "group": "pace"},
      {"code": "pause",      "label": "Pause",             "emoji": "⏸️", "kind": "command", "side": "controller", "group": "pace"},
      {"code": "keep_going", "label": "Keep going",        "emoji": "▶️", "kind": "command", "side": "controller", "group": "pace"},
      {"code": "tease",      "label": "Tease",             "emoji": "😈", "kind": "command", "side": "controller", "group": "play"},
      {"code": "eyes_on_me", "label": "Eyes on me",        "emoji": "👀", "kind": "command", "side": "controller", "group": "play"},
      {"code": "dont_move",  "label": "Don't move",        "emoji": "🧊", "kind": "command", "side": "controller", "group": "play"},
      {"code": "louder",     "label": "Let me hear you",   "emoji": "📣", "kind": "command", "side": "controller", "group": "play"},
      {"code": "beg",        "label": "Beg for it",        "emoji": "🙏", "kind": "command", "side": "controller", "group": "play"},
      {"code": "praise",     "label": "That's it",         "emoji": "🌟", "kind": "command", "side": "controller", "group": "play"},
      {"code": "edge",       "label": "Edge for me",       "emoji": "🔥", "kind": "command", "side": "controller", "group": "climax"},
      {"code": "hold_it",    "label": "Hold it in",        "emoji": "🤐", "kind": "command", "side": "controller", "group": "climax"},
      {"code": "not_yet",    "label": "Not yet",           "emoji": "🚫", "kind": "command", "side": "controller", "group": "climax"},
      {"code": "countdown",  "label": "Countdown from 10", "emoji": "⏳", "kind": "command", "side": "controller", "group": "climax"},
      {"code": "allowed",    "label": "You may finish",    "emoji": "🎉", "kind": "command", "side": "controller", "group": "climax"},
      {"code": "good",       "label": "Feels good",        "emoji": "😊", "kind": "status",  "side": "follower",   "group": "feel"},
      {"code": "more",       "label": "More please",       "emoji": "🔥", "kind": "status",  "side": "follower",   "group": "feel"},
      {"code": "too_much",   "label": "Too much",          "emoji": "😵", "kind": "status",  "side": "follower",   "group": "feel"},
      {"code": "need_break", "label": "Need a break",      "emoji": "🫠", "kind": "status",  "side": "follower",   "group": "feel"},
      {"code": "ready",      "label": "Ready",             "emoji": "✅", "kind": "status",  "side": "follower",   "group": "feel"},
      {"code": "close",      "label": "Getting close",     "emoji": "🌋", "kind": "status",  "side": "follower",   "group": "climax"},
      {"code": "on_edge",    "label": "On the edge",       "emoji": "😫", "kind": "status",  "side": "follower",   "group": "climax"},
      {"code": "please",     "label": "Please let me",     "emoji": "🥺", "kind": "status",  "side": "follower",   "group": "climax"},
      {"code": "holding",    "label": "Holding it",        "emoji": "🤐", "kind": "status",  "side": "follower",   "group": "climax"},
      {"code": "orgasm",     "label": "I came",            "emoji": "💥", "kind": "status",  "side": "follower",   "group": "climax"}
    ],
    "finish": {"code": "finish", "label": "Finish", "emoji": "💦",
      "suggested_locations": ["Inside", "Mouth", "Chest", "Stomach", "Back", "Face", "Hands", "Your choice"]},
    "levels": [
      {"level": 0,  "label": "Not warmed up",   "emoji": "❄️"},
      {"level": 1,  "label": "Relaxed",         "emoji": "😌"},
      {"level": 2,  "label": "Warming up",      "emoji": "🙂"},
      {"level": 3,  "label": "Into it",         "emoji": "😏"},
      {"level": 4,  "label": "Turned on",       "emoji": "😳"},
      {"level": 5,  "label": "Very turned on",  "emoji": "🥵"},
      {"level": 6,  "label": "Building",        "emoji": "🌶️"},
      {"level": 7,  "label": "Getting close",   "emoji": "🌋"},
      {"level": 8,  "label": "Very close",      "emoji": "🔥"},
      {"level": 9,  "label": "On the edge",     "emoji": "😫"},
      {"level": 10, "label": "Orgasm",          "emoji": "💥"}
    ]
  }$json$::jsonb
$$;
create function bm_private.live_preset(preset text) returns jsonb language sql immutable set search_path='' as $$
  select e from jsonb_array_elements(bm_private.live_catalog()->'buttons') e where e->>'code'=preset
$$;

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------
create table public.bm_live_sessions (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  title text not null default '' check (char_length(title)<=60),
  status text not null default 'waiting' check (status in ('waiting','active','ended')),
  started_by uuid references auth.users(id) on delete set null,
  controller_id uuid references auth.users(id) on delete set null,
  -- A control switch waits until the partner who did not ask accepts it.
  pending_controller_id uuid references auth.users(id) on delete set null,
  pending_requested_by uuid references auth.users(id) on delete set null,
  follower_level smallint check (follower_level between 0 and 10),
  started_at timestamptz not null default now(),
  joined_at timestamptz,
  last_activity_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references auth.users(id) on delete set null,
  end_reason text check (end_reason in ('finished','safeword','expired','closed')),
  summary jsonb,
  check ((status='ended')=(ended_at is not null))
);
create unique index bm_live_sessions_one_open on public.bm_live_sessions(relationship_id) where status<>'ended';
create index on public.bm_live_sessions(relationship_id,started_at desc);
create index on public.bm_live_sessions(started_by);
create index on public.bm_live_sessions(controller_id);
create index on public.bm_live_sessions(pending_controller_id) where pending_controller_id is not null;
create index on public.bm_live_sessions(pending_requested_by) where pending_requested_by is not null;
create index on public.bm_live_sessions(ended_by) where ended_by is not null;

-- Custom buttons for either side, shared by the couple.
create table public.bm_live_buttons (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  created_by uuid references auth.users(id) on delete set null,
  side text not null check (side in ('controller','follower')),
  label text not null check (char_length(label) between 1 and 40),
  emoji text not null default '' check (char_length(emoji)<=16),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index on public.bm_live_buttons(relationship_id,side,sort_order);
create index on public.bm_live_buttons(created_by);

create table public.bm_live_events (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.bm_live_sessions(id) on delete cascade,
  relationship_id uuid not null references public.bm_relationships(id),
  sender_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('command','finish','prompt','status','level','note','photo','system')),
  code text check (char_length(code)<=40),
  label text check (char_length(label)<=140),
  emoji text check (char_length(emoji)<=16),
  level smallint check (level between 0 and 10),
  photo_path text,
  button_id uuid references public.bm_live_buttons(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.bm_live_events(session_id,id);
create index on public.bm_live_events(relationship_id);
create index on public.bm_live_events(sender_id,created_at);
create index on public.bm_live_events(button_id) where button_id is not null;
create unique index bm_live_events_photo on public.bm_live_events(photo_path) where photo_path is not null;

-- Reads only; every write goes through the RPCs below.
do $$ declare t text; begin
  foreach t in array array['bm_live_sessions','bm_live_buttons','bm_live_events'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy members_read on public.%I for select to authenticated using (bm_private.role_in(relationship_id) is not null)',t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------
create function bm_private.live_partner(rid uuid, me uuid) returns uuid language sql stable security definer set search_path='' as $$
  select user_id from public.bm_members where relationship_id=rid and user_id is distinct from me limit 1
$$;
-- Locks a session the caller belongs to (any status).
create function bm_private.live_lock(sid uuid) returns public.bm_live_sessions language plpgsql security definer set search_path='' as $$
declare s public.bm_live_sessions;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  select * into s from public.bm_live_sessions where id=sid for update;
  if not found or bm_private.role_in(s.relationship_id) is null then
    raise exception 'Live session not found' using errcode='42501';
  end if;
  return s;
end $$;
create function bm_private.live_event(s public.bm_live_sessions, k text, c text, l text, e text default null,
  lvl smallint default null, photo text default null, button uuid default null)
returns public.bm_live_events language plpgsql security definer set search_path='' as $$
declare ev public.bm_live_events;
begin
  insert into public.bm_live_events(session_id,relationship_id,sender_id,kind,code,label,emoji,level,photo_path,button_id)
  values(s.id,s.relationship_id,auth.uid(),k,c,l,e,lvl,photo,button) returning * into ev;
  update public.bm_live_sessions set last_activity_at=now() where id=s.id;
  return ev;
end $$;

-- Ends a session, assembles the archive summary and alerts both partners. Notifications stay
-- generic because they can appear on lock screens.
create function bm_private.live_finish(sid uuid, reason text) returns void language plpgsql security definer set search_path='' as $$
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

-- ---------------------------------------------------------------------------------------------
-- Session lifecycle
-- ---------------------------------------------------------------------------------------------
create function public.bm_live_catalog() returns jsonb language sql stable security definer set search_path='' as $$
  select bm_private.live_catalog()||jsonb_build_object('custom_buttons',coalesce((
    select jsonb_agg(jsonb_build_object('id',b.id,'side',b.side,'label',b.label,'emoji',b.emoji,'sort_order',b.sort_order)
      order by b.side,b.sort_order,b.created_at)
    from public.bm_live_buttons b where bm_private.role_in(b.relationship_id) is not null),'[]'::jsonb))
$$;

-- controller: 'me' or 'partner'. The partner joins to accept and start.
create function public.bm_live_start(controller text, title text default '') returns public.bm_live_sessions
language plpgsql security definer set search_path='' as $$
declare rid uuid; partner uuid; s public.bm_live_sessions;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  select relationship_id into rid from public.bm_members where user_id=auth.uid();
  if rid is null or bm_private.role_in(rid) is null then raise exception 'Connect with your partner first' using errcode='42501'; end if;
  perform bm_private.lock_relationship(rid);
  partner:=bm_private.live_partner(rid,auth.uid());
  if partner is null then raise exception 'Your partner needs to join before starting a live session' using errcode='22023'; end if;
  if bm_live_start.controller is null or bm_live_start.controller not in ('me','partner') then
    raise exception 'Choose who is in control: me or partner' using errcode='22023';
  end if;
  if exists(select 1 from public.bm_live_sessions where relationship_id=rid and status<>'ended') then
    raise exception 'A live session is already open' using errcode='23505';
  end if;
  insert into public.bm_live_sessions(relationship_id,title,started_by,controller_id)
  values(rid,coalesce(trim(bm_live_start.title),''),auth.uid(),
    case bm_live_start.controller when 'me' then auth.uid() else partner end)
  returning * into s;
  perform bm_private.live_event(s,'system','started',
    case bm_live_start.controller when 'me' then 'Session started: starter in control' else 'Session started: partner in control' end);
  perform bm_private.notify_upsert(rid,partner,'live_invite','live_session',s.id,
    'Live session invite','Your partner wants to start a live session. Open the app to join.');
  select * into s from public.bm_live_sessions where id=s.id;
  return s;
end $$;

create function public.bm_live_join(session_id uuid) returns public.bm_live_sessions
language plpgsql security definer set search_path='' as $$
declare s public.bm_live_sessions;
begin
  s:=bm_private.live_lock(bm_live_join.session_id);
  if s.status='active' then return s; end if;
  if s.status='ended' then raise exception 'This live session has ended' using errcode='22023'; end if;
  if s.started_by=auth.uid() then raise exception 'Waiting for your partner to join' using errcode='22023'; end if;
  update public.bm_live_sessions set status='active',joined_at=now() where id=s.id returning * into s;
  perform bm_private.live_event(s,'system','joined','Partner joined');
  perform bm_private.notify_upsert(s.relationship_id,s.started_by,'live_joined','live_session',s.id,
    'Live session started','Your partner joined the live session.');
  select * into s from public.bm_live_sessions where id=s.id;
  return s;
end $$;

-- Either partner asks to swap who is in control; the other partner must accept.
create function public.bm_live_request_control_switch(session_id uuid) returns public.bm_live_sessions
language plpgsql security definer set search_path='' as $$
declare s public.bm_live_sessions; other uuid; target uuid;
begin
  s:=bm_private.live_lock(bm_live_request_control_switch.session_id);
  if s.status<>'active' then raise exception 'This live session is not active' using errcode='22023'; end if;
  other:=bm_private.live_partner(s.relationship_id,auth.uid());
  target:=case when s.controller_id=auth.uid() then other else auth.uid() end;
  if s.pending_requested_by=auth.uid() and s.pending_controller_id=target then return s; end if;
  update public.bm_live_sessions set pending_controller_id=target,pending_requested_by=auth.uid() where id=s.id returning * into s;
  perform bm_private.live_event(s,'system','control_requested',
    case when target=auth.uid() then 'Asked to take control' else 'Offered control' end);
  perform bm_private.notify_upsert(s.relationship_id,other,'live_control_request','live_session',s.id,'Control request',
    case when target=auth.uid() then 'Your partner asked to take control.' else 'Your partner offered you control.' end);
  select * into s from public.bm_live_sessions where id=s.id;
  return s;
end $$;

-- The partner who did not ask accepts or declines; the requester may cancel with accept=false.
create function public.bm_live_answer_control(session_id uuid, accept boolean) returns public.bm_live_sessions
language plpgsql security definer set search_path='' as $$
declare s public.bm_live_sessions; requester uuid;
begin
  s:=bm_private.live_lock(bm_live_answer_control.session_id);
  if s.status<>'active' or s.pending_requested_by is null then
    raise exception 'No control request is waiting' using errcode='22023';
  end if;
  requester:=s.pending_requested_by;
  if requester=auth.uid() then
    if coalesce(bm_live_answer_control.accept,false) then
      raise exception 'Your partner needs to answer this request' using errcode='42501';
    end if;
    update public.bm_live_sessions set pending_controller_id=null,pending_requested_by=null where id=s.id returning * into s;
    perform bm_private.live_event(s,'system','control_cancelled','Control request cancelled');
  elsif coalesce(bm_live_answer_control.accept,false) then
    update public.bm_live_sessions set controller_id=pending_controller_id,pending_controller_id=null,pending_requested_by=null
      where id=s.id returning * into s;
    perform bm_private.live_event(s,'system','control_changed','Control switched');
    perform bm_private.notify_upsert(s.relationship_id,requester,'live_control_answer','live_session',s.id,
      'Control switched','Your partner accepted the control switch.');
  else
    update public.bm_live_sessions set pending_controller_id=null,pending_requested_by=null where id=s.id returning * into s;
    perform bm_private.live_event(s,'system','control_declined','Control switch declined');
    perform bm_private.notify_upsert(s.relationship_id,requester,'live_control_answer','live_session',s.id,
      'Control request declined','Your partner kept things as they are.');
  end if;
  select * into s from public.bm_live_sessions where id=s.id;
  return s;
end $$;

-- kind: command (controller; code or button_id), finish (controller; label = where), prompt (controller;
-- free text), status (follower; code or button_id), level (follower; 0-10), note (either; free text).
create function public.bm_live_send(session_id uuid, kind text, code text default null, label text default null,
  level integer default null, button_id uuid default null) returns public.bm_live_events
language plpgsql security definer set search_path='' as $$
declare s public.bm_live_sessions; is_controller boolean; my_side text; p jsonb; b public.bm_live_buttons;
  k text:=bm_live_send.kind; txt text:=nullif(trim(bm_live_send.label),''); ev public.bm_live_events;
begin
  s:=bm_private.live_lock(bm_live_send.session_id);
  if s.status<>'active' then raise exception 'This live session is not active' using errcode='22023'; end if;
  if (select count(*) from public.bm_live_events e where e.sender_id=auth.uid() and e.session_id=s.id
      and e.created_at>now()-interval '10 seconds')>=30 then
    raise exception 'Slow down a little' using errcode='54000';
  end if;
  is_controller:=s.controller_id=auth.uid();
  my_side:=case when is_controller then 'controller' else 'follower' end;
  if k in ('command','finish','prompt') and not is_controller then
    raise exception 'Only the partner in control can send that' using errcode='42501';
  end if;
  if k in ('status','level') and is_controller then
    raise exception 'Only the partner following can send that' using errcode='42501';
  end if;
  if k in ('command','status') then
    if bm_live_send.button_id is not null then
      select * into b from public.bm_live_buttons where id=bm_live_send.button_id and relationship_id=s.relationship_id and bm_live_buttons.side=my_side;
      if not found then raise exception 'That button is not available' using errcode='22023'; end if;
      return bm_private.live_event(s,k,'custom',b.label,nullif(b.emoji,''),null,null,b.id);
    end if;
    p:=bm_private.live_preset(bm_live_send.code);
    if p is null or p->>'kind'<>k then raise exception 'Unknown button' using errcode='22023'; end if;
    ev:=bm_private.live_event(s,k,p->>'code',p->>'label',p->>'emoji');
    if p->>'code'='orgasm' then update public.bm_live_sessions set follower_level=10 where id=s.id; end if;
    return ev;
  elsif k='level' then
    if bm_live_send.level is null or bm_live_send.level not between 0 and 10 then
      raise exception 'Level must be between 0 and 10' using errcode='22023';
    end if;
    p:=bm_private.live_catalog()->'levels'->bm_live_send.level;
    update public.bm_live_sessions set follower_level=bm_live_send.level where id=s.id;
    return bm_private.live_event(s,'level','level',p->>'label',p->>'emoji',bm_live_send.level::smallint);
  elsif k='finish' then
    if txt is null or char_length(txt)>40 then raise exception 'Say where (up to 40 characters)' using errcode='22023'; end if;
    p:=bm_private.live_catalog()->'finish';
    return bm_private.live_event(s,'finish','finish',txt,p->>'emoji');
  elsif k in ('prompt','note') then
    if txt is null or char_length(txt)>140 then raise exception 'Write up to 140 characters' using errcode='22023'; end if;
    return bm_private.live_event(s,k,k,txt);
  end if;
  raise exception 'Unknown message type' using errcode='22023';
end $$;

-- Safeword: either partner, any open status, always succeeds.
create function public.bm_live_stop(session_id uuid) returns public.bm_live_sessions
language plpgsql security definer set search_path='' as $$
declare s public.bm_live_sessions;
begin
  s:=bm_private.live_lock(bm_live_stop.session_id);
  perform bm_private.live_finish(s.id,'safeword');
  select * into s from public.bm_live_sessions where id=s.id;
  return s;
end $$;
create function public.bm_live_end(session_id uuid) returns public.bm_live_sessions
language plpgsql security definer set search_path='' as $$
declare s public.bm_live_sessions;
begin
  s:=bm_private.live_lock(bm_live_end.session_id);
  perform bm_private.live_finish(s.id,'finished');
  select * into s from public.bm_live_sessions where id=s.id;
  return s;
end $$;

-- Either partner may remove a session from the shared archive. Its photos become unreadable to the
-- partner; each uploader can then delete their files through the Storage API.
create function public.bm_live_delete_archive(session_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare s public.bm_live_sessions;
begin
  s:=bm_private.live_lock(bm_live_delete_archive.session_id);
  if s.status<>'ended' then raise exception 'End the session before deleting it' using errcode='22023'; end if;
  delete from public.bm_live_sessions where id=s.id;
  delete from public.bm_notifications where item_type='live_session' and item_id=s.id;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Custom buttons
-- ---------------------------------------------------------------------------------------------
create function public.bm_live_save_button(button_id uuid default null, side text default 'controller',
  label text default null, emoji text default '', sort_order integer default 0) returns public.bm_live_buttons
language plpgsql security definer set search_path='' as $$
declare rid uuid; b public.bm_live_buttons; txt text:=trim(bm_live_save_button.label);
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  select relationship_id into rid from public.bm_members where user_id=auth.uid();
  if rid is null or bm_private.role_in(rid) is null then raise exception 'Connect with your partner first' using errcode='42501'; end if;
  perform bm_private.lock_relationship(rid);
  if bm_live_save_button.side is null or bm_live_save_button.side not in ('controller','follower') then
    raise exception 'Side must be controller or follower' using errcode='22023';
  end if;
  if txt is null or char_length(txt) not between 1 and 40 then raise exception 'Label must be 1 to 40 characters' using errcode='22023'; end if;
  if bm_live_save_button.button_id is null then
    if (select count(*) from public.bm_live_buttons where relationship_id=rid)>=40 then
      raise exception 'You can save up to 40 custom buttons' using errcode='54000';
    end if;
    insert into public.bm_live_buttons(relationship_id,created_by,side,label,emoji,sort_order)
    values(rid,auth.uid(),bm_live_save_button.side,txt,coalesce(trim(bm_live_save_button.emoji),''),coalesce(bm_live_save_button.sort_order,0))
    returning * into b;
  else
    update public.bm_live_buttons set side=bm_live_save_button.side,label=txt,emoji=coalesce(trim(bm_live_save_button.emoji),''),
      sort_order=coalesce(bm_live_save_button.sort_order,0)
    where id=bm_live_save_button.button_id and relationship_id=rid returning * into b;
    if not found then raise exception 'Button not found' using errcode='22023'; end if;
  end if;
  return b;
end $$;
create function public.bm_live_delete_button(button_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode='42501'; end if;
  delete from public.bm_live_buttons where id=bm_live_delete_button.button_id and bm_private.role_in(relationship_id) is not null;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Session photos. Path: {relationship_id}/{session_id}/{uploader_id}/{uuid}.{ext}; upload only into
-- an open session, then attach with bm_live_send_photo. Readable to both partners once attached.
-- ---------------------------------------------------------------------------------------------
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
  ('bm-live-photos','bm-live-photos',false,10485760,array['image/jpeg','image/png','image/webp','image/heic','image/heif']);

create function bm_private.live_photo_uploadable(object_name text) returns boolean language plpgsql stable security definer set search_path='' as $$
declare parts text[]:=string_to_array(object_name,'/');
begin
  if coalesce(array_length(parts,1),0)<>4 or not bm_private.uuid_shaped(parts[1]) or not bm_private.uuid_shaped(parts[2])
    or parts[3] is distinct from auth.uid()::text
    or parts[4] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|heic|heif)$' then return false; end if;
  return bm_private.role_in(parts[1]::uuid) is not null and exists(select 1 from public.bm_live_sessions s
    where s.id=parts[2]::uuid and s.relationship_id=parts[1]::uuid and s.status<>'ended');
end $$;
create function bm_private.live_photo_readable(object_name text) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.bm_live_events e where e.photo_path=object_name and bm_private.role_in(e.relationship_id) is not null)
$$;
create function bm_private.live_photo_referenced(object_name text) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.bm_live_events e where e.photo_path=object_name)
$$;
create policy bm_live_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id='bm-live-photos' and bm_private.live_photo_uploadable(name));
create policy bm_live_photos_read on storage.objects for select to authenticated
  using (bucket_id='bm-live-photos' and (bm_private.live_photo_readable(name)
    or (owner_id=(select auth.uid())::text and not bm_private.live_photo_referenced(name))));
create policy bm_live_photos_delete on storage.objects for delete to authenticated
  using (bucket_id='bm-live-photos' and owner_id=(select auth.uid())::text and not bm_private.live_photo_referenced(name));

create function public.bm_live_send_photo(session_id uuid, photo_path text, caption text default '') returns public.bm_live_events
language plpgsql security definer set search_path='' as $$
declare s public.bm_live_sessions; prefix text; mime text; txt text:=coalesce(trim(bm_live_send_photo.caption),'');
begin
  s:=bm_private.live_lock(bm_live_send_photo.session_id);
  if s.status<>'active' then raise exception 'This live session is not active' using errcode='22023'; end if;
  if char_length(txt)>140 then raise exception 'Caption can be up to 140 characters' using errcode='22023'; end if;
  prefix:=s.relationship_id::text||'/'||s.id::text||'/'||auth.uid()::text||'/';
  if bm_live_send_photo.photo_path is null or left(bm_live_send_photo.photo_path,length(prefix))<>prefix
    or not bm_private.live_photo_uploadable(bm_live_send_photo.photo_path) then
    raise exception 'Photo location does not match this session' using errcode='22023';
  end if;
  select o.metadata->>'mimetype' into mime from storage.objects o
    where o.bucket_id='bm-live-photos' and o.name=bm_live_send_photo.photo_path and o.owner_id=auth.uid()::text;
  if not found then raise exception 'Upload the photo before sending it' using errcode='22023'; end if;
  if mime is null or mime not like 'image/%' then raise exception 'Only photos can be sent' using errcode='22023'; end if;
  if bm_private.live_photo_referenced(bm_live_send_photo.photo_path) then
    raise exception 'This photo was already sent' using errcode='23505';
  end if;
  return bm_private.live_event(s,'photo','photo',nullif(txt,''),'📸',null,bm_live_send_photo.photo_path);
end $$;

-- Account deletion also removes the caller's session photos.
create or replace function public.bm_owned_storage_objects(target uuid) returns table(bucket_id text, name text)
language sql stable security definer set search_path='' as $$
  select o.bucket_id,o.name from storage.objects o
  where o.owner_id=target::text and o.bucket_id in ('bm-avatars','bm-penance-proof','bm-alert-proof','bm-permission-proof','bm-body-media','bm-live-photos')
  union
  select o.bucket_id,o.name from storage.objects o join public.bm_body_media m on m.storage_path=o.name
  where o.bucket_id='bm-body-media' and m.subject_id=target
$$;

-- ---------------------------------------------------------------------------------------------
-- Private Realtime channel "bm-live:{session_id}" for presence (who is connected) while open.
-- ---------------------------------------------------------------------------------------------
create function bm_private.live_topic_allowed(topic text) returns boolean language plpgsql stable security definer set search_path='' as $$
declare sid text;
begin
  if topic is null or left(topic,8)<>'bm-live:' then return false; end if;
  sid:=substr(topic,9);
  if not bm_private.uuid_shaped(sid) then return false; end if;
  return exists(select 1 from public.bm_live_sessions s where s.id=sid::uuid and s.status<>'ended'
    and bm_private.role_in(s.relationship_id) is not null);
end $$;
create policy bm_live_channel_read on realtime.messages for select to authenticated
  using (bm_private.live_topic_allowed((select realtime.topic())));
create policy bm_live_channel_write on realtime.messages for insert to authenticated
  with check (bm_private.live_topic_allowed((select realtime.topic())));

-- ---------------------------------------------------------------------------------------------
-- Lifecycle: closing the relationship ends open sessions; abandoned sessions time out.
-- ---------------------------------------------------------------------------------------------
create function bm_private.live_relationship_closed() returns trigger language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
  for sid in select id from public.bm_live_sessions where relationship_id=new.id and status<>'ended' loop
    perform bm_private.live_finish(sid,'closed');
  end loop;
  return null;
end $$;
create trigger bm_live_relationship_closed after update of closed_at on public.bm_relationships
  for each row when (old.closed_at is null and new.closed_at is not null) execute function bm_private.live_relationship_closed();

create function bm_private.live_expire() returns void language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
  for sid in select id from public.bm_live_sessions
    where (status='waiting' and started_at<now()-interval '30 minutes') or (status='active' and last_activity_at<now()-interval '3 hours') loop
    perform bm_private.live_finish(sid,'expired');
  end loop;
end $$;
select cron.schedule('bm-live-expire','*/10 * * * *','select bm_private.live_expire()');

alter publication supabase_realtime add table public.bm_live_sessions, public.bm_live_events;

-- ---------------------------------------------------------------------------------------------
-- Privileges: new functions default to PUBLIC execute, so set them explicitly.
-- ---------------------------------------------------------------------------------------------
revoke all on function bm_private.live_catalog(), bm_private.live_preset(text), bm_private.live_partner(uuid,uuid),
  bm_private.live_lock(uuid), bm_private.live_event(public.bm_live_sessions,text,text,text,text,smallint,text,uuid),
  bm_private.live_finish(uuid,text), bm_private.live_photo_uploadable(text), bm_private.live_photo_readable(text),
  bm_private.live_photo_referenced(text), bm_private.live_topic_allowed(text), bm_private.live_relationship_closed(),
  bm_private.live_expire()
  from public, anon, authenticated;
-- Used by storage and Realtime policies evaluated as the caller.
grant execute on function bm_private.live_photo_uploadable(text), bm_private.live_photo_readable(text),
  bm_private.live_photo_referenced(text), bm_private.live_topic_allowed(text) to authenticated;

revoke all on function public.bm_live_catalog(), public.bm_live_start(text,text), public.bm_live_join(uuid),
  public.bm_live_request_control_switch(uuid), public.bm_live_answer_control(uuid,boolean),
  public.bm_live_send(uuid,text,text,text,integer,uuid), public.bm_live_send_photo(uuid,text,text),
  public.bm_live_stop(uuid), public.bm_live_end(uuid), public.bm_live_delete_archive(uuid),
  public.bm_live_save_button(uuid,text,text,text,integer), public.bm_live_delete_button(uuid)
  from public, anon;
grant execute on function public.bm_live_catalog(), public.bm_live_start(text,text), public.bm_live_join(uuid),
  public.bm_live_request_control_switch(uuid), public.bm_live_answer_control(uuid,boolean),
  public.bm_live_send(uuid,text,text,text,integer,uuid), public.bm_live_send_photo(uuid,text,text),
  public.bm_live_stop(uuid), public.bm_live_end(uuid), public.bm_live_delete_archive(uuid),
  public.bm_live_save_button(uuid,text,text,text,integer), public.bm_live_delete_button(uuid)
  to authenticated;
revoke all on function public.bm_owned_storage_objects(uuid) from public, anon, authenticated;
grant execute on function public.bm_owned_storage_objects(uuid) to service_role;

notify pgrst, 'reload schema';
