-- Rebuild Part B Phase 7 (Lair and Notify): Permission joins Notify Partner's Send, and every Send is a thread.
--   - Threads: an alert or a permission request starts a thread. The answer (yes / not now, with where he finishes
--     when he asked), his report back and short replies from either partner all stay in that thread.
--   - bm_thread_replies + bm_thread_reply(): replies on an alert or a permission request (switched couples).
--   - Inbox: for switched couples the backend writes the partner's inbox row for every alert, permission step and reply
--     in the same transaction. A thread has one row per person, which comes back unread with the newest line, in the
--     couple's own titles ("Sir said yes"). Push keeps its fixed discreet text. The notify-partner relay no longer adds
--     a second row for a switched couple's permission steps; it still sends the optional email.
--   - bm_threads(filter, before, max_rows) / bm_thread(kind, id) / bm_thread_seen(kind, id): the Send feed with
--     answers, reports, replies, state and whose move it is. Read-only for couples on the current app, whose notes are
--     already copied into the tables, so the new Inbox shows their history too.
--   - bm_needs_approval(): permission requests waiting on the caller's answer, and his report owed after a yes.
--   - Scott sees the latest threads too (bm_scott_couple_data.threads; owner's decision "Scott sees all").
-- Screen-only parts of Phase 7 (no backend): the slimmer Lair without "Locked reminders left today", the type selector
-- in Send, and /permission redirecting into the Inbox.
-- Additive. Rollback (new migration): drop the bm_thread_events triggers, bm_thread_replies and the new functions;
-- re-create bm_notify_partner from 20261022140000, bm_needs_approval from 20261022170000 and bm_scott_couple_data
-- from 20261022190000.

select bm_private.take_snapshot('before Part B Phase 7');

-- ---------------------------------------------------------------------------------------------
-- 1) Voices: inbox lines use the titles the couple chose ("Sir said yes", "Good Girl asks to orgasm").
-- ---------------------------------------------------------------------------------------------
-- Her title as the app shows it: her custom title, else her preset, else "Wife" (his is bm_private.his_title).
create function bm_private.her_title(rid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select coalesce(nullif(btrim(p.desire_map->'answers'->>'title_wife_custom'), ''), p.role_title)
    from public.bm_intimacy_profiles p where p.user_id = bm_private.member_with_role(rid, 'wife')), 'Wife')
$$;

create function bm_private.member_role(rid uuid, uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.bm_members m where m.relationship_id = rid and m.user_id = uid
$$;

create function bm_private.title_of(rid uuid, who_role text) returns text
language sql stable security definer set search_path = '' as $$
  select case who_role when 'husband' then bm_private.his_title(rid) when 'wife' then bm_private.her_title(rid)
    else 'Your partner' end
$$;

-- What is asked, in the asker's words: "to touch herself", "to cum".
create function bm_private.permission_ask_line(act text, asker_role text) returns text
language sql immutable set search_path = '' as $$
  select case when asker_role = 'husband' then
      case act when 'touch' then 'to stroke himself' when 'orgasm' then 'to cum' else 'to stroke himself and cum' end
    else case act when 'touch' then 'to touch herself' when 'orgasm' then 'to orgasm' else 'to touch herself and orgasm' end end
$$;

-- What a yes allows, said to the one who asked. When he asked, her answer may say where he finishes.
create function bm_private.permission_grant_line(act text, asker_role text, spot text, spot_other text) returns text
language sql immutable set search_path = '' as $$
  select case
    when asker_role is distinct from 'husband' then
      case act when 'touch' then 'You may touch yourself.' when 'orgasm' then 'You may orgasm.' else 'You may touch yourself and orgasm.' end
    when act = 'touch' then 'You may stroke yourself.'
    else (case act when 'orgasm' then 'You may cum' else 'You may stroke yourself and cum' end)
      || (case spot
        when 'inside' then ' inside her' when 'mouth' then ' in her mouth' when 'face' then ' on her face'
        when 'chest' then ' on her chest' when 'tummy' then ' on her tummy' when 'back' then ' on her back'
        when 'bum' then ' on her bum' when 'thighs' then ' on her thighs' when 'feet' then ' on her feet'
        when 'tissue' then ' in a tissue' when 'his_choice' then ' wherever you like'
        when 'other' then coalesce(': ' || nullif(rtrim(btrim(spot_other), '.!'), ''), '')
        else '' end) || '.'
    end
$$;

-- ---------------------------------------------------------------------------------------------
-- 2) Replies in a thread
-- ---------------------------------------------------------------------------------------------
create table public.bm_thread_replies (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  thread_kind text not null check (thread_kind in ('alert','permission')),
  thread_id uuid not null,
  body text not null check (length(btrim(body)) between 1 and 600),
  created_at timestamptz not null default now()
);

comment on table public.bm_thread_replies is 'A reply in a Send thread (an alert or a permission request). Written only by bm_thread_reply.';

create index on public.bm_thread_replies(thread_id, created_at);

create index on public.bm_thread_replies(relationship_id, created_at desc);

create index on public.bm_thread_replies(author_id);

-- ---------------------------------------------------------------------------------------------
-- 3) Reading threads
-- ---------------------------------------------------------------------------------------------
-- Every id an inbox row may use for a thread: its start, plus the answer and report ids the current app's relay used.
create function bm_private.thread_items(p_kind text, p_id uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select array[p_id] || case when p_kind = 'permission' then array(
      select a.id from public.bm_permission_answers a where a.request_id = p_id
      union all select r.id from public.bm_permission_reports r where r.request_id = p_id)
    else '{}'::uuid[] end
$$;

-- One row per thread: when it started, its newest activity, its state and whose move it is ('me', 'partner' or null).
-- A permission request waits on the other partner's answer; after a yes to him (anything but touching only), on his report.
create function bm_private.thread_index(rid uuid, me uuid, p_only uuid default null)
returns table(t_kind text, t_id uuid, t_author uuid, t_at timestamptz, t_last timestamptz, t_state text, t_waiting text)
language sql stable security definer set search_path = '' as $$
  with husband as (select bm_private.member_with_role(rid, 'husband') as uid)
  select 'alert'::text, a.id, a.author_id, a.created_at,
    greatest(a.created_at, (select max(r.created_at) from public.bm_thread_replies r where r.thread_id = a.id and r.relationship_id = rid)),
    'sent'::text, null::text
  from public.bm_alerts a
  where a.relationship_id = rid and (p_only is null or a.id = p_only)
  union all
  select 'permission'::text, q.id, q.author_id, q.created_at,
    greatest(q.created_at, ans.created_at, rep.created_at,
      (select max(r.created_at) from public.bm_thread_replies r where r.thread_id = q.id and r.relationship_id = rid)),
    case when ans.id is null then 'awaiting_answer'
      when ans.decision = 'denied' then 'denied'
      when rep.id is not null then 'reported'
      when q.act <> 'touch' and q.author_id = h.uid then 'awaiting_report'
      else 'approved' end,
    case when ans.id is null then case when q.author_id = me then 'partner' else 'me' end
      when ans.decision = 'approved' and rep.id is null and q.act <> 'touch' and q.author_id = h.uid then
        case when q.author_id = me then 'me' else 'partner' end
      end
  from public.bm_permission_requests q
  cross join husband h
  left join public.bm_permission_answers ans on ans.request_id = q.id
  left join public.bm_permission_reports rep on rep.request_id = q.id
  where q.relationship_id = rid and (p_only is null or q.id = p_only)
$$;

-- The whole thread as the app shows it.
create function bm_private.thread_view(rid uuid, me uuid, p_kind text, p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', x.t_kind, 'id', x.t_id, 'at', x.t_at, 'last_at', x.t_last,
    'from', bm_private.member_role(rid, x.t_author), 'mine', coalesce(x.t_author = me, false),
    'state', x.t_state, 'waiting_on', x.t_waiting,
    'alert', (select jsonb_build_object('event', a.event, 'label', a.note_title, 'message', a.message, 'notes', a.notes,
        'proof_path', a.proof_path, 'version', a.version)
      from public.bm_alerts a where x.t_kind = 'alert' and a.id = x.t_id),
    'permission', (select jsonb_build_object('act', q.act, 'message', q.message,
        'answer', (select jsonb_build_object('id', a.id, 'by', bm_private.member_role(rid, a.author_id), 'decision', a.decision,
            'note', a.note, 'spot', a.spot, 'spot_other', a.spot_other, 'at', a.created_at)
          from public.bm_permission_answers a where a.request_id = q.id),
        'report', (select jsonb_build_object('id', p.id, 'spot', p.spot, 'spot_other', p.spot_other, 'description', p.description,
            'proof_path', p.proof_path, 'at', p.created_at)
          from public.bm_permission_reports p where p.request_id = q.id))
      from public.bm_permission_requests q where x.t_kind = 'permission' and q.id = x.t_id),
    'replies', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'by', bm_private.member_role(rid, r.author_id),
        'mine', coalesce(r.author_id = me, false), 'body', r.body, 'at', r.created_at) order by r.created_at, r.id)
      from public.bm_thread_replies r where r.thread_id = x.t_id and r.relationship_id = rid), '[]'::jsonb),
    'unread', exists(select 1 from public.bm_notifications n where n.user_id = me and n.read_at is null
      and n.item_type = case x.t_kind when 'alert' then 'partner_alert' else 'permission' end
      and n.item_id = any(bm_private.thread_items(x.t_kind, x.t_id))))
  from bm_private.thread_index(rid, me, p_id) x
  where x.t_kind = p_kind
$$;

-- ---------------------------------------------------------------------------------------------
-- 4) The Inbox, written by the backend for switched couples
-- ---------------------------------------------------------------------------------------------
-- The partner's row for a thread: one per person per thread, back to unread with the newest line (and a discreet push).
create function bm_private.thread_notify(rid uuid, sender uuid, p_kind text, p_id uuid, heading text, message text) returns void
language plpgsql security definer set search_path = '' as $$
declare recipient uuid;
begin
  select m.user_id into recipient from public.bm_members m where m.relationship_id = rid and m.user_id <> sender limit 1;
  perform bm_private.notify_upsert(rid, recipient, 'partner_alert', case p_kind when 'alert' then 'partner_alert' else 'permission' end,
    p_id, heading, message);
end $$;

-- Every alert and permission step reaches the partner in the same transaction. Copies made by the backend
-- (bm.syncing) never notify, and couples on the current app keep their notify-partner relays exactly as before.
create function bm_private.thread_events() returns trigger language plpgsql security definer set search_path = '' as $$
declare rid uuid := new.relationship_id; sender_role text; who text; asker uuid; asker_act text;
begin
  if current_setting('bm.syncing', true) = 'on' or bm_private.engine_of(rid) <> 2 then return null; end if;
  sender_role := bm_private.member_role(rid, new.author_id);
  who := bm_private.title_of(rid, sender_role);
  if tg_table_name = 'bm_alerts' then
    perform bm_private.thread_notify(rid, new.author_id, 'alert', new.id, who || ' shared a private update', '');
  elsif tg_table_name = 'bm_permission_requests' then
    perform bm_private.thread_notify(rid, new.author_id, 'permission', new.id,
      who || ' asks ' || bm_private.permission_ask_line(new.act, sender_role), new.message);
  elsif tg_table_name = 'bm_permission_answers' then
    select q.author_id, q.act into asker, asker_act from public.bm_permission_requests q where q.id = new.request_id;
    perform bm_private.thread_notify(rid, new.author_id, 'permission', new.request_id,
      who || case new.decision when 'approved' then ' said yes' else ' said not now' end,
      concat_ws(E'\n',
        case new.decision when 'approved'
          then bm_private.permission_grant_line(asker_act, bm_private.member_role(rid, asker), new.spot, new.spot_other)
          else 'Not this time.' end,
        nullif(btrim(coalesce(new.note, '')), '')));
  elsif tg_table_name = 'bm_permission_reports' then
    perform bm_private.thread_notify(rid, new.author_id, 'permission', new.request_id, who || ' reported back', new.description);
  end if;
  return null;
end $$;

create trigger bm_thread_events after insert on public.bm_alerts
  for each row execute function bm_private.thread_events();

create trigger bm_thread_events after insert on public.bm_permission_requests
  for each row execute function bm_private.thread_events();

create trigger bm_thread_events after insert on public.bm_permission_answers
  for each row execute function bm_private.thread_events();

create trigger bm_thread_events after insert on public.bm_permission_reports
  for each row execute function bm_private.thread_events();

-- ---------------------------------------------------------------------------------------------
-- 5) RPCs
-- ---------------------------------------------------------------------------------------------
-- filter: all | alerts | permission | waiting_on_me | waiting_on_partner. Newest activity first; page with before = last_at.
create function public.bm_threads(filter text default 'all', before timestamptz default null, max_rows integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; f text := coalesce(bm_threads.filter, 'all');
  lim int := least(greatest(coalesce(bm_threads.max_rows, 30), 1), 100);
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  if me is null or bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if f not in ('all','alerts','permission','waiting_on_me','waiting_on_partner') then
    raise exception 'Unknown filter' using errcode = '22023';
  end if;
  return coalesce((select jsonb_agg(bm_private.thread_view(rid, me, t.t_kind, t.t_id) order by t.t_last desc, t.t_id desc)
    from (select x.* from bm_private.thread_index(rid, me) x
      where (bm_threads.before is null or x.t_last < bm_threads.before)
        and case f when 'alerts' then x.t_kind = 'alert' when 'permission' then x.t_kind = 'permission'
          when 'waiting_on_me' then x.t_waiting = 'me' when 'waiting_on_partner' then x.t_waiting = 'partner' else true end
      order by x.t_last desc, x.t_id desc limit lim) t), '[]'::jsonb);
end $$;

create function public.bm_thread(thread_kind text, thread_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; v jsonb;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  if me is null or bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  v := bm_private.thread_view(rid, me, bm_thread.thread_kind, bm_thread.thread_id);
  if v is null then raise exception 'That thread is gone.' using errcode = '22023'; end if;
  return v;
end $$;

-- A reply from either partner (switched couples). reply_id is the client's id: a retry of the same reply is a no-op.
create function public.bm_thread_reply(thread_kind text, thread_id uuid, body text, reply_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; my_role text; r public.bm_thread_replies;
  k text := bm_thread_reply.thread_kind; tid uuid := bm_thread_reply.thread_id; txt text := btrim(coalesce(bm_thread_reply.body, ''));
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  perform bm_private.lock_relationship(rid);
  my_role := bm_private.role_in(rid);
  if me is null or my_role is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if bm_private.engine_of(rid) <> 2 then raise exception 'Your couple is still on the current Scott.AI.' using errcode = '22023'; end if;
  if k is null or k not in ('alert','permission') then raise exception 'Reply to an alert or a permission request.' using errcode = '22023'; end if;
  if length(txt) not between 1 and 600 then raise exception 'Write your reply (up to 600 characters).' using errcode = '22023'; end if;
  if not (case k when 'alert' then exists(select 1 from public.bm_alerts a where a.id = tid and a.relationship_id = rid)
      else exists(select 1 from public.bm_permission_requests q where q.id = tid and q.relationship_id = rid) end) then
    raise exception 'That thread is gone.' using errcode = '22023';
  end if;
  if bm_thread_reply.reply_id is not null then
    select * into r from public.bm_thread_replies x where x.id = bm_thread_reply.reply_id;
    if found then
      if r.author_id is distinct from me or r.thread_id is distinct from tid or r.body is distinct from txt then
        raise exception 'This reply id is already used.' using errcode = '23505';
      end if;
      return bm_private.thread_view(rid, me, k, tid);
    end if;
  end if;
  insert into public.bm_thread_replies(id, relationship_id, author_id, thread_kind, thread_id, body)
  values (coalesce(bm_thread_reply.reply_id, gen_random_uuid()), rid, me, k, tid, txt);
  perform bm_private.thread_notify(rid, me, k, tid, bm_private.title_of(rid, my_role) || ' replied', txt);
  return bm_private.thread_view(rid, me, k, tid);
end $$;

-- Marks the caller's inbox rows about one thread as seen; returns how many changed.
create function public.bm_thread_seen(thread_kind text, thread_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; n integer;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  if me is null or bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if bm_thread_seen.thread_kind is null or bm_thread_seen.thread_kind not in ('alert','permission') then
    raise exception 'Unknown thread' using errcode = '22023';
  end if;
  update public.bm_notifications x set read_at = now()
    where x.user_id = me and x.relationship_id = rid and x.read_at is null
      and x.item_type = case bm_thread_seen.thread_kind when 'alert' then 'partner_alert' else 'permission' end
      and x.item_id = any(bm_private.thread_items(bm_thread_seen.thread_kind, bm_thread_seen.thread_id));
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 6) The notify-partner relay (unchanged except for switched couples' permission steps)
-- ---------------------------------------------------------------------------------------------
create or replace function public.bm_notify_partner(note_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare rec record; kind text; recipient uuid; itype text; heading text; j jsonb; p public.bm_punishments; msg text;
begin
  select * into rec from bm_private.record_json(bm_notify_partner.note_id);
  if not found or auth.uid() is null or rec.author_id is distinct from auth.uid() then
    raise exception 'Not authorized for this note' using errcode = '42501';
  end if;
  perform bm_private.lock_relationship(rec.relationship_id);
  if bm_private.role_in(rec.relationship_id) is null then raise exception 'Not authorized for this relationship' using errcode = '42501'; end if;
  kind := rec.rtype; j := rec.data;
  if kind = 'penance-submission' then
    select * into p from public.bm_punishments x
      where x.id = bm_private.valid_uuid(j->>'punishment_id') and x.relationship_id = rec.relationship_id and x.assigned_to = auth.uid();
    if not found then raise exception 'This note cannot be sent as a notification' using errcode = '22023'; end if;
    select m.user_id into recipient from public.bm_members m where m.relationship_id = rec.relationship_id and m.user_id <> auth.uid();
    if recipient is null then raise exception 'Your partner has not joined yet' using errcode = '22023'; end if;
    msg := coalesce(nullif(left(btrim(coalesce(j->>'text', '')), 140), ''), 'She added to her penance.');
    if exists (select 1 from public.bm_notifications x where x.user_id = recipient and x.kind = 'proof_submitted'
        and x.item_type = 'punishment' and x.item_id = p.id and x.read_at is null and x.created_at > now() - interval '10 minutes') then
      update public.bm_notifications x set body = msg
        where x.user_id = recipient and x.kind = 'proof_submitted' and x.item_type = 'punishment' and x.item_id = p.id;
    else
      perform bm_private.notify_upsert(rec.relationship_id, recipient, 'proof_submitted', 'punishment', p.id, 'Penance update: ' || p.title, msg);
    end if;
    return jsonb_build_object('logged', true);
  elsif kind = 'partner-alert' then
    if j->>'version' is distinct from '2' or (j ? 'proof' and jsonb_typeof(j->'proof'->'path') is distinct from 'string') then
      raise exception 'This alert cannot be sent' using errcode = '22023';
    end if;
    itype := 'partner_alert'; heading := 'Your partner shared a private update';
  elsif kind in ('permission-request', 'permission-answer', 'permission-report') then
    -- Switched couples (Part B Phase 7): the backend already wrote the partner's inbox row for this step into its
    -- thread, so the relay only confirms it and notify-partner goes on to the optional email.
    if bm_private.engine_of(rec.relationship_id) = 2 then return jsonb_build_object('logged', true); end if;
    itype := 'permission';
    heading := case kind when 'permission-request' then 'Your partner is asking permission'
      when 'permission-answer' then 'Your partner answered your request' else 'Your partner sent proof' end;
  elsif kind = 'quote' then itype := 'quote'; heading := 'Your partner has a question';
  elsif kind = 'quote-reply' then itype := 'quote'; heading := 'Your partner answered';
  elsif kind = 'house-rule' then itype := 'house_rule'; heading := 'A new house rule';
  elsif kind = 'scott-report' then itype := 'us'; heading := 'Scott has a new report';
  elsif kind = 'us-entry' then itype := 'us'; heading := 'Something new in Us';
  elsif kind = 'bug-report' then itype := 'bug'; heading := 'A bug was logged';
  elsif kind = 'penance-review' then itype := 'punishment'; heading := 'His verdict on your penance';
  else
    raise exception 'This note cannot be sent as a notification' using errcode = '22023';
  end if;
  select m.user_id into recipient from public.bm_members m where m.relationship_id = rec.relationship_id and m.user_id <> auth.uid();
  if recipient is null then raise exception 'Your partner has not joined yet' using errcode = '22023'; end if;
  if itype = 'house_rule' and exists (select 1 from public.bm_notifications x where x.user_id = recipient and x.kind = 'partner_alert'
      and x.item_type = 'house_rule' and x.item_id = bm_notify_partner.note_id and x.read_at is not null) then
    -- A rule switched back on after she read the last alert is news again; an unread alert stays as it is.
    perform bm_private.notify_upsert(rec.relationship_id, recipient, 'partner_alert', itype, bm_notify_partner.note_id, 'A house rule is back on', '');
  else
    perform bm_private.notify(rec.relationship_id, recipient, 'partner_alert', itype, bm_notify_partner.note_id, heading);
  end if;
  return jsonb_build_object('logged', true);
end $$;

-- ---------------------------------------------------------------------------------------------
-- 7) Needs Approval: as before, plus permission answers and his report back
-- ---------------------------------------------------------------------------------------------
create or replace function public.bm_needs_approval() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; role text; out jsonb := '[]'::jsonb;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  role := bm_private.role_in(rid);
  if role is null then raise exception 'Please set up a relationship' using errcode = '42501'; end if;
  out := out || coalesce((select jsonb_agg(jsonb_build_object('type','task_submission','id',o.id,'title',h.title,'points',o.points,
      'outcome',coalesce(o.outcome,'done'),'penance_title',h.penance_title,'penance_tier',h.penance_tier,
      'at',coalesce(o.completed_at, o.due_at),'route','/approvals?item='||o.id) order by o.completed_at)
    from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id
    where o.relationship_id = rid and o.review_status = 'pending' and bm_private.task_giver(h) = me), '[]');
  out := out || coalesce((select jsonb_agg(jsonb_build_object('type','reward_claim','id',c.id,'title',r.title,'cost',c.cost,'currency',c.currency,
      'at',c.claimed_at,'route','/approvals?item='||c.id) order by c.claimed_at)
    from public.bm_reward_claims c join public.bm_rewards r on r.id = c.reward_id
    where c.relationship_id = rid and c.status = 'claimed' and bm_private.reward_giver(r) = me), '[]');
  -- Part B Phase 7: a permission request waits on the other partner's answer, whoever asked.
  out := out || coalesce((select jsonb_agg(jsonb_build_object('type','permission','id',q.id,'act',q.act,'message',q.message,
      'title',bm_private.title_of(rid, bm_private.member_role(rid, q.author_id)) || ' asks '
        || bm_private.permission_ask_line(q.act, bm_private.member_role(rid, q.author_id)),
      'at',q.created_at,'route','/approvals?item='||q.id) order by q.created_at)
    from public.bm_permission_requests q
    where q.relationship_id = rid and q.author_id is not null and q.author_id <> me
      and not exists(select 1 from public.bm_permission_answers a where a.request_id = q.id)), '[]');
  if role = 'husband' then
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','penance_review','id',p.id,'title',p.title,
        'at',greatest(pc.completed_at, (select max(s.created_at) from public.bm_penance_submissions s where s.punishment_id = p.id)),
        'route','/approvals?item='||p.id))
      from public.bm_punishments p join public.bm_punishment_completions pc on pc.punishment_id = p.id
      where p.relationship_id = rid and p.active and coalesce((select v.verdict from public.bm_penance_reviews v where v.punishment_id = p.id
          and v.author_id = me order by v.created_at desc limit 1), '') <> 'accepted'
        and coalesce((select max(v.created_at) from public.bm_penance_reviews v where v.punishment_id = p.id and v.author_id = me), '-infinity')
          < greatest(pc.completed_at, coalesce((select max(s.created_at) from public.bm_penance_submissions s where s.punishment_id = p.id), '-infinity'))), '[]');
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','reminder_approval','id',y.id,'title',y.title,
        'at',y.updated_at,'route','/approvals?item='||y.id))
      from public.bm_reminders y
      where y.relationship_id = rid and y.author_id = bm_private.member_with_role(rid, 'wife') and y.status = 'active'
        and not exists(select 1 from bm_private.reminder_approval_v2(rid, y.id) a where a.id is not null and a.rev = y.rev)), '[]');
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','contraception','id',c.id,'title','Contraception plan',
        'at',c.submitted_at,'route','/approvals?item='||c.id))
      from public.bm_contraception_proposals c where c.relationship_id = rid and c.status = 'pending'), '[]');
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','petition','id',p.id,'kind',p.kind,'note',p.note,
        'title',coalesce((select h.title from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id where o.id = p.occurrence_id),
                         (select x.title from public.bm_punishments x where x.id = p.punishment_id),
                         (select x.title from public.bm_rewards x where x.id = p.reward_id)),
        'requested_due',p.requested_due,'at',p.created_at,'route','/approvals?item='||p.id) order by p.created_at)
      from public.bm_petitions p where p.relationship_id = rid and p.status = 'pending'), '[]');
    -- Part B Phase 7: his report back after she said yes (touching only needs none).
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','permission_report','id',q.id,'act',q.act,
        'title','Report back to ' || bm_private.her_title(rid),'at',a.created_at,'route','/approvals?item='||q.id) order by a.created_at)
      from public.bm_permission_requests q join public.bm_permission_answers a on a.request_id = q.id and a.decision = 'approved'
      where q.relationship_id = rid and q.author_id = me and q.act <> 'touch'
        and not exists(select 1 from public.bm_permission_reports p where p.request_id = q.id)), '[]');
  end if;
  return out;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 8) Scott sees the latest Send threads too (owner's decision "Scott sees all"): what was sent or asked, the answer,
--    his report and the last few replies, trimmed so the couple's data stays within bm-host's size budget.
-- ---------------------------------------------------------------------------------------------
create function bm_private.scott_threads(rid uuid, caller uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', x.t_kind, 'from', bm_private.member_role(rid, x.t_author), 'at', x.t_at, 'state', x.t_state,
      'sent', coalesce((select a.note_title from public.bm_alerts a where a.id = x.t_id),
        (select 'asks ' || bm_private.permission_ask_line(q.act, bm_private.member_role(rid, q.author_id))
         from public.bm_permission_requests q where q.id = x.t_id)),
      'message', left(coalesce((select a.message from public.bm_alerts a where a.id = x.t_id),
        (select q.message from public.bm_permission_requests q where q.id = x.t_id), ''), 240),
      'answer', (select jsonb_build_object('decision', a.decision, 'note', left(a.note, 160),
          'where', coalesce(nullif(btrim(a.spot_other), ''), a.spot))
        from public.bm_permission_answers a where a.request_id = x.t_id),
      'report', (select left(p.description, 240) from public.bm_permission_reports p where p.request_id = x.t_id),
      'replies', (select coalesce(jsonb_agg(jsonb_build_object('by', bm_private.member_role(rid, r.author_id), 'body', left(r.body, 160))
          order by r.created_at), '[]'::jsonb)
        from (select * from public.bm_thread_replies y where y.thread_id = x.t_id and y.relationship_id = rid
              order by y.created_at desc limit 4) r))
    order by x.t_last desc), '[]'::jsonb)
  from (select * from bm_private.thread_index(rid, caller) z order by z.t_last desc limit 15) x
$$;

-- bm_scott_couple_data as in 20261022190000, plus 'threads'.
create or replace function public.bm_scott_couple_data(caller uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rid uuid; me text; d jsonb;
begin
  select m.relationship_id, m.role into rid, me from public.bm_members m
    join public.bm_relationships r on r.id = m.relationship_id and r.closed_at is null where m.user_id = caller;
  if rid is null then return null; end if;
  -- Couples on the current app keep today's view (bm-host falls back to the caller-session reads); Scott sees all
  -- from the moment a couple switches, when the new app also tells both partners.
  if bm_private.engine_of(rid) <> 2 then return null; end if;
  perform set_config('request.jwt.claim.sub', caller::text, true);
  d := jsonb_build_object(
    'me', me,
    'members', (select jsonb_agg(jsonb_build_object('role', m.role, 'name', coalesce(p.display_name, ''))) from public.bm_members m
      left join public.bm_profiles p on p.user_id = m.user_id where m.relationship_id = rid),
    'profiles', (select jsonb_object_agg(m.role, to_jsonb(ip) - 'avatar_path' - 'user_id') from public.bm_members m
      join public.bm_intimacy_profiles ip on ip.user_id = m.user_id where m.relationship_id = rid),
    'balances', public.bm_balances(),
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('title', h.title, 'for', (select m.role from public.bm_members m where m.user_id = h.assigned_to),
        'points', h.points, 'active', h.active, 'frequency', h.frequency, 'penance', h.penance_title, 'deadline', h.deadline_enabled)), '[]')
      from (select * from public.bm_habits x where x.relationship_id = rid order by x.created_at desc limit 60) h),
    'task_days', (select coalesce(jsonb_agg(jsonb_build_object('task', h.title, 'due', o.due_at, 'state', o.state, 'outcome', o.outcome,
        'review', o.review_status, 'feedback', left(o.review_feedback, 300))), '[]')
      from (select * from public.bm_habit_occurrences x where x.relationship_id = rid and x.due_at > now() - interval '21 days' and x.due_at < now() + interval '1 day'
            order by x.due_at desc limit 100) o join public.bm_habits h on h.id = o.habit_id),
    'rewards', (select coalesce(jsonb_agg(jsonb_build_object('title', r.title, 'cost', r.cost, 'currency', r.currency, 'for',
        (select m.role from public.bm_members m where m.user_id = r.assigned_to), 'active', r.active, 'locked', r.locked)), '[]')
      from public.bm_rewards r where r.relationship_id = rid),
    'claims', (select coalesce(jsonb_agg(jsonb_build_object('reward', (select r.title from public.bm_rewards r where r.id = c.reward_id),
        'status', c.status, 'cost', c.cost, 'at', c.claimed_at)), '[]')
      from (select * from public.bm_reward_claims x where x.relationship_id = rid order by x.claimed_at desc limit 30) c),
    'penances', (select coalesce(jsonb_agg(jsonb_build_object('title', p.title, 'tier', p.tier, 'active', p.active,
        'served', exists(select 1 from public.bm_punishment_completions c where c.punishment_id = p.id))), '[]')
      from (select * from public.bm_punishments x where x.relationship_id = rid order by x.created_at desc limit 40) p),
    'petitions', (select coalesce(jsonb_agg(jsonb_build_object('kind', p.kind, 'status', p.status, 'verdict', p.verdict, 'note', p.note, 'at', p.created_at)), '[]')
      from (select * from public.bm_petitions x where x.relationship_id = rid order by x.created_at desc limit 20) p),
    'threads', bm_private.scott_threads(rid, caller),
    'focus', (select f.body from public.bm_focus f where f.relationship_id = rid and f.ended_at is null),
    'obedience', public.bm_obedience_record(),
    'safeword_paused', bm_private.paused(rid),
    'house_rules', (select coalesce(jsonb_agg(jsonb_build_object('title', x.title, 'body', left(x.body, 400), 'status', x.status)), '[]')
      from public.bm_house_rules x where x.relationship_id = rid),
    'reminders', (select coalesce(jsonb_agg(jsonb_build_object('title', y.title, 'by', (select m.role from public.bm_members m where m.user_id = y.author_id),
        'time', y.time, 'repeat', y.repeat, 'status', y.status)), '[]') from public.bm_reminders y where y.relationship_id = rid and y.status = 'active'),
    'pet', public.bm_pet_status(),
    'check_ins', (select coalesce(jsonb_agg(to_jsonb(c) - 'relationship_id' - 'photo' order by c.shared_at desc), '[]')
      from (select * from public.bm_check_ins x where x.relationship_id = rid order by x.shared_at desc limit 10) c),
    'diary', public.bm_raw_entries('all', null, null, 60),
    'cycle', public.bm_cycle_status(null),
    'cycle_days', (select coalesce(jsonb_agg(to_jsonb(c) - 'id' - 'relationship_id' - 'test_photo' order by c.day desc), '[]')
      from (select * from public.bm_cycle_days x where x.relationship_id = rid and x.day > now()::date - 120 order by x.day desc) c),
    'contraception', jsonb_build_object('plan', (bm_private.contraception_state(rid))->'proposal',
      'methods', (select coalesce(jsonb_agg(jsonb_build_object('method', x.method, 'status', x.status, 'owner', (select m.role from public.bm_members m where m.user_id = x.owner_id),
        'next_due', x.next_due)), '[]') from public.bm_contraception_methods x where x.relationship_id = rid)),
    'pregnancy', jsonb_build_object(
      'both_ready', exists(select 1 from public.bm_pregnancy_plans p where p.relationship_id = rid and p.closed_at is null),
      'trying', exists(select 1 from public.bm_trying_mode t where t.relationship_id = rid and t.active),
      'tests', (select coalesce(jsonb_agg(jsonb_build_object('day', t.day, 'result', t.result)), '[]') from public.bm_pregnancy_tests t where t.relationship_id = rid),
      'tracking', (select to_jsonb(p) - 'relationship_id' from public.bm_pregnancies p where p.relationship_id = rid and p.status <> 'ended')),
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'category', p.category,
        'marks', (select jsonb_object_agg(m.role, jsonb_build_object('status', s.status, 'rating', s.rating)) from public.bm_position_status s
                  join public.bm_members m on m.user_id = s.user_id and m.relationship_id = rid where s.position_id = p.id and s.relationship_id = rid),
        'notes', (select jsonb_agg(jsonb_build_object('by', n.author_role, 'private', n.is_private, 'body', left(n.body, 300))) from public.bm_position_notes n
                  where n.position_id = p.id and n.relationship_id = rid))), '[]')
      from public.bm_positions p where (p.relationship_id is null or p.relationship_id = rid)
        and (exists(select 1 from public.bm_position_status s where s.position_id = p.id and s.relationship_id = rid)
          or exists(select 1 from public.bm_position_notes n where n.position_id = p.id and n.relationship_id = rid))),
    'live_sessions', (select coalesce(jsonb_agg(jsonb_build_object('title', s.title, 'at', s.started_at, 'end', s.end_reason, 'summary', s.summary)), '[]')
      from (select * from public.bm_live_sessions x where x.relationship_id = rid and x.status = 'ended' order by x.started_at desc limit 5) s),
    'media', jsonb_build_object('body_items', (select count(*) from public.bm_body_media x where x.relationship_id = rid),
      'albums', (select coalesce(jsonb_agg(jsonb_build_object('title', a.title, 'items', (select count(*) from public.bm_media_items i where i.album_id = a.id))), '[]')
        from public.bm_media_albums a where a.relationship_id = rid and not a.archived)),
    'scott_reports', (select coalesce(jsonb_agg(jsonb_build_object('at', x.generated_at, 'report', left(x.report, 1500))), '[]')
      from (select * from public.bm_scott_reports y where y.relationship_id = rid order by y.created_at desc limit 2) x));
  perform set_config('request.jwt.claim.sub', '', true);
  return d;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Privileges, RLS, realtime
-- ---------------------------------------------------------------------------------------------
alter table public.bm_thread_replies enable row level security;

revoke all on public.bm_thread_replies from public, anon, authenticated;

grant select on public.bm_thread_replies to authenticated;

create policy members_read on public.bm_thread_replies for select to authenticated
  using (bm_private.role_in(relationship_id) is not null);

alter publication supabase_realtime add table public.bm_thread_replies;

revoke all on function bm_private.her_title(uuid), bm_private.member_role(uuid, uuid), bm_private.title_of(uuid, text),
  bm_private.permission_ask_line(text, text), bm_private.permission_grant_line(text, text, text, text),
  bm_private.thread_items(text, uuid), bm_private.thread_index(uuid, uuid, uuid), bm_private.thread_view(uuid, uuid, text, uuid),
  bm_private.thread_notify(uuid, uuid, text, uuid, text, text), bm_private.thread_events(), bm_private.scott_threads(uuid, uuid)
  from public, anon, authenticated;

revoke all on function public.bm_threads(text, timestamptz, integer), public.bm_thread(text, uuid),
  public.bm_thread_reply(text, uuid, text, uuid), public.bm_thread_seen(text, uuid) from public, anon, authenticated;

grant execute on function public.bm_threads(text, timestamptz, integer), public.bm_thread(text, uuid),
  public.bm_thread_reply(text, uuid, text, uuid), public.bm_thread_seen(text, uuid) to authenticated;

-- Re-created functions keep their grants; restated so this file shows the whole boundary.
revoke all on function public.bm_notify_partner(uuid), public.bm_needs_approval(), public.bm_scott_couple_data(uuid)
  from public, anon, authenticated;

grant execute on function public.bm_notify_partner(uuid), public.bm_needs_approval() to authenticated;

grant execute on function public.bm_scott_couple_data(uuid) to service_role;

notify pgrst, 'reload schema';
