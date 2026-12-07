-- Task deadlines expire at midnight of their due day (owner request 2026-10-26, task 3f1b9fe2ac; mobile already shows it).
-- A habit occurrence with the Deadline switch on now runs until the midnight that ends the local day its due_at falls on
-- (in the habit's timezone), or later when "more time" or a safeword hold pushed it further (due_at + deadline_shift).
-- With the switch off there is still no deadline. deadline_shift keeps its meaning (relative to due_at).
-- One helper, bm_private.occurrence_deadline, used by: bm_task_list (deadline, overdue bucket, sort), bm_obedience_record
-- (on time), bm_safeword (which deadlines get the held time back) and bm_petition_decide (more time only ever adds time).
-- bm_dashboard's legacy habits_overdue count is unused by the app and left alone. No data changes.
-- Rollback (new migration): re-create the four functions from 20261022180000 / their previous definitions and drop the helper.

create or replace function bm_private.occurrence_deadline(due timestamptz, shift interval, enabled boolean, tz text)
returns timestamptz language sql stable set search_path = '' as $$
  select case when coalesce(enabled, true) then greatest(
    due + coalesce(shift, interval '0'),
    (date_trunc('day', due at time zone coalesce(nullif(tz, ''), 'UTC')) + interval '1 day') at time zone coalesce(nullif(tz, ''), 'UTC'))
  end
$$;

revoke all on function bm_private.occurrence_deadline(timestamptz, interval, boolean, text) from public;

create or replace function public.bm_task_list(scope text default 'mine'::text, filter text default 'all'::text)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare rid uuid; me uuid := auth.uid(); paused boolean;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if scope not in ('mine','given','hers','his') or filter not in ('all','today','overdue','awaiting_review','upcoming','completed') then
    raise exception 'Unknown list' using errcode = '22023';
  end if;
  paused := bm_private.paused(rid);
  return coalesce((select jsonb_agg(row_data order by sort_at) from (
    select jsonb_build_object('occurrence_id', o.id, 'habit_id', h.id, 'title', h.title, 'description', h.description, 'points', o.points,
      'due_at', o.due_at, 'deadline', d.deadline, 'deadline_enabled', h.deadline_enabled,
      'state', o.state, 'outcome', o.outcome, 'review_status', o.review_status, 'assigned_to', o.assigned_to, 'giver', bm_private.task_giver(h),
      'penance', case when h.penance_title is not null then jsonb_build_object('title', h.penance_title, 'instructions', h.penance_instructions, 'tier', h.penance_tier) end,
      'penance_id', o.penance_id, 'paused', paused, 'bucket', b.bucket) row_data, coalesce(d.deadline, o.due_at + o.deadline_shift, o.due_at) sort_at
    from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id
    cross join lateral (select bm_private.member_tz(rid, o.assigned_to) tz) z
    -- Midnight ending the due day, or later with more time / a safeword hold; null without a deadline.
    cross join lateral (select bm_private.occurrence_deadline(o.due_at, o.deadline_shift, h.deadline_enabled, h.timezone) deadline) d
    cross join lateral (select case
        when o.review_status = 'pending' or o.state = 'penance_submitted' then 'awaiting_review'
        when o.state in ('approved_done','penance_approved','skipped') then 'completed'
        when o.state = 'approved_not_completed' or o.state = 'penance_active' then 'penance'
        when d.deadline is not null and not paused and d.deadline < now() then 'overdue'
        when (o.due_at at time zone z.tz)::date = (now() at time zone z.tz)::date then 'today'
        when (o.due_at at time zone z.tz)::date > (now() at time zone z.tz)::date then 'upcoming'
        else 'today' end bucket) b
    where o.relationship_id = rid and h.active
      and case scope when 'mine' then o.assigned_to = me when 'given' then bm_private.task_giver(h) = me
        when 'hers' then o.assigned_to = bm_private.member_with_role(rid, 'wife') else o.assigned_to = bm_private.member_with_role(rid, 'husband') end
      and (filter = 'all' or b.bucket = filter or (filter = 'today' and b.bucket in ('today','penance')))
      -- Keep the menus readable: completed days from the last 60 days, upcoming within 14.
      and not (b.bucket = 'completed' and coalesce(o.reviewed_at, o.completed_at, o.due_at) < now() - interval '60 days')
      and not (b.bucket = 'upcoming' and o.due_at > now() + interval '14 days')
  ) s), '[]'::jsonb);
end $function$;

create or replace function public.bm_obedience_record()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare rid uuid; wife uuid; husband uuid; streak int := 0; r record;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  wife := bm_private.member_with_role(rid, 'wife'); husband := bm_private.member_with_role(rid, 'husband');
  -- Her streak: demands he set, newest first, counted until the first one not done as told.
  for r in select o.state, o.outcome from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id
           where o.relationship_id = rid and o.assigned_to = wife and h.created_by = husband
             and o.state in ('approved_done','approved_not_completed','penance_active','penance_submitted','penance_approved')
           order by coalesce(o.reviewed_at, o.completed_at) desc loop
    exit when r.state <> 'approved_done';
    streak := streak + 1;
  end loop;
  return jsonb_build_object(
    'demands_done', (select count(*) from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id
      where o.relationship_id = rid and o.assigned_to = wife and h.created_by = husband and o.state = 'approved_done'),
    -- On time = done by midnight of its due day (or the later time he granted).
    'demands_done_on_time', (select count(*) from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id
      where o.relationship_id = rid and o.assigned_to = wife and h.created_by = husband and o.state = 'approved_done'
        and (not h.deadline_enabled or o.completed_at <= bm_private.occurrence_deadline(o.due_at, o.deadline_shift, true, h.timezone))),
    'demands_not_completed', (select count(*) from public.bm_habit_occurrences o where o.relationship_id = rid and o.assigned_to = wife
      and o.outcome = 'not_completed' and o.state <> 'submitted'),
    'penances_served', (select count(*) from public.bm_punishments p where p.relationship_id = rid and p.assigned_to = wife
      and exists(select 1 from public.bm_penance_reviews v where v.punishment_id = p.id and v.verdict = 'accepted')),
    'penances_forgiven', (select count(*) from public.bm_punishments p where p.relationship_id = rid and p.cleared_at is not null),
    'current_streak', streak);
end $function$;

create or replace function public.bm_safeword(active boolean, note text default ''::text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare rid uuid; p public.bm_safeword_pauses; held interval; partner uuid;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if bm_private.engine_of(rid) <> 2 then raise exception 'Your couple is still on the current Scott.AI.' using errcode = '22023'; end if;
  partner := bm_private.partner_of(rid, auth.uid());
  select * into p from public.bm_safeword_pauses x where x.relationship_id = rid and x.ended_at is null;
  if active then
    if found then return jsonb_build_object('paused', true, 'since', p.started_at); end if;
    insert into public.bm_safeword_pauses(relationship_id, started_by, note) values (rid, auth.uid(), left(coalesce(btrim(bm_safeword.note), ''), 300)) returning * into p;
    perform bm_private.emit(rid, 'safeword_pause', 'relationship', p.id);
    perform bm_private.notify_upsert(rid, partner, 'safeword_pause', 'relationship', p.id, 'Safeword: everything is paused',
      'Deadlines and penance are on hold. Check in with your partner.');
    return jsonb_build_object('paused', true, 'since', p.started_at);
  end if;
  if not found then return jsonb_build_object('paused', false); end if;
  -- Only the partner who called it lifts it.
  if p.started_by is distinct from auth.uid() then raise exception 'Only the one who called the safeword can lift it.' using errcode = '42501'; end if;
  update public.bm_safeword_pauses set ended_at = now() where id = p.id returning * into p;
  held := p.ended_at - p.started_at;
  -- Every deadline still running when the pause began gets the paused time back.
  update public.bm_habit_occurrences o set deadline_shift = o.deadline_shift + held
    from public.bm_habits h
    where h.id = o.habit_id and o.relationship_id = rid and o.state in ('open','submitted')
      and bm_private.occurrence_deadline(o.due_at, o.deadline_shift, true, h.timezone) > p.started_at;
  perform set_config('bm.syncing', 'on', true);
  update public.bm_punishments x set due_at = x.due_at + held
    where x.relationship_id = rid and x.active and x.due_at > p.started_at
      and not exists(select 1 from public.bm_punishment_completions c where c.punishment_id = x.id);
  perform set_config('bm.syncing', 'off', true);
  perform bm_private.emit(rid, 'safeword_lifted', 'relationship', p.id, jsonb_build_object('minutes', round(extract(epoch from held) / 60)));
  return jsonb_build_object('paused', false, 'held_minutes', round(extract(epoch from held) / 60));
end $function$;

create or replace function public.bm_petition_decide(petition_id uuid, verdict text, note text default ''::text)
returns public.bm_petitions language plpgsql security definer set search_path to '' as $function$
declare p public.bm_petitions; rid uuid; his text; r public.bm_rewards; pu public.bm_punishments; bal bigint; gift integer; msg text; granted boolean;
begin
  select relationship_id into rid from public.bm_petitions where id = petition_id;
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'husband');
  select * into p from public.bm_petitions where id = petition_id for update;
  if p.status <> 'pending' then return p; end if;
  if length(coalesce(bm_petition_decide.note, '')) > 600 then raise exception 'Keep it under 600 characters.' using errcode = '22023'; end if;
  his := bm_private.his_title(rid);
  if p.kind in ('skip','move_deadline') and verdict not in ('grant','deny')
     or p.kind = 'mercy' and verdict not in ('clear','reduce','stand')
     or p.kind = 'reward' and verdict not in ('gift','lower_price','deny') then
    raise exception 'Choose your verdict.' using errcode = '22023';
  end if;
  granted := verdict not in ('deny','stand');
  if p.kind = 'skip' and granted then
    update public.bm_habit_occurrences set state = 'skipped' where id = p.occurrence_id and state = 'open';
    msg := his || ' granted it: you may skip this one';
  elsif p.kind = 'move_deadline' and granted then
    -- More time only ever adds time: a requested time before the midnight it already runs to changes nothing.
    update public.bm_habit_occurrences o set deadline_shift = p.requested_due - o.due_at
      from public.bm_habits h
      where h.id = o.habit_id and o.id = p.occurrence_id
        and p.requested_due > bm_private.occurrence_deadline(o.due_at, o.deadline_shift, true, h.timezone);
    msg := his || case when found then ' granted more time' else ' agreed: it already runs until midnight' end;
  elsif p.kind = 'mercy' and verdict = 'clear' then
    perform set_config('bm.syncing', 'on', true);
    update public.bm_punishments set active = false, cleared_at = now() where id = p.punishment_id;
    perform set_config('bm.syncing', 'off', true);
    update public.bm_habit_occurrences set state = 'penance_approved' where penance_id = p.punishment_id;
    msg := his || ' showed mercy: your penance is cleared';
  elsif p.kind = 'mercy' and verdict = 'reduce' then
    select * into pu from public.bm_punishments where id = p.punishment_id;
    perform set_config('bm.syncing', 'on', true);
    update public.bm_punishments set tier = bm_private.gentler_tier(rid, coalesce(pu.tier, 'light')) where id = pu.id;
    perform set_config('bm.syncing', 'off', true);
    msg := his || ' softened your penance';
  elsif p.kind = 'reward' and verdict = 'gift' then
    select * into r from public.bm_rewards where id = p.reward_id;
    if r.currency = 'tokens' then
      bal := bm_private.token_balance(rid, p.author_id); gift := greatest(0, r.cost - bal)::integer;
      if gift > 0 then perform bm_private.token_post(rid, p.author_id, gift, 'adjustment', 'gift:' || p.id, auth.uid(), left('Gift for ' || r.title, 300), p.id); end if;
    else
      select coalesce(sum(l.amount), 0) into bal from public.bm_points_ledger l where l.relationship_id = rid and l.user_id = p.author_id;
      gift := greatest(0, r.cost - bal)::integer;
      if gift > 0 then perform bm_private.ledger_post(rid, p.author_id, gift, 'bonus', 'gift:' || p.id, auth.uid(), null, null, left('Gift for ' || r.title, 300), p.id); end if;
    end if;
    msg := his || ' gifted you the rest for ' || r.title;
  elsif p.kind = 'reward' and verdict = 'lower_price' then
    select * into r from public.bm_rewards where id = p.reward_id;
    bal := case r.currency when 'tokens' then bm_private.token_balance(rid, p.author_id)
      else (select coalesce(sum(l.amount), 0) from public.bm_points_ledger l where l.relationship_id = rid and l.user_id = p.author_id) end;
    perform set_config('bm.syncing', 'on', true);
    update public.bm_rewards set cost = greatest(1, least(r.cost, bal))::integer, updated_at = now() where id = r.id;
    perform set_config('bm.syncing', 'off', true);
    perform bm_private.emit(rid, 'reward_price_lowered', 'reward', r.id, jsonb_build_object('from', r.cost, 'to', greatest(1, least(r.cost, bal))));
    msg := his || ' lowered the price of ' || r.title;
  else
    msg := case p.kind when 'mercy' then his || ' let your penance stand' else his || ' denied it' end;
  end if;
  update public.bm_petitions set status = case when granted then 'granted' else 'denied' end, verdict = bm_petition_decide.verdict,
    verdict_note = coalesce(btrim(bm_petition_decide.note), ''), decided_by = auth.uid(), decided_at = now() where id = p.id returning * into p;
  perform bm_private.emit(rid, 'petition_decided', 'petition', p.id, jsonb_build_object('kind', p.kind, 'verdict', verdict));
  perform bm_private.notify_upsert(rid, p.author_id, 'petition_verdict', 'petition', p.id, msg, coalesce(btrim(bm_petition_decide.note), ''));
  update public.bm_notifications set read_at = coalesce(read_at, now()) where user_id = auth.uid() and kind = 'petition' and item_id = p.id;
  return p;
end $function$;
