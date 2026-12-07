-- Rebuild Part B Phase 3 (Good Girl: demands and penance on one page) and the cross-cutting Dom/sub flow it needs.
--
-- Demands (switched couples; a demand is a task he sets for her):
--   * She reports with exactly two answers: "Done As I Was Told" (bm_demand_report outcome 'done') or "Not Completed"
--     ('not_completed'). Either goes to his Needs Approval queue; nothing completes on her tap alone.
--   * He judges with bm_demand_review:
--       - approves Done → points land once, the demand completes, its penance stays unused;
--       - approves Not Completed → the demand leaves her list and its attached penance becomes mandatory (a real
--         penance assigned to her), and the docking for its tier (Light/Firm/Severe from his calibration: 5/15/30 by
--         default) is applied once, in the ledger, at that moment (never below zero);
--       - rejects either → the demand goes back to her as still owed, unchanged, with no penance.
--   * The mandatory penance has one answer ("Done As I Was Told" = bm_complete_punishment, photo optional); its
--     completion goes to his queue; his verdict (bm_penance_reviews) closes it or sends it back.
--   * Approval belongs to whoever set it: his Favours tasks are approved only by her (engine rules, 20261022150000).
-- Dom/sub flow (cross-cutting rules 1–10):
--   * Petitions: she asks, he decides (skip a demand, move its deadline, beg mercy on a penance, ask for a reward she
--     can't afford). His verdict lands in her inbox in his voice. Mercy is decided once: clear, reduce or stand.
--   * Tonight's focus: his pinned note on her Lair and Good Girl page; only he sets, clears or marks it done.
--   * His levers in the flow: order her Today list, lock a reward (bm_rewards.locked), set her check-in questions.
--   * Obedience record: demands done on time, penances served, current streak (display only).
--   * Her frame is absolute: a safeword pause (started by her, ended by her) holds every deadline; when she ends it,
--     open demands and penances get the paused time back.
-- Couples on the current app are unaffected. Additive; replaced functions keep signatures and grants.
-- Rollback (new migration): drop the new tables/functions/triggers; restore bm_task_review and bm_needs_approval
-- (20261022150000) and bm_pet_status (20261022160000).

select bm_private.take_snapshot('before Part B Phase 3');

alter table public.bm_punishments
  add column if not exists tier text check (tier is null or length(tier) between 1 and 40),
  add column if not exists category text check (category is null or length(category) <= 60),
  add column if not exists source_occurrence uuid references public.bm_habit_occurrences(id),
  add column if not exists cleared_at timestamptz;

create index if not exists bm_punishments_source_occurrence_idx on public.bm_punishments(source_occurrence);

-- His title as she chose it (shown in his verdicts).
create function bm_private.his_title(rid uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select coalesce(nullif(btrim(p.desire_map->'answers'->>'title_husband_custom'), ''), p.husband_title)
    from public.bm_intimacy_profiles p where p.user_id = bm_private.member_with_role(rid, 'wife')), 'Husband')
$$;

-- His penance calibration: the deduction for a tier key (Light 5 / Firm 15 / Severe 30 unless he changed them).
create function bm_private.tier_deduction(rid uuid, tier text) returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (t->>'deduction')::numeric::integer from public.bm_house_settings s, jsonb_array_elements(case when jsonb_typeof(s.penance_tiers) = 'array' then s.penance_tiers else '[]' end) t
    where s.relationship_id = rid and s.author_id = bm_private.member_with_role(rid, 'husband') and t->>'key' = tier
      and jsonb_typeof(t->'deduction') = 'number'
    order by s.created_at limit 1),
    case tier when 'light' then 5 when 'firm' then 15 when 'severe' then 30 else 0 end)
$$;

-- The next gentler tier (for mercy "reduce"), or the same when already the gentlest.
create function bm_private.gentler_tier(rid uuid, tier text) returns text language sql stable security definer set search_path = '' as $$
  with tiers as (
    select t->>'key' k, ord from public.bm_house_settings s,
      jsonb_array_elements(case when jsonb_typeof(s.penance_tiers) = 'array' then s.penance_tiers else '[]' end) with ordinality x(t, ord)
    where s.relationship_id = rid and s.author_id = bm_private.member_with_role(rid, 'husband')
      and s.id = (select s2.id from public.bm_house_settings s2 where s2.relationship_id = rid
                  and s2.author_id = bm_private.member_with_role(rid, 'husband') order by s2.created_at limit 1)
    union all select * from (values ('light', 1::bigint), ('firm', 2), ('severe', 3)) d(k, ord)
      where not exists(select 1 from public.bm_house_settings s where s.relationship_id = rid and jsonb_typeof(s.penance_tiers) = 'array'
                       and jsonb_array_length(s.penance_tiers) > 0)
  )
  select coalesce((select t2.k from tiers t1 join tiers t2 on t2.ord = t1.ord - 1 where t1.k = tier), tier)
$$;

-- ---------------------------------------------------------------------------------------------
-- Safeword pause (her frame is absolute)
-- ---------------------------------------------------------------------------------------------
create table public.bm_safeword_pauses (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  started_by uuid references auth.users(id) on delete set null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  note text not null default '' check (length(note) <= 300)
);

create unique index bm_safeword_pauses_open on public.bm_safeword_pauses(relationship_id) where ended_at is null;

create index on public.bm_safeword_pauses(started_by);

create function bm_private.paused(rid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.bm_safeword_pauses p where p.relationship_id = rid and p.ended_at is null)
$$;

create function public.bm_safeword(active boolean, note text default '') returns jsonb language plpgsql security definer set search_path = '' as $$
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
  -- Every open deadline gets the paused time back.
  update public.bm_habit_occurrences o set deadline_shift = o.deadline_shift + held
    where o.relationship_id = rid and o.state in ('open','submitted') and o.due_at + o.deadline_shift > p.started_at;
  perform set_config('bm.syncing', 'on', true);
  update public.bm_punishments x set due_at = x.due_at + held
    where x.relationship_id = rid and x.active and x.due_at > p.started_at
      and not exists(select 1 from public.bm_punishment_completions c where c.punishment_id = x.id);
  perform set_config('bm.syncing', 'off', true);
  perform bm_private.emit(rid, 'safeword_lifted', 'relationship', p.id, jsonb_build_object('minutes', round(extract(epoch from held) / 60)));
  return jsonb_build_object('paused', false, 'held_minutes', round(extract(epoch from held) / 60));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Demands: report, judge, penance
-- ---------------------------------------------------------------------------------------------
create function public.bm_demand_report(occurrence_id uuid, outcome text) returns public.bm_habit_occurrences
language plpgsql security definer set search_path = '' as $$
declare o public.bm_habit_occurrences; h public.bm_habits; rid uuid;
begin
  if bm_demand_report.outcome is null or bm_demand_report.outcome not in ('done','not_completed') then
    raise exception 'Choose Done As I Was Told or Not Completed.' using errcode = '22023';
  end if;
  select relationship_id into rid from public.bm_habit_occurrences where id = occurrence_id;
  if bm_private.engine_of(rid) is distinct from 2 then raise exception 'Your couple is still on the current Scott.AI.' using errcode = '22023'; end if;
  if bm_demand_report.outcome = 'done' then return public.bm_task_submit(occurrence_id); end if;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode = '42501'; end if;
  select * into o from public.bm_habit_occurrences where id = occurrence_id for update;
  if o.assigned_to is distinct from auth.uid() then raise exception 'Not your assignment' using errcode = '42501'; end if;
  if o.state <> 'open' then return o; end if;
  select * into h from public.bm_habits where id = o.habit_id;
  if not h.active then raise exception 'Habit is inactive' using errcode = '22023'; end if;
  if (o.due_at at time zone h.timezone)::date > (now() at time zone h.timezone)::date then
    raise exception 'This occurrence is scheduled for a future day' using errcode = '22023';
  end if;
  update public.bm_habit_occurrences set outcome = 'not_completed', state = 'submitted', review_status = 'pending',
    completed_at = null, completed_by = null, reviewed_at = null, reviewed_by = null where id = o.id returning * into o;
  perform bm_private.emit(rid, 'demand_not_completed', 'habit', o.habit_id, jsonb_build_object('title', h.title, 'occurrence_id', o.id));
  perform bm_private.notify_upsert(rid, bm_private.task_giver(h), 'review_requested', 'habit', o.id, 'Review: ' || h.title,
    'She says she didn''t do it. Your verdict?');
  return o;
end $$;

-- Generic reviews refuse a Not Completed report: that verdict brings a penance (from 20261022150000).
create or replace function public.bm_task_review(occurrence_id uuid, approve boolean, feedback text) returns public.bm_habit_occurrences
language plpgsql security definer set search_path='' as $$
declare o public.bm_habit_occurrences; rid uuid; h public.bm_habits; note text:=trim(feedback);
begin
  select relationship_id into rid from public.bm_habit_occurrences where id=occurrence_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  select * into h from public.bm_habits where id=(select habit_id from public.bm_habit_occurrences where id=occurrence_id);
  if bm_private.task_giver(h) is distinct from auth.uid() then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  if approve is null then raise exception 'Choose approve or send back' using errcode='22023'; end if;
  if note is null or length(note) not between 1 and 2000 then raise exception 'Feedback is required' using errcode='22023'; end if;
  select * into o from public.bm_habit_occurrences where id=occurrence_id for update;
  if o.outcome = 'not_completed' then raise exception 'She said Not Completed: give your verdict on the demand.' using errcode='22023'; end if;
  if approve and o.review_status='approved' then return o; end if;
  if o.review_status is distinct from 'pending' then raise exception 'Nothing to review' using errcode='22023'; end if;
  if approve then
    update public.bm_habit_occurrences set review_status='approved',review_feedback=note,reviewed_at=now(),reviewed_by=auth.uid()
      where id=o.id returning * into o;
    perform bm_private.ledger_post(rid,o.completed_by,o.points,'habit_completed','award:'||o.id,auth.uid(),o.id);
    perform bm_private.emit(rid,'habit_completed','habit',o.habit_id,jsonb_build_object('title',h.title,'occurrence_id',o.id,'points',o.points));
    perform bm_private.emit(rid,'points_earned','points',o.id,jsonb_build_object('amount',o.points,'habit_id',o.habit_id));
    perform bm_private.emit(rid,'habit_approved','habit',o.habit_id,jsonb_build_object('title',h.title,'feedback',note));
    perform bm_private.notify_upsert(rid,o.completed_by,'review_result','habit',o.id,'Approved: '||h.title||' (+'||o.points||' points)',note);
  else
    update public.bm_habit_occurrences set review_status='returned',review_feedback=note,reviewed_at=now(),reviewed_by=auth.uid(),
      completed_at=null,completed_by=null where id=o.id returning * into o;
    perform bm_private.emit(rid,'habit_returned','habit',o.habit_id,jsonb_build_object('title',h.title,'feedback',note));
    perform bm_private.notify_upsert(rid,o.assigned_to,'review_result','habit',o.id,'Sent back: '||h.title,note);
  end if;
  update public.bm_notifications set read_at=coalesce(read_at,now())
    where user_id=auth.uid() and kind='review_requested' and item_type='habit' and item_id=o.id;
  return o;
end $$;

-- His verdict on a demand report. penance {title, instructions, tier} is needed only for a Not Completed demand that
-- was set before penances were attached.
create function public.bm_demand_review(occurrence_id uuid, approve boolean, feedback text default null, penance jsonb default null)
returns public.bm_habit_occurrences language plpgsql security definer set search_path = '' as $$
declare o public.bm_habit_occurrences; h public.bm_habits; rid uuid; note text := nullif(btrim(coalesce(feedback, '')), '');
  ptitle text; pinstr text; ptier text; pid uuid; dock integer; bal bigint; his text;
begin
  select relationship_id into rid from public.bm_habit_occurrences where id = occurrence_id;
  if bm_private.engine_of(rid) is distinct from 2 then raise exception 'Your couple is still on the current Scott.AI.' using errcode = '22023'; end if;
  his := bm_private.his_title(rid);
  select * into o from public.bm_habit_occurrences where id = occurrence_id;
  if o.outcome is distinct from 'not_completed' then
    o := public.bm_task_review(occurrence_id, approve, coalesce(note, case when approve then 'Done as you were told.' else 'Not good enough. Again.' end));
    return o;
  end if;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode = '42501'; end if;
  select * into h from public.bm_habits where id = o.habit_id;
  if bm_private.task_giver(h) is distinct from auth.uid() then raise exception 'Not authorized for this relationship action' using errcode = '42501'; end if;
  if approve is null then raise exception 'Choose Approve or Deny.' using errcode = '22023'; end if;
  if note is not null and length(note) > 2000 then raise exception 'Keep it under 2000 characters.' using errcode = '22023'; end if;
  select * into o from public.bm_habit_occurrences where id = occurrence_id for update;
  if o.state in ('approved_not_completed','penance_active','penance_submitted','penance_approved') and approve then return o; end if;
  if o.state <> 'submitted' then raise exception 'Nothing to review' using errcode = '22023'; end if;
  if not approve then
    -- Rejected: the demand is still owed, unchanged, and no penance follows.
    update public.bm_habit_occurrences set outcome = null, state = 'open', review_status = 'returned', review_feedback = coalesce(note, ''),
      reviewed_at = now(), reviewed_by = auth.uid() where id = o.id returning * into o;
    perform bm_private.emit(rid, 'demand_rejected', 'habit', o.habit_id, jsonb_build_object('title', h.title, 'occurrence_id', o.id));
    perform bm_private.notify_upsert(rid, o.assigned_to, 'review_result', 'habit', o.id, his || ' denied it: ' || h.title || ' is still owed', coalesce(note, ''));
  else
    ptitle := coalesce(nullif(btrim(penance->>'title'), ''), h.penance_title);
    pinstr := coalesce(penance->>'instructions', h.penance_instructions, '');
    ptier := coalesce(nullif(btrim(penance->>'tier'), ''), h.penance_tier, 'light');
    if ptitle is null then raise exception 'Choose the penance she serves for this one.' using errcode = '22023'; end if;
    if length(ptitle) > 160 or length(pinstr) > 10000 or length(ptier) > 40 then raise exception 'That penance is too long.' using errcode = '22023'; end if;
    -- The penance becomes mandatory: a real penance assigned to her.
    insert into public.bm_punishments(relationship_id, title, description, assigned_to, created_by, active, due_at, tier, source_occurrence)
    values (rid, ptitle, pinstr, o.assigned_to, auth.uid(), true, now(), ptier, o.id) returning id into pid;
    update public.bm_habit_occurrences set state = 'penance_active', penance_id = pid, review_status = 'returned', review_feedback = coalesce(note, ''),
      reviewed_at = now(), reviewed_by = auth.uid() where id = o.id returning * into o;
    -- Docking for the tier, once, at this moment, never below zero.
    dock := bm_private.tier_deduction(rid, ptier);
    select coalesce(sum(l.amount), 0) into bal from public.bm_points_ledger l where l.relationship_id = rid and l.user_id = o.assigned_to;
    dock := least(dock, greatest(bal, 0)::integer);
    if dock > 0 then
      perform bm_private.ledger_post(rid, o.assigned_to, -dock, 'penance_deduction', 'penance:' || pid, auth.uid(), null, null, left('Not completed: ' || h.title, 300), pid);
    end if;
    perform bm_private.emit(rid, 'demand_failed', 'habit', o.habit_id, jsonb_build_object('title', h.title, 'occurrence_id', o.id, 'penance_id', pid, 'docked', dock));
    perform bm_private.notify_upsert(rid, o.assigned_to, 'review_result', 'habit', o.id, his || ' approved: penance is now owed',
      ptitle || case when dock > 0 then ' · −' || dock || ' points' else '' end);
  end if;
  update public.bm_notifications set read_at = coalesce(read_at, now())
    where user_id = auth.uid() and kind = 'review_requested' and item_type = 'habit' and item_id = o.id;
  return o;
end $$;

-- The penance's progress shows on its demand.
create function bm_private.penance_progress() returns trigger language plpgsql security definer set search_path = '' as $$
declare pid uuid := coalesce(new.punishment_id, null); verdict text;
begin
  if tg_table_name = 'bm_penance_reviews' then
    verdict := new.verdict;
    update public.bm_habit_occurrences set state = case verdict when 'accepted' then 'penance_approved' else 'penance_active' end
      where penance_id = pid and state in ('penance_active','penance_submitted');
  else
    update public.bm_habit_occurrences set state = 'penance_submitted' where penance_id = pid and state = 'penance_active';
  end if;
  return null;
end $$;

create trigger bm_penance_progress after insert on public.bm_punishment_completions for each row execute function bm_private.penance_progress();

create trigger bm_penance_progress after insert on public.bm_penance_submissions for each row execute function bm_private.penance_progress();

create trigger bm_penance_progress after insert on public.bm_penance_reviews for each row execute function bm_private.penance_progress();

-- ---------------------------------------------------------------------------------------------
-- Petitions: she asks, he decides
-- ---------------------------------------------------------------------------------------------
create table public.bm_petitions (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('skip','move_deadline','mercy','reward')),
  occurrence_id uuid references public.bm_habit_occurrences(id),
  punishment_id uuid references public.bm_punishments(id),
  reward_id uuid references public.bm_rewards(id),
  requested_due timestamptz,
  note text not null default '' check (length(note) <= 600),
  status text not null default 'pending' check (status in ('pending','granted','denied')),
  verdict text check (verdict in ('grant','deny','clear','reduce','stand','gift','lower_price')),
  verdict_note text not null default '' check (length(verdict_note) <= 600),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind in ('skip','move_deadline') and occurrence_id is not null) or (kind = 'mercy' and punishment_id is not null)
         or (kind = 'reward' and reward_id is not null))
);

create unique index bm_petitions_one_open on public.bm_petitions(coalesce(occurrence_id, punishment_id, reward_id), kind) where status = 'pending';

-- Mercy is begged once per penance; his pick is final.
create unique index bm_petitions_mercy_once on public.bm_petitions(punishment_id) where kind = 'mercy';

create index on public.bm_petitions(relationship_id, created_at desc);

create index on public.bm_petitions(author_id);

create index on public.bm_petitions(decided_by);

create index on public.bm_petitions(occurrence_id);

create index on public.bm_petitions(reward_id);

create function public.bm_petition_ask(kind text, target uuid, note text default '', requested_due timestamptz default null)
returns public.bm_petitions language plpgsql security definer set search_path = '' as $$
declare rid uuid; p public.bm_petitions; o public.bm_habit_occurrences; pu public.bm_punishments; r public.bm_rewards; bal bigint; ttl text;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'wife');
  if bm_private.engine_of(rid) <> 2 then raise exception 'Your couple is still on the current Scott.AI.' using errcode = '22023'; end if;
  if length(coalesce(bm_petition_ask.note, '')) > 600 then raise exception 'Keep it under 600 characters.' using errcode = '22023'; end if;
  if kind in ('skip','move_deadline') then
    select * into o from public.bm_habit_occurrences x where x.id = target and x.relationship_id = rid and x.assigned_to = auth.uid();
    if not found or o.state <> 'open' then raise exception 'That demand isn''t open.' using errcode = '22023'; end if;
    if kind = 'move_deadline' and (requested_due is null or requested_due <= now()) then raise exception 'Ask for a time that''s still ahead.' using errcode = '22023'; end if;
    select h.title into ttl from public.bm_habits h where h.id = o.habit_id;
    insert into public.bm_petitions(relationship_id, author_id, kind, occurrence_id, requested_due, note)
    values (rid, auth.uid(), kind, target, case when kind = 'move_deadline' then requested_due end, coalesce(btrim(bm_petition_ask.note), '')) returning * into p;
  elsif kind = 'mercy' then
    select * into pu from public.bm_punishments x where x.id = target and x.relationship_id = rid and x.assigned_to = auth.uid() and x.active;
    if not found or exists(select 1 from public.bm_punishment_completions c where c.punishment_id = pu.id) then
      raise exception 'There''s no open penance to beg mercy for.' using errcode = '22023';
    end if;
    if exists(select 1 from public.bm_petitions x where x.punishment_id = pu.id and x.kind = 'mercy') then
      raise exception 'You already begged for this one. His word stands.' using errcode = '22023';
    end if;
    ttl := pu.title;
    insert into public.bm_petitions(relationship_id, author_id, kind, punishment_id, note) values (rid, auth.uid(), 'mercy', target, coalesce(btrim(bm_petition_ask.note), '')) returning * into p;
  elsif kind = 'reward' then
    select * into r from public.bm_rewards x where x.id = target and x.relationship_id = rid and x.assigned_to = auth.uid() and x.active;
    if not found then raise exception 'That reward is unavailable.' using errcode = '22023'; end if;
    bal := case r.currency when 'tokens' then bm_private.token_balance(rid, auth.uid())
      else (select coalesce(sum(l.amount), 0) from public.bm_points_ledger l where l.relationship_id = rid and l.user_id = auth.uid()) end;
    if bal >= r.cost then raise exception 'You can already afford it — claim it.' using errcode = '22023'; end if;
    ttl := r.title;
    insert into public.bm_petitions(relationship_id, author_id, kind, reward_id, note) values (rid, auth.uid(), 'reward', target, coalesce(btrim(bm_petition_ask.note), '')) returning * into p;
  else
    raise exception 'Choose what you are asking for.' using errcode = '22023';
  end if;
  perform bm_private.emit(rid, 'petition_asked', 'petition', p.id, jsonb_build_object('kind', kind, 'title', ttl));
  perform bm_private.notify_upsert(rid, bm_private.member_with_role(rid, 'husband'), 'petition', 'petition', p.id,
    case kind when 'skip' then 'She begs to skip: ' when 'move_deadline' then 'She asks for more time: ' when 'mercy' then 'She begs for mercy: '
      else 'She asks for a reward: ' end || left(coalesce(ttl, ''), 120), coalesce(btrim(bm_petition_ask.note), ''));
  return p;
exception when unique_violation then
  raise exception 'You already asked. Wait for his word.' using errcode = '22023';
end $$;

-- verdict: skip/move_deadline grant|deny · mercy clear|reduce|stand · reward gift|lower_price|deny
create function public.bm_petition_decide(petition_id uuid, verdict text, note text default '') returns public.bm_petitions
language plpgsql security definer set search_path = '' as $$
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
    update public.bm_habit_occurrences set deadline_shift = p.requested_due - due_at where id = p.occurrence_id;
    msg := his || ' granted more time';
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
end $$;

-- ---------------------------------------------------------------------------------------------
-- His levers in the flow: Tonight's focus, her Today order, her check-in questions
-- ---------------------------------------------------------------------------------------------
create table public.bm_focus (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  body text not null check (length(btrim(body)) between 1 and 300),
  set_by uuid references auth.users(id) on delete set null,
  set_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_how text check (ended_how in ('cleared','done'))
);

create unique index bm_focus_current on public.bm_focus(relationship_id) where ended_at is null;

create index on public.bm_focus(set_by);

create table public.bm_today_order (
  relationship_id uuid primary key references public.bm_relationships(id),
  item_ids uuid[] not null default '{}' check (cardinality(item_ids) <= 200),
  set_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create index on public.bm_today_order(set_by);

create table public.bm_check_in_questions (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  question text not null check (length(btrim(question)) between 1 and 200),
  sort smallint not null default 0,
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on public.bm_check_in_questions(relationship_id, sort);

create index on public.bm_check_in_questions(created_by);

create function public.bm_focus_set(body text) returns public.bm_focus language plpgsql security definer set search_path = '' as $$
declare rid uuid; f public.bm_focus;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'husband');
  if length(btrim(coalesce(body, ''))) not between 1 and 300 then raise exception 'Write her focus (up to 300 characters).' using errcode = '22023'; end if;
  update public.bm_focus set ended_at = now(), ended_how = 'cleared' where relationship_id = rid and ended_at is null;
  insert into public.bm_focus(relationship_id, body, set_by) values (rid, btrim(body), auth.uid()) returning * into f;
  perform bm_private.emit(rid, 'focus_set', 'focus', f.id, jsonb_build_object('body', f.body));
  perform bm_private.notify_upsert(rid, bm_private.member_with_role(rid, 'wife'), 'focus', 'focus', f.id,
    bm_private.his_title(rid) || ' set your focus for tonight', f.body);
  return f;
end $$;

create function public.bm_focus_end(done boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare rid uuid;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'husband');
  update public.bm_focus set ended_at = now(), ended_how = case when done then 'done' else 'cleared' end where relationship_id = rid and ended_at is null;
end $$;

create function public.bm_today_order_set(item_ids uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare rid uuid;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.require_role(rid, 'husband');
  if cardinality(coalesce(item_ids, '{}')) > 200 then raise exception 'Too many items' using errcode = '22023'; end if;
  insert into public.bm_today_order(relationship_id, item_ids, set_by) values (rid, coalesce(item_ids, '{}'), auth.uid())
  on conflict (relationship_id) do update set item_ids = excluded.item_ids, set_by = excluded.set_by, updated_at = now();
end $$;

create function public.bm_check_in_questions_set(questions text[]) returns void language plpgsql security definer set search_path = '' as $$
declare rid uuid; q text; i int := 0;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'husband');
  if cardinality(coalesce(questions, '{}')) > 20 then raise exception 'Up to 20 questions' using errcode = '22023'; end if;
  -- Earlier questions are kept (inactive) so past answers still read correctly.
  update public.bm_check_in_questions set active = false, updated_at = now() where relationship_id = rid and active;
  foreach q in array coalesce(questions, '{}') loop
    if length(btrim(q)) not between 1 and 200 then raise exception 'Each question up to 200 characters' using errcode = '22023'; end if;
    i := i + 1;
    insert into public.bm_check_in_questions(relationship_id, question, sort, created_by) values (rid, btrim(q), i, auth.uid());
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Obedience record and the flow status for Lair
-- ---------------------------------------------------------------------------------------------
create function public.bm_obedience_record() returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
    'demands_done_on_time', (select count(*) from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id
      where o.relationship_id = rid and o.assigned_to = wife and h.created_by = husband and o.state = 'approved_done'
        and (not h.deadline_enabled or o.completed_at <= o.due_at + o.deadline_shift)),
    'demands_not_completed', (select count(*) from public.bm_habit_occurrences o where o.relationship_id = rid and o.assigned_to = wife
      and o.outcome = 'not_completed' and o.state <> 'submitted'),
    'penances_served', (select count(*) from public.bm_punishments p where p.relationship_id = rid and p.assigned_to = wife
      and exists(select 1 from public.bm_penance_reviews v where v.punishment_id = p.id and v.verdict = 'accepted')),
    'penances_forgiven', (select count(*) from public.bm_punishments p where p.relationship_id = rid and p.cleared_at is not null),
    'current_streak', streak);
end $$;

create function public.bm_flow_status() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'paused', bm_private.paused(m.relationship_id),
    'pause', (select to_jsonb(p) from public.bm_safeword_pauses p where p.relationship_id = m.relationship_id and p.ended_at is null),
    'focus', (select to_jsonb(f) from public.bm_focus f where f.relationship_id = m.relationship_id and f.ended_at is null),
    'today_order', (select t.item_ids from public.bm_today_order t where t.relationship_id = m.relationship_id),
    'check_in_questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'question', q.question) order by q.sort), '[]')
      from public.bm_check_in_questions q where q.relationship_id = m.relationship_id and q.active),
    'his_title', bm_private.his_title(m.relationship_id))
  from public.bm_members m where m.user_id = auth.uid() and bm_private.role_in(m.relationship_id) is not null
$$;

-- Needs Approval (from 20261022150000) gains petitions and tells done from not-completed reports.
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
  end if;
  return out;
end $$;

-- A Not Completed report never feeds the pet: it isn't a completion (from 20261022160000, unchanged otherwise:
-- the pet only counts completed_at, which a Not Completed report leaves empty).

-- ---------------------------------------------------------------------------------------------
-- Privileges, RLS, realtime
-- ---------------------------------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['bm_safeword_pauses','bm_petitions','bm_focus','bm_today_order','bm_check_in_questions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy members_read on public.%I for select to authenticated using (bm_private.role_in(relationship_id) is not null)', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;

revoke all on function bm_private.his_title(uuid), bm_private.tier_deduction(uuid, text), bm_private.gentler_tier(uuid, text),
  bm_private.paused(uuid), bm_private.penance_progress() from public, anon, authenticated;

revoke all on function public.bm_safeword(boolean, text), public.bm_demand_report(uuid, text), public.bm_task_review(uuid, boolean, text),
  public.bm_demand_review(uuid, boolean, text, jsonb), public.bm_petition_ask(text, uuid, text, timestamptz), public.bm_petition_decide(uuid, text, text),
  public.bm_focus_set(text), public.bm_focus_end(boolean), public.bm_today_order_set(uuid[]), public.bm_check_in_questions_set(text[]),
  public.bm_obedience_record(), public.bm_flow_status(), public.bm_needs_approval() from public, anon, authenticated;

grant execute on function public.bm_safeword(boolean, text), public.bm_demand_report(uuid, text), public.bm_task_review(uuid, boolean, text),
  public.bm_demand_review(uuid, boolean, text, jsonb), public.bm_petition_ask(text, uuid, text, timestamptz), public.bm_petition_decide(uuid, text, text),
  public.bm_focus_set(text), public.bm_focus_end(boolean), public.bm_today_order_set(uuid[]), public.bm_check_in_questions_set(text[]),
  public.bm_obedience_record(), public.bm_flow_status(), public.bm_needs_approval() to authenticated;

notify pgrst, 'reload schema';
