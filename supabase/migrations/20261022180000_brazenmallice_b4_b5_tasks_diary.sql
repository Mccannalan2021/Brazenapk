-- Rebuild Part B Phase 4 (the Tasks page, was "Rewards") and Phase 5 (Diary becomes the writing home).
--
-- Phase 4: the server computes what each reward card and each task row may show, so status text always matches data:
--   * bm_rewards_status(): per reward, whether a claim is possible and why not (locked, pending delivery, limit
--     reached, not enough points/tokens), the pending claim, claims left under a limit, and the button text
--     ("Claim - 10 points", "Claim - 10 Pet Tokens" or "Limit 2"). A claimed reward is dead until delivered.
--   * bm_task_list(scope, filter): the My Task Menu lists with the Good Girl filters (all, today, overdue,
--     awaiting_review, upcoming, completed), honouring the deadline switch, granted extensions and a safeword pause.
-- Phase 5:
--   * Diary entries carry "What Is It?" (Reflection, Emotional Check In, Desire, Journal Response).
--   * bm_diary_save writes the day and its cycle details (multi-select period, symptoms, pain, ovulation) in one
--     transaction: one record, two doors, never two copies.
--   * Check-in history: every shared check-in is kept (bm_check_ins), from the current app (copied when her profile's
--     check-in changes) and the new one (bm_check_in_save, with answers to his questions). Each partner's latest
--     check-ins up to now are copied in. Check In opens blank in the app; the history keeps every earlier one.
--   * Raw Entries: bm_raw_entries(category, author_role) over every personal entry, with exactly the categories
--     Check In, Experiences, Fantasies, Calendar Days, Love Notes and All. Your Words entries (bm_entries) are listed
--     with the Diary's Calendar Days; nothing is moved or deleted.
-- Couples on the current app keep working; new writes are for switched couples. Additive.
-- Rollback (new migration): drop the new functions, triggers, bm_check_ins and the entry_type column.

select bm_private.take_snapshot('before Part B Phases 4-5');

-- ---------------------------------------------------------------------------------------------
-- Phase 4: the Tasks page
-- ---------------------------------------------------------------------------------------------
create function public.bm_rewards_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rid uuid; me uuid := auth.uid();
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x->>'title') from (
    select jsonb_build_object('reward_id', r.id, 'title', r.title, 'cost', r.cost, 'currency', r.currency, 'stream', r.stream,
      'active', r.active, 'locked', r.locked, 'assigned_to', r.assigned_to, 'giver', bm_private.reward_giver(r),
      'claims', cl.n, 'limit', r.availability_limit,
      'limit_left', case when r.availability_limit is null then null else greatest(0, r.availability_limit - cl.n) end,
      'pending_claim_id', cl.pending,
      'balance', bal.v,
      'claimable', r.active and not r.locked and cl.pending is null and r.assigned_to = me
        and (r.availability_limit is null or cl.n < r.availability_limit) and bal.v >= r.cost,
      'state', case when not r.active then 'archived' when cl.pending is not null then 'pending_delivery' when r.locked then 'locked'
        when r.availability_limit is not null and cl.n >= r.availability_limit then 'limit_reached'
        when bal.v < r.cost then 'saving_up' else 'available' end,
      'button', case when r.availability_limit is not null and cl.n < r.availability_limit and bal.v >= r.cost and cl.pending is null and not r.locked
          then 'Limit ' || (r.availability_limit - cl.n)
        else 'Claim - ' || r.cost || case r.currency when 'tokens' then ' Pet Tokens' else ' points' end end) x
    from public.bm_rewards r
    cross join lateral (select count(*)::int n,
      (select c.id from public.bm_reward_claims c where c.reward_id = r.id and c.status = 'claimed' order by c.claimed_at limit 1) pending
      from public.bm_reward_claims c where c.reward_id = r.id) cl
    cross join lateral (select case r.currency when 'tokens' then bm_private.token_balance(rid, r.assigned_to)
      else (select coalesce(sum(l.amount), 0) from public.bm_points_ledger l where l.relationship_id = rid and l.user_id = r.assigned_to) end v) bal
    where r.relationship_id = rid) s), '[]'::jsonb);
end $$;

-- scope: 'mine' (tasks set for me), 'given' (tasks I set), 'hers' / 'his' (by assignee role).
-- filter: all | today | overdue | awaiting_review | upcoming | completed
create function public.bm_task_list(scope text default 'mine', filter text default 'all') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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
      'due_at', o.due_at, 'deadline', case when h.deadline_enabled then o.due_at + o.deadline_shift end, 'deadline_enabled', h.deadline_enabled,
      'state', o.state, 'outcome', o.outcome, 'review_status', o.review_status, 'assigned_to', o.assigned_to, 'giver', bm_private.task_giver(h),
      'penance', case when h.penance_title is not null then jsonb_build_object('title', h.penance_title, 'instructions', h.penance_instructions, 'tier', h.penance_tier) end,
      'penance_id', o.penance_id, 'paused', paused, 'bucket', b.bucket) row_data, coalesce(o.due_at + o.deadline_shift, o.due_at) sort_at
    from public.bm_habit_occurrences o join public.bm_habits h on h.id = o.habit_id
    cross join lateral (select bm_private.member_tz(rid, o.assigned_to) tz) z
    cross join lateral (select case
        when o.review_status = 'pending' or o.state = 'penance_submitted' then 'awaiting_review'
        when o.state in ('approved_done','penance_approved','skipped') then 'completed'
        when o.state = 'approved_not_completed' or o.state = 'penance_active' then 'penance'
        when h.deadline_enabled and not paused and o.due_at + o.deadline_shift < now() then 'overdue'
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
end $$;

-- ---------------------------------------------------------------------------------------------
-- Phase 5: Diary entries
-- ---------------------------------------------------------------------------------------------
alter table public.bm_diary_days add column if not exists entry_type text
  check (entry_type in ('Reflection','Emotional Check In','Desire','Journal Response'));

-- Legacy single "My period" text, for screens and partners still reading it.
create function bm_private.period_label(mark text, flow text) returns text language sql immutable set search_path = '' as $$
  select case mark when 'started' then 'Period started' when 'ended' then 'Period ended' when 'none' then 'No period' else
    case flow when 'spotting' then 'Spotting' when 'light' then 'Light flow' when 'medium' then 'Medium flow' when 'heavy' then 'Heavy flow' else 'Not shared' end end
$$;

-- One save for the Add Entry sheet: the day (with What Is It?) and its cycle details together.
-- fields: entry_type, notes ("Today in a few words"), stress, loved, photo, positions, toys, acts, orgasm, liked, disliked
-- cycle: any bm_cycle_log field (period_mark, flow, symptoms[], pain, mucus, temperature, ovulation_test, test_photo, signs[], intimacy)
create function public.bm_diary_save(day date, fields jsonb, cycle jsonb default null) returns public.bm_diary_days
language plpgsql security definer set search_path = '' as $$
declare rid uuid; d public.bm_diary_days; k text; c public.bm_cycle_days;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if bm_private.engine_of(rid) <> 2 then raise exception 'Your couple is still on the current Scott.AI.' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(fields, '{}')) <> 'object' then raise exception 'Nothing to save' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(coalesce(fields, '{}')) loop
    if k not in ('entry_type','notes','stress','loved','photo','positions','toys','acts','orgasm','liked','disliked') then
      raise exception 'Unknown field %', k using errcode = '22023';
    end if;
  end loop;
  -- Cycle first, so the day's period text reflects it.
  if cycle is not null and jsonb_typeof(cycle) = 'object' and cycle <> '{}'::jsonb then
    c := public.bm_cycle_log(bm_diary_save.day, cycle, 'diary');
  else
    select * into c from public.bm_cycle_days x where x.relationship_id = rid and x.subject_id = auth.uid() and x.day = bm_diary_save.day;
  end if;
  select * into d from public.bm_diary_days x where x.relationship_id = rid and x.author_id = auth.uid() and x.day = bm_diary_save.day;
  if not found then
    insert into public.bm_diary_days(id, relationship_id, author_id, note_title, day, positions, toys, acts, orgasm, liked, disliked, notes,
      stress, loved, period, photo, entry_type)
    values (gen_random_uuid(), rid, auth.uid(), 'Calendar · ' || bm_diary_save.day, bm_diary_save.day,
      coalesce(fields->>'positions',''), coalesce(fields->>'toys',''), coalesce(fields->>'acts',''), coalesce(fields->>'orgasm',''),
      coalesce(fields->>'liked',''), coalesce(fields->>'disliked',''), coalesce(fields->>'notes',''),
      (fields->>'stress')::smallint, (fields->>'loved')::smallint, bm_private.period_label(c.period_mark, c.flow),
      nullif(fields->>'photo',''), fields->>'entry_type')
    returning * into d;
  else
    update public.bm_diary_days x set
      positions = coalesce(fields->>'positions', x.positions), toys = coalesce(fields->>'toys', x.toys), acts = coalesce(fields->>'acts', x.acts),
      orgasm = coalesce(fields->>'orgasm', x.orgasm), liked = coalesce(fields->>'liked', x.liked), disliked = coalesce(fields->>'disliked', x.disliked),
      notes = coalesce(fields->>'notes', x.notes),
      stress = case when fields ? 'stress' then (fields->>'stress')::smallint else x.stress end,
      loved = case when fields ? 'loved' then (fields->>'loved')::smallint else x.loved end,
      photo = case when fields ? 'photo' then nullif(fields->>'photo','') else x.photo end,
      entry_type = case when fields ? 'entry_type' then fields->>'entry_type' else x.entry_type end,
      period = bm_private.period_label(c.period_mark, c.flow)
    where x.id = d.id returning * into d;
  end if;
  return d;
exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
  raise exception 'Those diary details aren''t valid.' using errcode = '22023';
end $$;

-- ---------------------------------------------------------------------------------------------
-- Phase 5: Check-in history
-- ---------------------------------------------------------------------------------------------
create table public.bm_check_ins (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  mood text not null default '' check (length(mood) <= 40),
  wants text not null default '' check (length(wants) <= 600),
  feedback text not null default '' check (length(feedback) <= 600),
  happiness smallint check (happiness between 0 and 100),
  horniness smallint check (horniness between 1 and 10),
  photo text check (photo is null or length(photo) <= 300),
  answers jsonb not null default '[]'::jsonb check (jsonb_typeof(answers) = 'array' and pg_column_size(answers) <= 20000),
  shared_at timestamptz not null default now()
);

create index on public.bm_check_ins(relationship_id, shared_at desc);

create index on public.bm_check_ins(author_id, shared_at desc);

alter table public.bm_check_ins enable row level security;

revoke all on public.bm_check_ins from public, anon, authenticated;

grant select on public.bm_check_ins to authenticated;

create policy members_read on public.bm_check_ins for select to authenticated using (bm_private.role_in(relationship_id) is not null);

alter publication supabase_realtime add table public.bm_check_ins;

-- A check-in as stored on the profile (the current app's format) becomes one history row, once per share.
create function bm_private.check_in_capture(uid uuid, answers jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare rid uuid; pre text; ts text; t timestamptz;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = uid;
  if rid is null then return; end if;
  pre := 'check_in:' || rid || '/';
  ts := answers->>(pre || 'updated');
  if ts is null or not pg_input_is_valid(ts, 'timestamptz') then return; end if;
  t := ts::timestamptz;
  insert into public.bm_check_ins(id, relationship_id, author_id, mood, wants, feedback, happiness, horniness, photo, shared_at)
  values (md5(uid::text || '|' || t::text)::uuid, rid, uid, left(coalesce(answers->>(pre || 'mood'), ''), 40),
    left(coalesce(answers->>(pre || 'wants'), ''), 600), left(coalesce(answers->>(pre || 'feedback'), ''), 600),
    case when coalesce(answers->>(pre || 'happiness'), '') ~ '^\d{1,3}$' and (answers->>(pre || 'happiness'))::int <= 100 then (answers->>(pre || 'happiness'))::smallint end,
    case when coalesce(answers->>(pre || 'horniness'), '') ~ '^\d{1,2}$' and (answers->>(pre || 'horniness'))::int between 1 and 10 then (answers->>(pre || 'horniness'))::smallint end,
    case when left(coalesce(answers->>(pre || 'photo'), ''), 37) = rid::text || '/' then answers->>(pre || 'photo') end, t)
  on conflict (id) do nothing;
end $$;

create function bm_private.check_in_history() returns trigger language plpgsql security definer set search_path = '' as $$
declare rid uuid; k text;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = new.user_id;
  if rid is null then return null; end if;
  k := 'check_in:' || rid || '/updated';
  if tg_op = 'UPDATE' and (old.desire_map->'answers'->>k) is not distinct from (new.desire_map->'answers'->>k) then return null; end if;
  perform bm_private.check_in_capture(new.user_id, new.desire_map->'answers');
  return null;
exception when others then
  return null;  -- history must never block a profile save
end $$;

create trigger bm_check_in_history after insert or update of desire_map on public.bm_intimacy_profiles
  for each row execute function bm_private.check_in_history();

-- Everyone's latest check-in so far.
select bm_private.check_in_capture(p.user_id, p.desire_map->'answers') from public.bm_intimacy_profiles p
where exists(select 1 from public.bm_members m where m.user_id = p.user_id);

-- Switched couples: share a check-in (a blank form each time) with answers to his questions.
-- answers: [{question_id, answer}] for active bm_check_in_questions.
create function public.bm_check_in_save(mood text default '', wants text default '', feedback text default '', happiness integer default null,
  horniness integer default null, photo text default null, answers jsonb default '[]') returns public.bm_check_ins
language plpgsql security definer set search_path = '' as $$
declare rid uuid; role text; pre text; t timestamptz := clock_timestamp(); c public.bm_check_ins; a jsonb := '[]'; x jsonb; q public.bm_check_in_questions;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  role := bm_private.role_in(rid);
  if role is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if bm_private.engine_of(rid) <> 2 then raise exception 'Your couple is still on the current Scott.AI.' using errcode = '22023'; end if;
  if coalesce(mood, '') <> '' and mood not in ('Affectionate','Playful','Adventurous','Quiet','Tired','Need support','Need space') then
    raise exception 'Choose a mood.' using errcode = '22023';
  end if;
  if horniness is not null and horniness not between 1 and 10 then raise exception 'Horniness is 1 to 10.' using errcode = '22023'; end if;
  if happiness is not null and (role <> 'husband' or happiness not between 0 and 100) then raise exception 'Happiness is his, 0 to 100.' using errcode = '22023'; end if;
  if photo is not null and left(photo, 37) <> rid::text || '/' then raise exception 'Invalid photo.' using errcode = '22023'; end if;
  for x in select * from jsonb_array_elements(case when jsonb_typeof(answers) = 'array' then answers else '[]' end) loop
    select * into q from public.bm_check_in_questions y where y.id = bm_private.valid_uuid(x->>'question_id') and y.relationship_id = rid and y.active;
    if not found then raise exception 'That question is gone.' using errcode = '22023'; end if;
    if length(coalesce(x->>'answer', '')) > 600 then raise exception 'Keep each answer under 600 characters.' using errcode = '22023'; end if;
    a := a || jsonb_build_array(jsonb_build_object('question_id', q.id, 'question', q.question, 'answer', coalesce(x->>'answer', '')));
  end loop;
  -- The profile keeps the latest (Scott and the current screens read it); the trigger records it in the history.
  pre := 'check_in:' || rid || '/';
  perform public.bm_desire_patch(jsonb_build_object('answers', jsonb_build_object(
    pre || 'mood', coalesce(mood, ''), pre || 'wants', left(coalesce(wants, ''), 600), pre || 'feedback', left(coalesce(feedback, ''), 600),
    pre || 'happiness', case when role = 'husband' and happiness is not null then happiness::text end,
    pre || 'horniness', horniness::text, pre || 'photo', photo, pre || 'updated', t::text)));
  update public.bm_check_ins set answers = a where id = md5(auth.uid()::text || '|' || t::text)::uuid returning * into c;
  if not found then raise exception 'Your check-in wasn''t recorded. Try again.' using errcode = '22023'; end if;
  perform bm_private.emit(rid, 'check_in_shared', 'check_in', c.id);
  return c;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Phase 5: Raw Entries
-- ---------------------------------------------------------------------------------------------
-- category: all | check_in | experiences | fantasies | calendar_days | love_notes ; author_role: null | husband | wife
create function public.bm_raw_entries(category text default 'all', author_role text default null, before timestamptz default null, max_rows integer default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rid uuid; lim int := least(greatest(coalesce(max_rows, 50), 1), 200);
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  if category not in ('all','check_in','experiences','fantasies','calendar_days','love_notes') or (author_role is not null and author_role not in ('husband','wife')) then
    raise exception 'Unknown filter' using errcode = '22023';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(e) order by e.at desc) from (
    select * from (
      select 'check_in' category, 'check_in' source, c.id, (select m.role from public.bm_members m where m.user_id = c.author_id and m.relationship_id = rid) author_role,
        'Check In' kind, '' title, concat_ws(' · ', nullif(c.mood, ''), case when c.horniness is not null then 'Horniness ' || c.horniness || '/10' end, nullif(c.wants, '')) preview, c.shared_at at
      from public.bm_check_ins c where c.relationship_id = rid
      union all
      select 'experiences', 'experience', x.id, (select m.role from public.bm_members m where m.user_id = x.author_id and m.relationship_id = rid),
        'Experience', x.note_title, x.notes, x.created_at from public.bm_experiences x where x.relationship_id = rid
      union all
      select 'experiences', 'experience_review', x.id, (select m.role from public.bm_members m where m.user_id = x.author_id and m.relationship_id = rid),
        'Experience feedback', coalesce((select e.note_title from public.bm_experiences e where e.id = x.entry_id), ''), concat_ws(' · ', nullif(x.feeling, ''), nullif(x.notes, '')), x.created_at
      from public.bm_experience_reviews x where x.relationship_id = rid
      union all
      select 'fantasies', 'fantasy', j.id, j.author_role, 'Fantasy', j.title, j.body, j.created_at from public.bm_journal_entries j where j.relationship_id = rid
      union all
      select 'fantasies', 'recap', j.id, j.author_role, 'Recap', j.title, j.story, j.created_at from public.bm_journal_recaps j where j.relationship_id = rid
      union all
      select 'fantasies', 'fantasy_note', j.id, j.author_role, 'Fantasy note', '', j.body, j.created_at from public.bm_journal_notes j where j.relationship_id = rid
      union all
      select 'calendar_days', 'diary_day', d.id, (select m.role from public.bm_members m where m.user_id = d.author_id and m.relationship_id = rid),
        coalesce(d.entry_type, 'Calendar day'), d.day::text, concat_ws(' · ', nullif(d.notes, ''), nullif(d.period, 'Not shared')), d.created_at
      from public.bm_diary_days d where d.relationship_id = rid
      union all
      select 'calendar_days', 'words', w.id, (select m.role from public.bm_members m where m.user_id = w.author_id and m.relationship_id = rid),
        w.category, '', w.text, w.created_at from public.bm_entries w where w.relationship_id = rid
      union all
      select 'love_notes', 'love_note', n.id, (select m.role from public.bm_members m where m.user_id = n.author_id and m.relationship_id = rid),
        'Love note', n.title, n.body, n.created_at from public.bm_love_notes n where n.relationship_id = rid
    ) u
    where (bm_raw_entries.category = 'all' or u.category = bm_raw_entries.category)
      and (bm_raw_entries.author_role is null or u.author_role = bm_raw_entries.author_role)
      and (bm_raw_entries.before is null or u.at < bm_raw_entries.before)
    order by u.at desc limit lim
  ) e), '[]'::jsonb);
end $$;

revoke all on function bm_private.period_label(text, text), bm_private.check_in_capture(uuid, jsonb), bm_private.check_in_history()
  from public, anon, authenticated;

revoke all on function public.bm_rewards_status(), public.bm_task_list(text, text), public.bm_diary_save(date, jsonb, jsonb),
  public.bm_check_in_save(text, text, text, integer, integer, text, jsonb), public.bm_raw_entries(text, text, timestamptz, integer)
  from public, anon, authenticated;

grant execute on function public.bm_rewards_status(), public.bm_task_list(text, text), public.bm_diary_save(date, jsonb, jsonb),
  public.bm_check_in_save(text, text, text, integer, integer, text, jsonb), public.bm_raw_entries(text, text, timestamptz, integer)
  to authenticated;

notify pgrst, 'reload schema';
