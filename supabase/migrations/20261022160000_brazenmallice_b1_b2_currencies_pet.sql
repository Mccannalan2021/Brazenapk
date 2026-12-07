-- Rebuild Part B Phases 1–2: the data model additions and the two currencies.
--
-- Phase 1 (data model):
--   1) Pet Tokens: her own currency with its own append-only, idempotent ledger (bm_pet_token_ledger).
--   2) Paw coins become Pet Tokens 1:1 when a couple switches (her paw-coin balance is credited as tokens, once).
--   3) Demands carry ONE attached penance (title, instructions, tier) and every occurrence has a state:
--      open → submitted → approved_done / approved_not_completed → penance_active → penance_submitted → penance_approved
--      (the flow itself arrives with Phase 3; existing rows start in the state their review status implies).
--   4) Optional deadline: bm_habits.deadline_enabled (existing tasks keep their deadlines: true).
--   5) Cycle records: bm_cycle_days (period flow and marks, symptoms, pain, ovulation signs, temperature, tests) with
--      full edit history. Diary days with a period value write the same record ("one record, two doors"); existing
--      diary period values are copied in.
--   6) BDSM library tables, seeded from the app's built-in idea catalogue (666 ideas) and glossary (277 terms).
--   7) Developer flag: only the husband's account can hold it; the server checks it.
-- Phase 2 (two currencies and the pet):
--   * Switched couples' locked reminders pay Pet Tokens, not points (history stays as it is). His approval sets a
--     token value; reminders approved before the switch keep their value 1:1.
--   * Pet things cost Pet Tokens only: wardrobe items and pet-care rewards. Tokens buy nothing else; points buy no
--     pet thing. Paw-coin conversion is retired for switched couples.
--   * Pet logic settings (drain, missed-reminder penalty, zero state, rescue) live in the database, editable by the
--     husband with the Developer box on; defaults are today's behaviour. bm_pet_status() computes the pet on the
--     server so every device agrees.
-- Couples on the current app are unaffected: the switch (bm_engine_upgrade) gains a Part B step.
-- Additive; replaced functions keep signatures and grants. Rollback (new migration): drop the new tables, columns,
-- triggers and functions; restore bm_reward_claim, bm_balances, bm_engine_upgrade (20261022150000),
-- bm_pet_convert (20261022150000), paw_coins and reminder_award_v2 (20261022140000).

select bm_private.take_snapshot('before Part B Phases 1-2');

-- ---------------------------------------------------------------------------------------------
-- 7) Developer flag (husband only, server-checked)
-- ---------------------------------------------------------------------------------------------
create table public.bm_developer_flags (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.bm_developer_flags enable row level security;

revoke all on public.bm_developer_flags from public, anon, authenticated;

grant select on public.bm_developer_flags to authenticated;

create policy own_or_partner_read on public.bm_developer_flags for select to authenticated
  using (user_id = (select auth.uid()) or bm_private.is_partner(user_id::text));

create function bm_private.is_developer(uid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select f.enabled from public.bm_developer_flags f where f.user_id = uid), false)
    and exists(select 1 from public.bm_members m where m.user_id = uid and m.role = 'husband')
$$;

create function public.bm_set_developer(enabled boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare rid uuid;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.require_role(rid, 'husband');
  if bm_set_developer.enabled is null then raise exception 'Choose on or off' using errcode = '22023'; end if;
  insert into public.bm_developer_flags(user_id, enabled) values (auth.uid(), bm_set_developer.enabled)
  on conflict (user_id) do update set enabled = excluded.enabled, updated_at = now();
  perform bm_private.emit(rid, case when bm_set_developer.enabled then 'developer_on' else 'developer_off' end, 'relationship', rid);
  return jsonb_build_object('developer', bm_set_developer.enabled);
end $$;

-- ---------------------------------------------------------------------------------------------
-- 1) Pet Tokens
-- ---------------------------------------------------------------------------------------------
create table public.bm_pet_token_ledger (
  id bigint generated always as identity primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  user_id uuid references auth.users(id) on delete set null,
  amount integer not null check (amount <> 0),
  reason text not null check (reason in ('reminder','paw_coins','pet_purchase','pet_reward','adjustment')),
  note text check (note is null or length(note) <= 300),
  idempotency_key text not null check (length(idempotency_key) between 3 and 120),
  authorized_by uuid references auth.users(id) on delete set null,
  source_ref uuid,
  created_at timestamptz not null default now(),
  unique (relationship_id, idempotency_key)
);

create index on public.bm_pet_token_ledger(relationship_id, user_id);

create index on public.bm_pet_token_ledger(user_id);

create index on public.bm_pet_token_ledger(authorized_by);

alter table public.bm_pet_token_ledger enable row level security;

revoke all on public.bm_pet_token_ledger from public, anon, authenticated;

grant select on public.bm_pet_token_ledger to authenticated;

create policy members_read on public.bm_pet_token_ledger for select to authenticated
  using (bm_private.role_in(relationship_id) is not null);

-- Same permanence rule as the points ledger: only account deletion may blank the people.
create trigger bm_token_ledger_guard before update or delete on public.bm_pet_token_ledger
  for each row execute function bm_private.ledger_guard();

create function bm_private.token_post(rid uuid, member uuid, amount integer, reason text, key text, actor uuid,
  note text default null, source uuid default null)
returns public.bm_pet_token_ledger language plpgsql security definer set search_path = '' as $$
declare l public.bm_pet_token_ledger; bal bigint;
begin
  select * into l from public.bm_pet_token_ledger x where x.relationship_id = rid and x.idempotency_key = key;
  if found then
    if l.amount <> token_post.amount or l.user_id is distinct from member then raise exception 'Key already used' using errcode = '22023'; end if;
    return l;
  end if;
  if amount < 0 then
    select coalesce(sum(x.amount), 0) into bal from public.bm_pet_token_ledger x where x.relationship_id = rid and x.user_id = member;
    if bal + amount < 0 then raise exception 'Not enough Pet Tokens' using errcode = '22023'; end if;
  end if;
  insert into public.bm_pet_token_ledger(relationship_id, user_id, amount, reason, note, idempotency_key, authorized_by, source_ref)
  values (rid, member, amount, reason, note, key, actor, source) returning * into l;
  perform bm_private.emit(rid, case when amount > 0 then 'tokens_earned' else 'tokens_spent' end, 'pet_tokens', coalesce(source, rid),
    jsonb_build_object('amount', amount, 'reason', reason, 'note', note));
  return l;
end $$;

create function bm_private.token_balance(rid uuid, member uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(x.amount), 0) from public.bm_pet_token_ledger x where x.relationship_id = rid and x.user_id = member
$$;

-- His manual token lever: always ledger-logged with his reason.
create function public.bm_tokens_adjust(amount integer, note text, idempotency_key text) returns public.bm_pet_token_ledger
language plpgsql security definer set search_path = '' as $$
declare rid uuid; n text := nullif(btrim(coalesce(bm_tokens_adjust.note, '')), ''); l public.bm_pet_token_ledger; wife uuid;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'husband');
  if bm_private.engine_of(rid) <> 2 then raise exception 'Pet Tokens arrive with the new Scott.AI.' using errcode = '22023'; end if;
  if amount is null or amount = 0 or abs(amount) > 10000 then raise exception 'Choose an amount' using errcode = '22023'; end if;
  if n is null or length(n) > 300 then raise exception 'Say why (up to 300 characters)' using errcode = '22023'; end if;
  wife := bm_private.member_with_role(rid, 'wife');
  l := bm_private.token_post(rid, wife, amount, 'adjustment', 'adjust:' || coalesce(nullif(btrim(idempotency_key), ''), 'x'), auth.uid(), n);
  perform bm_private.notify(rid, wife, 'tokens_adjusted', 'pet_tokens', md5(rid::text || ':tokens:' || idempotency_key)::uuid,
    case when amount > 0 then 'He gave you ' || amount || ' Pet Tokens' else 'He took ' || -amount || ' Pet Tokens' end);
  return l;
end $$;

-- Both balances, plus her Pet Tokens, always ledger sums (from 20261022150000).
create or replace function public.bm_balances() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(m.role, jsonb_build_object('user_id', m.user_id,
    'points', (select coalesce(sum(l.amount), 0) from public.bm_points_ledger l where l.relationship_id = m.relationship_id and l.user_id = m.user_id),
    'pet_tokens', bm_private.token_balance(m.relationship_id, m.user_id)))
  from public.bm_members m where m.relationship_id = (select x.relationship_id from public.bm_members x where x.user_id = auth.uid())
    and bm_private.role_in(m.relationship_id) is not null
$$;

-- ---------------------------------------------------------------------------------------------
-- 3) + 4) Demands with an attached penance, occurrence states, optional deadline
-- ---------------------------------------------------------------------------------------------
alter table public.bm_habits
  add column if not exists deadline_enabled boolean not null default true,
  add column if not exists penance_title text check (penance_title is null or length(btrim(penance_title)) between 1 and 160),
  add column if not exists penance_instructions text not null default '' check (length(penance_instructions) <= 10000),
  add column if not exists penance_tier text check (penance_tier is null or length(penance_tier) between 1 and 40),
  add column if not exists library_entry_id uuid;

alter table public.bm_habit_occurrences
  add column if not exists outcome text check (outcome in ('done','not_completed')),
  add column if not exists state text not null default 'open' check (state in ('open','submitted','approved_done',
    'approved_not_completed','penance_active','penance_submitted','penance_approved','skipped')),
  add column if not exists penance_id uuid references public.bm_punishments(id),
  add column if not exists deadline_shift interval not null default interval '0';

create index if not exists bm_habit_occurrences_penance_id_idx on public.bm_habit_occurrences(penance_id);

-- Existing rows start where their review status already is.
update public.bm_habit_occurrences set state = case review_status when 'pending' then 'submitted' when 'approved' then 'approved_done' else 'open' end,
  outcome = case when review_status in ('pending','approved') then 'done' end
  where state = 'open' and review_status in ('pending','approved');

-- Keep the state in step with the review flow the current app uses.
create function bm_private.occurrence_state() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.state in ('open','submitted','approved_done') and new.outcome is distinct from 'not_completed' then
    new.state := case new.review_status when 'pending' then 'submitted' when 'approved' then 'approved_done' else 'open' end;
    new.outcome := case when new.review_status in ('pending','approved') then 'done' end;
  end if;
  return new;
end $$;

create trigger bm_occurrence_state before insert or update of review_status on public.bm_habit_occurrences
  for each row execute function bm_private.occurrence_state();

-- ---------------------------------------------------------------------------------------------
-- 5) Cycle records (one record per person per day, edit history kept)
-- ---------------------------------------------------------------------------------------------
create table public.bm_cycle_days (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  subject_id uuid references auth.users(id) on delete set null,
  day date not null,
  period_mark text check (period_mark in ('started','ended','none')),
  flow text check (flow in ('spotting','light','medium','heavy')),
  symptoms text[] not null default '{}' check (symptoms <@ array['cramps','back_pain','headache','bloating','tender_breasts',
    'fatigue','mood_swings','cravings','acne','nausea']::text[]),
  pain smallint check (pain between 0 and 10),
  mucus text check (mucus in ('dry','sticky','creamy','egg_white')),
  temperature numeric(4,2) check (temperature between 34 and 43),
  ovulation_test text check (ovulation_test in ('positive','negative')),
  test_photo text check (test_photo is null or length(test_photo) <= 300),
  signs text[] not null default '{}' check (signs <@ array['mittelschmerz','libido_up','tender_breasts','spotting']::text[]),
  intimacy boolean,
  notes text not null default '' check (length(notes) <= 2000),
  source text not null default 'family_planning' check (source in ('family_planning','diary','import')),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index bm_cycle_days_once on public.bm_cycle_days(relationship_id, subject_id, day) where subject_id is not null;

create index on public.bm_cycle_days(subject_id);

create index on public.bm_cycle_days(updated_by);

create table public.bm_cycle_day_history (
  id bigint generated always as identity primary key,
  cycle_day_id uuid not null references public.bm_cycle_days(id),
  relationship_id uuid not null references public.bm_relationships(id),
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now(),
  before jsonb,
  after jsonb not null
);

create index on public.bm_cycle_day_history(cycle_day_id, changed_at desc);

create index on public.bm_cycle_day_history(relationship_id);

create index on public.bm_cycle_day_history(changed_by);

alter table public.bm_cycle_days enable row level security;

alter table public.bm_cycle_day_history enable row level security;

revoke all on public.bm_cycle_days, public.bm_cycle_day_history from public, anon, authenticated;

grant select on public.bm_cycle_days, public.bm_cycle_day_history to authenticated;

create policy members_read on public.bm_cycle_days for select to authenticated using (bm_private.role_in(relationship_id) is not null);

create policy members_read on public.bm_cycle_day_history for select to authenticated using (bm_private.role_in(relationship_id) is not null);

create function bm_private.cycle_history() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.bm_cycle_day_history(cycle_day_id, relationship_id, changed_by, before, after)
  values (new.id, new.relationship_id, coalesce(auth.uid(), new.updated_by), case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
  return null;
end $$;

create trigger bm_cycle_history after insert or update on public.bm_cycle_days for each row execute function bm_private.cycle_history();

-- The diary's single "My period" pick in cycle terms.
create function bm_private.period_from_diary(p text, out mark text, out flow text) language sql immutable set search_path = '' as $$
  select case p when 'Period started' then 'started' when 'Period ended' then 'ended' when 'No period' then 'none' end,
         case p when 'Spotting' then 'spotting' when 'Light flow' then 'light' when 'Medium flow' then 'medium' when 'Heavy flow' then 'heavy' end
$$;

-- Her (or his) own cycle day; only the person it describes writes it. Used by Family Planning, the Diary and import.
create function public.bm_cycle_log(day date, changes jsonb, source text default 'family_planning') returns public.bm_cycle_days
language plpgsql security definer set search_path = '' as $$
declare rid uuid; c public.bm_cycle_days; k text; tz text;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  tz := bm_private.member_tz(rid, auth.uid());
  if bm_cycle_log.day is null or bm_cycle_log.day > (now() at time zone tz)::date + 1 then raise exception 'Pick a day that has happened.' using errcode = '22023'; end if;
  if bm_cycle_log.source not in ('family_planning','diary','import') then raise exception 'Unknown source' using errcode = '22023'; end if;
  if jsonb_typeof(changes) is distinct from 'object' then raise exception 'Nothing to save' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(changes) loop
    if k not in ('period_mark','flow','symptoms','pain','mucus','temperature','ovulation_test','test_photo','signs','intimacy','notes') then
      raise exception 'Unknown field %', k using errcode = '22023';
    end if;
  end loop;
  if changes ? 'test_photo' and changes->>'test_photo' is not null and left(changes->>'test_photo', 37) <> rid::text || '/' then
    raise exception 'Invalid photo' using errcode = '22023';
  end if;
  select * into c from public.bm_cycle_days x where x.relationship_id = rid and x.subject_id = auth.uid() and x.day = bm_cycle_log.day for update;
  if not found then
    insert into public.bm_cycle_days(relationship_id, subject_id, day, source, updated_by) values (rid, auth.uid(), bm_cycle_log.day, bm_cycle_log.source, auth.uid())
    returning * into c;
  end if;
  -- Only the named fields change; a JSON null clears one.
  update public.bm_cycle_days x set
    period_mark = case when changes ? 'period_mark' then changes->>'period_mark' else x.period_mark end,
    flow = case when changes ? 'flow' then changes->>'flow' else x.flow end,
    symptoms = case when changes ? 'symptoms' then coalesce((select array_agg(distinct s) from jsonb_array_elements_text(coalesce(nullif(changes->'symptoms','null'::jsonb),'[]')) s), '{}') else x.symptoms end,
    pain = case when changes ? 'pain' then (changes->>'pain')::smallint else x.pain end,
    mucus = case when changes ? 'mucus' then changes->>'mucus' else x.mucus end,
    temperature = case when changes ? 'temperature' then (changes->>'temperature')::numeric else x.temperature end,
    ovulation_test = case when changes ? 'ovulation_test' then changes->>'ovulation_test' else x.ovulation_test end,
    test_photo = case when changes ? 'test_photo' then changes->>'test_photo' else x.test_photo end,
    signs = case when changes ? 'signs' then coalesce((select array_agg(distinct s) from jsonb_array_elements_text(coalesce(nullif(changes->'signs','null'::jsonb),'[]')) s), '{}') else x.signs end,
    intimacy = case when changes ? 'intimacy' then (changes->>'intimacy')::boolean else x.intimacy end,
    notes = case when changes ? 'notes' then coalesce(changes->>'notes', '') else x.notes end,
    updated_by = auth.uid(), updated_at = now()
  where x.id = c.id returning * into c;
  return c;
exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
  raise exception 'Those cycle details aren''t valid.' using errcode = '22023';
end $$;

-- One record, two doors: a diary day's "My period" writes the same cycle day.
create function bm_private.diary_cycle_sync() returns trigger language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  if new.author_id is null or new.period is null or new.period = 'Not shared' then return null; end if;
  if tg_op = 'UPDATE' and old.period is not distinct from new.period then return null; end if;
  select * into p from bm_private.period_from_diary(new.period);
  insert into public.bm_cycle_days(relationship_id, subject_id, day, period_mark, flow, source, updated_by)
  values (new.relationship_id, new.author_id, new.day, p.mark, p.flow, 'diary', new.author_id)
  on conflict (relationship_id, subject_id, day) where subject_id is not null
  do update set period_mark = coalesce(excluded.period_mark, public.bm_cycle_days.period_mark),
    flow = case when excluded.period_mark is null then excluded.flow else public.bm_cycle_days.flow end,
    updated_by = excluded.updated_by, updated_at = now();
  return null;
end $$;

create trigger bm_diary_cycle_sync after insert or update of period on public.bm_diary_days
  for each row execute function bm_private.diary_cycle_sync();

-- Existing diary period values (copied once; history records the copy).
insert into public.bm_cycle_days(relationship_id, subject_id, day, period_mark, flow, source, updated_by, created_at, updated_at)
select d.relationship_id, d.author_id, d.day, p.mark, p.flow, 'diary', d.author_id, d.created_at, d.updated_at
from public.bm_diary_days d cross join lateral bm_private.period_from_diary(d.period) p
where d.author_id is not null and d.period not in ('Not shared')
on conflict do nothing;

-- ---------------------------------------------------------------------------------------------
-- 6) BDSM library tables (content seeded at the end of this file)
-- ---------------------------------------------------------------------------------------------
create table public.bm_library_entries (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid references public.bm_relationships(id),
  seed_key text,
  section text not null check (section in ('toys_gear','positions','dom_scenes','sub_plays','acts','demand_ideas',
    'reward_ideas','penance_ideas','rituals','aftercare','safety')),
  category text not null default '' check (length(category) <= 60),
  name text not null check (length(btrim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 4000),
  intensity smallint not null default 2 check (intensity between 1 and 5),
  for_whom text not null default 'both' check (for_whom in ('her','him','both')),
  time_needed text not null default '' check (length(time_needed) <= 60),
  gear text[] not null default '{}' check (cardinality(gear) <= 20),
  steps text[] not null default '{}' check (cardinality(steps) <= 20),
  safety text not null default '' check (length(safety) <= 2000),
  softer text not null default '' check (length(softer) <= 1000),
  harder text not null default '' check (length(harder) <= 1000),
  suggested_points integer check (suggested_points between 0 and 100000),
  suggested_repeat text check (suggested_repeat in ('once','daily','weekly')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((relationship_id is null) = (seed_key is not null))
);

create unique index bm_library_entries_seed on public.bm_library_entries(seed_key) where seed_key is not null;

create index on public.bm_library_entries(section, category);

create index on public.bm_library_entries(relationship_id);

create index on public.bm_library_entries(created_by);

create table public.bm_library_glossary (
  term text primary key check (length(term) between 1 and 80),
  meaning text not null check (length(meaning) <= 400)
);

alter table public.bm_library_entries enable row level security;

alter table public.bm_library_glossary enable row level security;

revoke all on public.bm_library_entries, public.bm_library_glossary from public, anon, authenticated;

grant select on public.bm_library_entries, public.bm_library_glossary to authenticated;

create policy members_read on public.bm_library_entries for select to authenticated
  using (relationship_id is null or bm_private.role_in(relationship_id) is not null);

create policy signed_in_read on public.bm_library_glossary for select to authenticated using (true);

alter table public.bm_habits add constraint bm_habits_library_entry_fk foreign key (library_entry_id) references public.bm_library_entries(id);

create index if not exists bm_habits_library_entry_id_idx on public.bm_habits(library_entry_id);

-- ---------------------------------------------------------------------------------------------
-- Phase 2: the pet, its settings and its shop
-- ---------------------------------------------------------------------------------------------
create table public.bm_pets (
  relationship_id uuid primary key references public.bm_relationships(id),
  owner_id uuid references auth.users(id) on delete set null,
  name text not null default '' check (length(name) <= 24),
  kind text not null default 'kitten' check (kind in ('kitten','puppy','bunny','bird')),
  kind_chosen boolean not null default false,
  look jsonb not null default '{}'::jsonb check (jsonb_typeof(look) = 'object' and pg_column_size(look) <= 2000),
  updated_at timestamptz not null default now()
);

create index on public.bm_pets(owner_id);

create table public.bm_pet_settings (
  relationship_id uuid primary key references public.bm_relationships(id),
  full_hours numeric not null default 96 check (full_hours between 6 and 720),
  xp_curve numeric not null default 25 check (xp_curve between 1 and 1000),
  hunger_alert numeric not null default 30 check (hunger_alert between 0 and 100),
  food_value numeric not null default 100 check (food_value between 1 and 100),
  missed_reminder_drain numeric not null default 0 check (missed_reminder_drain between 0 and 100),
  zero_state text not null default 'starving' check (zero_state in ('starving','sulking','dead')),
  dies_after_hours numeric not null default 72 check (dies_after_hours between 1 and 2160),
  rescue_rule text not null default 'any_meal' check (rescue_rule in ('any_meal','full_meal')),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create index on public.bm_pet_settings(updated_by);

create table public.bm_pet_shop_items (
  item text primary key,
  slot text not null check (slot in ('head','face','mouth','outfit','hand','ride')),
  label text not null,
  emoji text not null,
  price_tokens integer not null check (price_tokens >= 0),
  sort smallint not null
);

insert into public.bm_pet_shop_items(item, slot, label, emoji, price_tokens, sort) values
  ('bow','head','Pink bow','🎀',0,1),('tophat','head','Top hat','🎩',40,2),('crown','head','Crown','👑',150,3),('cap','head','Ball cap','🧢',20,4),
  ('sunhat','head','Sun hat','👒',30,5),('grad','head','Mortarboard','🎓',45,6),('helmet','head','Army helmet','🪖',60,7),('flower','head','Hair flower','🌺',15,8),
  ('shades','face','Sunglasses','🕶️',0,9),('specs','face','Reading glasses','👓',15,10),('goggles','face','Goggles','🥽',35,11),('mask','face','Party mask','🎭',50,12),
  ('cigarette','mouth','Cigarette','🚬',0,13),('lollipop','mouth','Lollipop','🍭',10,14),('rose','mouth','Rose in its teeth','🌹',25,15),('bone','mouth','Chew bone','🦴',10,16),
  ('pacifier','mouth','Dummy','🍼',20,17),('dress','outfit','Little dress','👗',60,18),('bikini','outfit','Bikini','👙',70,19),('swimsuit','outfit','Swimsuit','🩱',50,20),
  ('tie','outfit','Shirt & tie','👔',45,21),('coat','outfit','Fur coat','🧥',90,22),('kimono','outfit','Kimono','👘',80,23),('chains','outfit','Chains','⛓️',75,24),
  ('pearls','outfit','Pearls','📿',55,25),('martini','hand','Martini','🍸',25,26),('wine','hand','Red wine','🍷',25,27),('champagne','hand','Champagne','🍾',60,28),
  ('balloon','hand','Balloon','🎈',10,29),('cash','hand','Bag of cash','💰',120,30),('whip','hand','Riding crop','🪄',40,31),('heart','hand','Love heart','💖',15,32),
  ('pony','ride','Pony','🐎',0,33),('unicorn','ride','Unicorn','🦄',120,34),('pig','ride','Pig','🐖',30,35),('cow','ride','Cow','🐄',40,36),
  ('camel','ride','Camel','🐫',60,37),('zebra','ride','Zebra','🦓',70,38),('elephant','ride','Elephant','🐘',110,39),('giraffe','ride','Giraffe','🦒',100,40),
  ('bison','ride','Bison','🦬',90,41),('deer','ride','Stag','🦌',80,42),('turtle','ride','Turtle','🐢',35,43),('croc','ride','Crocodile','🐊',130,44),
  ('shark','ride','Shark','🦈',160,45),('whale','ride','Whale','🐋',200,46),('trex','ride','T. rex','🦖',250,47),('dragon','ride','Dragon','🐉',300,48);

alter table public.bm_pets enable row level security;

alter table public.bm_pet_settings enable row level security;

alter table public.bm_pet_shop_items enable row level security;

revoke all on public.bm_pets, public.bm_pet_settings, public.bm_pet_shop_items from public, anon, authenticated;

grant select on public.bm_pets, public.bm_pet_settings, public.bm_pet_shop_items to authenticated;

create policy members_read on public.bm_pets for select to authenticated using (bm_private.role_in(relationship_id) is not null);

create policy members_read on public.bm_pet_settings for select to authenticated using (bm_private.role_in(relationship_id) is not null);

create policy signed_in_read on public.bm_pet_shop_items for select to authenticated using (true);

-- Her pet's name, kind and look (hers to set).
create function public.bm_pet_save(name text default null, kind text default null, look jsonb default null) returns public.bm_pets
language plpgsql security definer set search_path = '' as $$
declare rid uuid; p public.bm_pets; k_slot text; k_item text;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'wife');
  if bm_private.engine_of(rid) <> 2 then raise exception 'Your couple is still on the current Scott.AI.' using errcode = '22023'; end if;
  if bm_pet_save.name is not null and length(btrim(bm_pet_save.name)) not between 1 and 24 then raise exception 'Give your pet a name (up to 24 characters).' using errcode = '22023'; end if;
  if bm_pet_save.kind is not null and bm_pet_save.kind not in ('kitten','puppy','bunny','bird') then raise exception 'Choose a pet.' using errcode = '22023'; end if;
  if bm_pet_save.look is not null then
    if jsonb_typeof(bm_pet_save.look) <> 'object' then raise exception 'Invalid outfit' using errcode = '22023'; end if;
    for k_slot, k_item in select key, value #>> '{}' from jsonb_each(bm_pet_save.look) loop
      -- Only items she owns (free ones always) and in their own slot.
      if not exists(select 1 from public.bm_pet_shop_items s where s.item = k_item and s.slot = k_slot
          and (s.price_tokens = 0 or exists(select 1 from public.bm_pet_purchases b where b.relationship_id = rid and b.author_id = auth.uid() and b.item = k_item))) then
        raise exception 'She hasn''t got that in the wardrobe yet.' using errcode = '22023';
      end if;
    end loop;
  end if;
  insert into public.bm_pets(relationship_id, owner_id) values (rid, auth.uid()) on conflict (relationship_id) do nothing;
  update public.bm_pets x set name = coalesce(btrim(bm_pet_save.name), x.name), kind = coalesce(bm_pet_save.kind, x.kind),
    kind_chosen = x.kind_chosen or bm_pet_save.kind is not null, look = coalesce(bm_pet_save.look, x.look), owner_id = auth.uid(), updated_at = now()
  where x.relationship_id = rid returning * into p;
  return p;
end $$;

-- His pet logic (Developer box on). Only the named settings change.
create function public.bm_pet_settings_save(changes jsonb) returns public.bm_pet_settings
language plpgsql security definer set search_path = '' as $$
declare rid uuid; s public.bm_pet_settings; k text;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'husband');
  if not bm_private.is_developer(auth.uid()) then raise exception 'Switch on the Developer box first.' using errcode = '42501'; end if;
  if jsonb_typeof(changes) is distinct from 'object' then raise exception 'Nothing to save' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(changes) loop
    if k not in ('full_hours','xp_curve','hunger_alert','food_value','missed_reminder_drain','zero_state','dies_after_hours','rescue_rule') then
      raise exception 'Unknown setting %', k using errcode = '22023';
    end if;
  end loop;
  insert into public.bm_pet_settings(relationship_id) values (rid) on conflict (relationship_id) do nothing;
  update public.bm_pet_settings x set
    full_hours = coalesce((changes->>'full_hours')::numeric, x.full_hours), xp_curve = coalesce((changes->>'xp_curve')::numeric, x.xp_curve),
    hunger_alert = coalesce((changes->>'hunger_alert')::numeric, x.hunger_alert), food_value = coalesce((changes->>'food_value')::numeric, x.food_value),
    missed_reminder_drain = coalesce((changes->>'missed_reminder_drain')::numeric, x.missed_reminder_drain),
    zero_state = coalesce(changes->>'zero_state', x.zero_state), dies_after_hours = coalesce((changes->>'dies_after_hours')::numeric, x.dies_after_hours),
    rescue_rule = coalesce(changes->>'rescue_rule', x.rescue_rule),
    updated_by = auth.uid(), updated_at = now()
  where x.relationship_id = rid returning * into s;
  perform bm_private.emit(rid, 'pet_settings_changed', 'pet', rid, changes);
  return s;
exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
  raise exception 'Those pet settings aren''t valid.' using errcode = '22023';
end $$;

-- ---------------------------------------------------------------------------------------------
-- Phase 2: the currency boundary
-- ---------------------------------------------------------------------------------------------
alter table public.bm_rewards
  add column if not exists stream text not null default 'life' check (stream in ('life','pet')),
  add column if not exists currency text not null default 'points' check (currency in ('points','tokens')),
  add column if not exists locked boolean not null default false;

alter table public.bm_reward_claims add column if not exists currency text not null default 'points' check (currency in ('points','tokens'));

-- Switched couples: pet things cost tokens, tokens buy only pet things, and only she spends tokens.
create function bm_private.reward_currency_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('bm.syncing', true) = 'on' or bm_private.engine_of(new.relationship_id) <> 2 then return new; end if;
  if (new.stream = 'pet') <> (new.currency = 'tokens') then
    raise exception 'Pet care is paid in Pet Tokens, everything else in points.' using errcode = '22023';
  end if;
  if new.currency = 'tokens' and new.assigned_to is distinct from bm_private.member_with_role(new.relationship_id, 'wife') then
    raise exception 'Pet Tokens are hers.' using errcode = '22023';
  end if;
  return new;
end $$;

create trigger bm_reward_currency_guard before insert or update on public.bm_rewards
  for each row execute function bm_private.reward_currency_guard();

-- Claims (from 20261022150000) pay in the reward's currency.
create or replace function public.bm_reward_claim(reward_id uuid, request_id uuid) returns public.bm_reward_claims
language plpgsql security definer set search_path='' as $$
declare r public.bm_rewards; c public.bm_reward_claims; rid uuid; who text; unit text;
begin
  if request_id is null then raise exception 'A stable request_id is required' using errcode='22023'; end if;
  select relationship_id into rid from public.bm_rewards where id=reward_id;
  perform bm_private.lock_relationship(rid);
  if auth.uid() is null or bm_private.role_in(rid) is null then raise exception 'Not authorized for this relationship action' using errcode='42501'; end if;
  select * into c from public.bm_reward_claims where relationship_id=rid and bm_reward_claims.request_id=bm_reward_claim.request_id;
  if found then
    if c.reward_id<>reward_id or c.claimed_by is distinct from auth.uid() then raise exception 'Request ID already used' using errcode='22023'; end if;
    return c;
  end if;
  select * into r from public.bm_rewards where id=reward_id for update;
  if not r.active or r.assigned_to is distinct from auth.uid() then raise exception 'Reward is unavailable' using errcode='42501'; end if;
  if r.locked then raise exception 'He has locked this one for now.' using errcode='22023'; end if;
  if exists(select 1 from public.bm_reward_claims x where x.reward_id=r.id and x.status='claimed') then
    raise exception 'This reward is already pending delivery' using errcode='22023';
  end if;
  if r.availability_limit is not null and (select count(*) from public.bm_reward_claims where bm_reward_claims.reward_id=r.id)>=r.availability_limit then raise exception 'Reward availability limit reached' using errcode='22023'; end if;
  if r.currency = 'tokens' then
    if bm_private.token_balance(rid, auth.uid())<r.cost then raise exception 'Not enough Pet Tokens' using errcode='22023'; end if;
  elsif (select coalesce(sum(amount),0) from public.bm_points_ledger where relationship_id=rid and user_id=auth.uid())<r.cost then
    raise exception 'Not enough points' using errcode='22023';
  end if;
  insert into public.bm_reward_claims(relationship_id,reward_id,claimed_by,request_id,cost,currency) values(rid,r.id,auth.uid(),request_id,r.cost,r.currency) returning * into c;
  if r.currency = 'tokens' then
    perform bm_private.token_post(rid,auth.uid(),-r.cost,'pet_reward','redeem:'||c.id,auth.uid(),left(r.title,300),c.id);
  else
    perform bm_private.ledger_post(rid,auth.uid(),-r.cost,'reward_claimed','redeem:'||c.id,auth.uid(),null,c.id);
    perform bm_private.emit(rid,'points_spent','points',c.id,jsonb_build_object('amount',-r.cost,'reward_id',r.id));
  end if;
  perform bm_private.emit(rid,'reward_claimed','reward',r.id,jsonb_build_object('title',r.title,'claim_id',c.id,'cost',r.cost,'currency',r.currency));
  who := case bm_private.role_in(rid) when 'wife' then 'She' else 'He' end;
  unit := case r.currency when 'tokens' then ' Pet Tokens' else ' points' end;
  perform bm_private.notify_upsert(rid,bm_private.reward_giver(r),'reward_claimed','reward',r.id,
    'Reward claimed: '||r.title,who||' spent '||r.cost||unit||' on it. Time to deliver.');
  return c;
end $$;

-- Paw coins (from 20261022140000): for switched couples the wardrobe is paid in Pet Tokens.
create or replace function bm_private.paw_coins(rid uuid, wife uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select case when bm_private.engine_of(rid) = 2 then bm_private.token_balance(rid, wife) else greatest(0,
    coalesce((select sum(-l.amount) from public.bm_points_ledger l where l.relationship_id = rid and l.reason = 'pet_shop'
              and (l.user_id = wife or l.user_id is null)), 0)
    - coalesce((select sum(p.cost) from (select distinct on (x.item) x.item, x.cost from public.bm_pet_purchases x
              where x.relationship_id = rid and x.author_id = wife order by x.item, x.created_at) p), 0)) end
$$;

create or replace function bm_private.pet_price(item text) returns integer language sql stable security definer set search_path = '' as $$
  select s.price_tokens from public.bm_pet_shop_items s where s.item = pet_price.item
$$;

-- A wardrobe purchase debits her tokens once (switched couples; the guard already checked the balance).
create function bm_private.pet_purchase_debit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('bm.syncing', true) = 'on' or bm_private.engine_of(new.relationship_id) <> 2 then return null; end if;
  perform bm_private.token_post(new.relationship_id, new.author_id, -new.cost, 'pet_purchase', 'pet-buy:' || new.id, new.author_id, new.item, new.id);
  return null;
end $$;

create trigger bm_pet_purchase_debit after insert on public.bm_pet_purchases for each row execute function bm_private.pet_purchase_debit();

-- Paw-coin conversion (from 20261022150000) is retired once a couple switches: points buy no pet thing.
create or replace function public.bm_pet_convert(relationship_id uuid, amount integer, request_id uuid)
returns public.bm_points_ledger
language plpgsql security definer set search_path = '' as $$
declare rid uuid := bm_pet_convert.relationship_id; k text; l public.bm_points_ledger;
begin
  if bm_pet_convert.request_id is null then raise exception 'A stable request_id is required' using errcode = '22023'; end if;
  k := 'pet:' || bm_pet_convert.request_id;
  perform bm_private.lock_relationship(rid);
  perform bm_private.require_role(rid, 'wife');
  select * into l from public.bm_points_ledger x where x.relationship_id = rid and x.idempotency_key = k;
  if found then
    if l.reason <> 'pet_shop' or l.user_id is distinct from auth.uid() or l.amount <> -bm_pet_convert.amount then
      raise exception 'Request ID already used' using errcode = '22023';
    end if;
    return l;
  end if;
  if bm_private.engine_of(rid) = 2 then
    raise exception 'Paw coins are Pet Tokens now — she earns them from her reminders.' using errcode = '22023';
  end if;
  if bm_pet_convert.amount is null or bm_pet_convert.amount not between 1 and 5000 then
    raise exception 'Choose between 1 and 5000 points' using errcode = '22023';
  end if;
  l := bm_private.ledger_post(rid, auth.uid(), -bm_pet_convert.amount, 'pet_shop', k, auth.uid(), null, null, 'Paw coins for her pet');
  perform bm_private.emit(rid, 'points_spent', 'points', bm_pet_convert.request_id,
    jsonb_build_object('amount', -bm_pet_convert.amount, 'kind', 'pet_shop'));
  return l;
end $$;

-- Reminders pay Pet Tokens (switched couples). His approval's token value; earlier approvals keep their value 1:1.
alter table public.bm_reminder_approvals add column if not exists tokens integer check (tokens between 0 and 500);

create or replace function bm_private.reminder_award_v2() returns trigger language plpgsql security definer set search_path = '' as $$
declare rem public.bm_reminders; a public.bm_reminder_approvals; wife uuid; husband uuid; today date; from_day date; n integer;
begin
  if current_setting('bm.syncing', true) = 'on' or bm_private.engine_of(new.relationship_id) <> 2 then return null; end if;
  select * into rem from public.bm_reminders where id = new.reminder_id;
  wife := bm_private.member_with_role(rem.relationship_id, 'wife');
  if wife is null or rem.author_id is distinct from wife or not bm_private.reminder_locked_v2(rem) then return null; end if;
  a := bm_private.reminder_approval_v2(rem.relationship_id, rem.id);
  n := least(500, greatest(0, coalesce(a.tokens, a.points, 0)));
  if n <= 0 then return null; end if;
  today := (now() at time zone bm_private.member_tz(rem.relationship_id, wife))::date;
  from_day := greatest(coalesce(a.approved_on, today - 7), today - 7);
  if new.day < from_day or new.day > today + 1 then return null; end if;
  -- A clashing twin already paid this day (in tokens, or in points before the switch).
  if exists(select 1 from public.bm_reminders y
    where y.relationship_id = rem.relationship_id and y.author_id = wife and y.id <> rem.id
      and bm_private.reminder_same(bm_private.rem_json(to_jsonb(y)), bm_private.rem_json(to_jsonb(rem)))
      and (exists(select 1 from public.bm_pet_token_ledger t where t.relationship_id = y.relationship_id and t.idempotency_key = 'reminder:' || y.id || ':' || new.day)
        or exists(select 1 from public.bm_points_ledger l where l.relationship_id = y.relationship_id and l.idempotency_key = 'reminder:' || y.id || ':' || new.day))) then
    return null;
  end if;
  -- Already paid in points before the switch: never pay the same day again.
  if exists(select 1 from public.bm_points_ledger l where l.relationship_id = rem.relationship_id and l.idempotency_key = 'reminder:' || rem.id || ':' || new.day) then
    return null;
  end if;
  husband := bm_private.member_with_role(rem.relationship_id, 'husband');
  perform bm_private.token_post(rem.relationship_id, wife, n, 'reminder', 'reminder:' || rem.id || ':' || new.day, husband,
    left('Daily reminder: ' || rem.title, 300), rem.id);
  return null;
end $$;

-- ---------------------------------------------------------------------------------------------
-- The pet, computed on the server (same rules as the app, plus the new pet logic settings)
-- ---------------------------------------------------------------------------------------------
create function public.bm_pet_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rid uuid; wife uuid; s public.bm_pet_settings; tz text; food numeric := 0; before numeric; last timestamptz; ev record; xp bigint;
  lvl integer := 1; fullness integer; state text; fed boolean := false; zero_since timestamptz; dead boolean := false; nowts timestamptz := now();
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  if bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
  wife := bm_private.member_with_role(rid, 'wife');
  select * into s from public.bm_pet_settings x where x.relationship_id = rid;
  if not found then s := row(rid, 96, 25, 30, 100, 0, 'starving', 72, 'any_meal', null, now())::public.bm_pet_settings; end if;
  tz := bm_private.member_tz(rid, wife);
  -- XP: points of her approved tasks plus the cost of her pet-care claims (as the app counts it).
  select coalesce(sum(o.points), 0) into xp from public.bm_habit_occurrences o where o.relationship_id = rid and o.assigned_to = wife and o.review_status = 'approved';
  xp := xp + coalesce((select sum(c.cost) from public.bm_reward_claims c join public.bm_rewards r on r.id = c.reward_id
    where c.relationship_id = rid and r.stream = 'pet' and (c.claimed_by = wife or c.claimed_by is null)), 0);
  while xp >= s.xp_curve * (lvl + 1) * lvl loop lvl := lvl + 1; end loop;
  -- Replay in time order: a submitted task fills it to 100, a pet-care treat adds food_value, it drains linearly over
  -- full_hours, and (pet logic) each day with a missed locked reminder drains missed_reminder_drain at her midnight.
  for ev in
    select x.at, x.kind from (
      select o.completed_at as at, 'meal' as kind from public.bm_habit_occurrences o
        where o.relationship_id = rid and o.assigned_to = wife and o.completed_at is not null
      union all select c.claimed_at, 'treat' from public.bm_reward_claims c join public.bm_rewards r on r.id = c.reward_id
        where c.relationship_id = rid and r.stream = 'pet' and (c.claimed_by = wife or c.claimed_by is null)
      union all select ((d.day + 1)::timestamp at time zone tz), 'missed' from (
        select g::date as day from generate_series((now() at time zone tz)::date - 60, (now() at time zone tz)::date - 1, interval '1 day') g) d
        where s.missed_reminder_drain > 0 and bm_private.engine_of(rid) = 2
          and exists(select 1 from public.bm_reminders y where y.relationship_id = rid and y.author_id = wife
            and bm_private.reminder_on(bm_private.rem_json(to_jsonb(y)), d.day) and bm_private.reminder_locked_v2(y)
            and not exists(select 1 from public.bm_reminder_completions k where k.reminder_id = y.id and k.day = d.day))
    ) x where x.at <= nowts order by x.at
  loop
    if fed then
      before := food;
      food := greatest(0, food - (extract(epoch from ev.at - last) / 3600) / s.full_hours * 100);
      if food = 0 and before > 0 then zero_since := last + (before / 100 * s.full_hours) * interval '1 hour'; end if;
      if s.zero_state = 'dead' and zero_since is not null and ev.at - zero_since >= s.dies_after_hours * interval '1 hour' then dead := true; end if;
    end if;
    if ev.kind = 'missed' then
      if fed then
        before := food; food := greatest(0, food - s.missed_reminder_drain);
        if food = 0 and before > 0 then zero_since := ev.at; end if;
        last := ev.at;
      end if;
    elsif not dead or s.rescue_rule = 'any_meal' or ev.kind = 'meal' then
      food := case ev.kind when 'meal' then 100 else least(100, food + s.food_value) end;
      dead := false; zero_since := null; fed := true; last := ev.at;
    else
      last := ev.at;
    end if;
  end loop;
  if fed then
    before := food;
    food := greatest(0, food - (extract(epoch from nowts - last) / 3600) / s.full_hours * 100);
    if food = 0 and before > 0 then zero_since := last + (before / 100 * s.full_hours) * interval '1 hour'; end if;
    if s.zero_state = 'dead' and zero_since is not null and nowts - zero_since >= s.dies_after_hours * interval '1 hour' then dead := true; end if;
  end if;
  fullness := case when fed then round(food)::integer else 0 end;
  state := case when dead then 'dead'
    when fed and fullness >= 90 then 'full' when fed and fullness >= 70 then 'content' when fed and fullness >= 50 then 'peckish'
    when fed and fullness >= 1 then 'hungry' when s.zero_state = 'sulking' then 'sulking' else 'starving' end;
  return jsonb_build_object('xp', xp, 'level', lvl, 'level_start', s.xp_curve * lvl * (lvl - 1), 'level_end', s.xp_curve * (lvl + 1) * lvl,
    'fullness', fullness, 'state', state, 'hungry', fullness < s.hunger_alert, 'last_fed', last,
    'pending_xp', (select coalesce(sum(o.points), 0) from public.bm_habit_occurrences o where o.relationship_id = rid and o.assigned_to = wife and o.review_status = 'pending'),
    'pet_tokens', bm_private.token_balance(rid, wife),
    'pet', (select to_jsonb(p) from public.bm_pets p where p.relationship_id = rid),
    'settings', to_jsonb(s));
end $$;

-- ---------------------------------------------------------------------------------------------
-- The switch: Part B step
-- ---------------------------------------------------------------------------------------------
create function bm_private.engine_step_part_b(rid uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare wife uuid := bm_private.member_with_role(rid, 'wife'); coins bigint; hs public.bm_house_settings; answers jsonb; pre text;
  streams int := 0; pet_rewards int := 0;
begin
  if wife is null then return jsonb_build_object('skipped', 'partner not joined'); end if;
  -- Paw coins → Pet Tokens 1:1, once.
  coins := greatest(0,
    coalesce((select sum(-l.amount) from public.bm_points_ledger l where l.relationship_id = rid and l.reason = 'pet_shop' and (l.user_id = wife or l.user_id is null)), 0)
    - coalesce((select sum(p.cost) from (select distinct on (x.item) x.item, x.cost from public.bm_pet_purchases x
              where x.relationship_id = rid and x.author_id = wife order by x.item, x.created_at) p), 0));
  if coins > 0 then
    perform bm_private.token_post(rid, wife, coins::integer, 'paw_coins', 'paw-coins:' || rid, wife, 'Paw coins became Pet Tokens 1:1');
  end if;
  -- Reward streams from his house settings onto the rewards; pet care costs tokens from now on (claims stay in points history).
  select * into hs from public.bm_house_settings x where x.relationship_id = rid and x.author_id = bm_private.member_with_role(rid, 'husband')
    order by x.created_at limit 1;
  if found and jsonb_typeof(hs.reward_streams) = 'object' then
    -- The switch rewrites his rewards as they are (his ownership rules don't apply to this copy step).
    perform set_config('bm.syncing', 'on', true);
    update public.bm_rewards r set stream = 'pet', currency = case when r.assigned_to = wife then 'tokens' else r.currency end
    where r.relationship_id = rid and hs.reward_streams->(r.id::text)->>'stream' = 'pet';
    get diagnostics pet_rewards = row_count;
    perform set_config('bm.syncing', 'off', true);
  end if;
  -- Pet logic settings start from his current pet tuning; the new knobs start at today's behaviour.
  insert into public.bm_pet_settings(relationship_id, full_hours, xp_curve, hunger_alert, food_value)
  values (rid, least(720, greatest(6, coalesce(hs.pet_full_hours, 96))), least(1000, greatest(1, coalesce(hs.pet_xp_curve, 25))),
          least(100, greatest(0, coalesce(hs.pet_hunger_alert, 30))), least(100, greatest(1, coalesce(hs.pet_food_value, 100))))
  on conflict (relationship_id) do nothing;
  -- Her pet's name, kind and look from her profile.
  select p.desire_map->'answers' into answers from public.bm_intimacy_profiles p where p.user_id = wife;
  pre := 'check_in:' || rid || '/';
  insert into public.bm_pets(relationship_id, owner_id, name, kind, kind_chosen, look)
  values (rid, wife, left(coalesce(answers->>(pre || 'pet_name'), ''), 24),
    case when answers->>(pre || 'pet_kind') in ('kitten','puppy','bunny','bird') then answers->>(pre || 'pet_kind') else 'kitten' end,
    coalesce(answers->>(pre || 'pet_kind') in ('kitten','puppy','bunny','bird'), false),
    coalesce((select jsonb_object_agg(split_part(x, '=', 1), split_part(x, '=', 2)) from unnest(string_to_array(answers->>(pre || 'pet_look'), ';')) x
              where exists(select 1 from public.bm_pet_shop_items s where s.slot = split_part(x, '=', 1) and s.item = split_part(x, '=', 2)
                and (s.price_tokens = 0 or exists(select 1 from public.bm_pet_purchases b where b.relationship_id = rid and b.author_id = wife and b.item = s.item)))),
              '{}'::jsonb))
  on conflict (relationship_id) do nothing;
  return jsonb_build_object('paw_coins_to_tokens', coins, 'pet_care_rewards_in_tokens', pet_rewards,
    'pet', (select jsonb_build_object('name', p.name, 'kind', p.kind) from public.bm_pets p where p.relationship_id = rid));
end $$;

create or replace function public.bm_engine_upgrade() returns jsonb language plpgsql security definer set search_path = '' as $$
declare rid uuid; n public.bm_notes; snap jsonb; rep jsonb; bad text; fav jsonb; partb jsonb;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = auth.uid();
  if rid is null or bm_private.role_in(rid) is null then raise exception 'Please set up a relationship' using errcode = '42501'; end if;
  perform bm_private.lock_relationship(rid);
  if bm_private.engine_of(rid) = 2 then
    return (select u.report from bm_private.engine_upgrades u where u.relationship_id = rid);
  end if;
  if not bm_private.engine_upgrade_allowed(rid) then
    raise exception 'Your couple moves to the new Scott.AI after the final review.' using errcode = '22023';
  end if;
  snap := bm_private.take_snapshot('couple ' || rid || ' before switch');
  for n in select * from public.bm_notes x where x.relationship_id = rid and left(x.body, 1) = '{' order by x.created_at, x.id loop
    perform bm_private.sync_note_safe(n);
  end loop;
  select string_agg(format('%s %s/%s/%s', r.note_type, r.notes, r.copied, r.unparsed), '; ') into bad
    from bm_private.note_migration_report_for(rid) r where not r.ok;
  if bad is not null then raise exception 'Your data didn''t copy cleanly (%). Nothing changed.', bad using errcode = '22023'; end if;
  select jsonb_object_agg(r.note_type, jsonb_build_object('notes', r.notes, 'copied', r.copied, 'unparsed', r.unparsed))
    into rep from bm_private.note_migration_report_for(rid) r where r.notes > 0;
  fav := bm_private.engine_step_favours(rid);
  partb := bm_private.engine_step_part_b(rid);
  rep := jsonb_build_object('snapshot_id', snap->'id', 'types', coalesce(rep, '{}'::jsonb), 'favours', fav, 'part_b', partb, 'upgraded_at', now());
  update public.bm_relationships set engine_version = 2 where id = rid;
  insert into bm_private.engine_upgrades(relationship_id, upgraded_by, snapshot_id, report) values (rid, auth.uid(), (snap->>'id')::bigint, rep);
  perform bm_private.emit(rid, 'engine_upgraded', 'relationship', rid, jsonb_build_object('engine_version', 2));
  return rep;
end $$;

-- New couples on the new app get default pet settings when they switch; realtime for the new live tables.
alter publication supabase_realtime add table public.bm_pet_token_ledger, public.bm_cycle_days, public.bm_pets, public.bm_pet_settings;

-- ---------------------------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------------------------
revoke all on function bm_private.is_developer(uuid), bm_private.token_post(uuid, uuid, integer, text, text, uuid, text, uuid),
  bm_private.token_balance(uuid, uuid), bm_private.occurrence_state(), bm_private.cycle_history(), bm_private.period_from_diary(text),
  bm_private.diary_cycle_sync(), bm_private.reward_currency_guard(), bm_private.paw_coins(uuid, uuid), bm_private.pet_price(text),
  bm_private.pet_purchase_debit(), bm_private.reminder_award_v2(), bm_private.engine_step_part_b(uuid)
  from public, anon, authenticated;

revoke all on function public.bm_set_developer(boolean), public.bm_tokens_adjust(integer, text, text), public.bm_balances(),
  public.bm_cycle_log(date, jsonb, text), public.bm_pet_save(text, text, jsonb), public.bm_pet_settings_save(jsonb),
  public.bm_reward_claim(uuid, uuid), public.bm_pet_convert(uuid, integer, uuid), public.bm_pet_status(), public.bm_engine_upgrade()
  from public, anon, authenticated;

grant execute on function public.bm_set_developer(boolean), public.bm_tokens_adjust(integer, text, text), public.bm_balances(),
  public.bm_cycle_log(date, jsonb, text), public.bm_pet_save(text, text, jsonb), public.bm_pet_settings_save(jsonb),
  public.bm_reward_claim(uuid, uuid), public.bm_pet_convert(uuid, integer, uuid), public.bm_pet_status(), public.bm_engine_upgrade()
  to authenticated;

grant all on sequence public.bm_pet_token_ledger_id_seq, public.bm_cycle_day_history_id_seq to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 6) Library seed: the app's idea catalogue (lib/bm/ideas.ts) — 666 ideas — and its glossary. Sections: Good Girl and
-- his task ideas → demand_ideas (for her / him), reward ideas → reward_ideas, penance ideas → penance_ideas.
-- Heat 1/2/3 maps to intensity 2/3/4, leaving 1 and 5 for the gentlest and most intense entries Phase 8 adds.
-- Phase 8 expands every entry (steps, safety, softer/harder variants) and adds the other sections.
-- ---------------------------------------------------------------------------------------------
insert into public.bm_library_entries(seed_key, section, category, name, description, intensity, for_whom, suggested_points, suggested_repeat) values
('idea:h-morning-greeting','demand_ideas','Protocol & manners','Greet him properly each morning','Before your phone, before coffee: find him, bow your head and wish him good morning using his title.',2,'her',10,'daily'),
('idea:h-ask-to-sit','demand_ideas','Protocol & manners','Ask before you sit on the furniture','For the evening, ask permission before taking a seat on the sofa. Wait for his nod, then thank him sweetly.',3,'her',15,'once'),
('idea:h-titles-all-day','demand_ideas','Protocol & manners','Use his title all day','Every time you address him today, use his title. Slip up? Correct yourself and confess the count at bedtime.',2,'her',15,'daily'),
('idea:h-thank-every-instruction','demand_ideas','Protocol & manners','Thank him for every instruction','Each instruction he gives today gets a sincere “Thank you, Sir” (or his chosen title) before you carry it out.',2,'her',10,'daily'),
('idea:h-eyes-down-corrected','demand_ideas','Protocol & manners','Eyes lowered when corrected','When he corrects you today, lower your eyes, listen fully and answer “Yes, Sir.” No sighs, no eye rolls, no lawyering.',3,'her',15,'daily'),
('idea:h-waiting-position','demand_ideas','Protocol & manners','Learn your waiting position','Practise kneeling, back straight, hands palms-up on your thighs, for five quiet minutes. Ask him to inspect your form.',3,'her',15,'once'),
('idea:h-door-protocol','demand_ideas','Protocol & manners','Doorway protocol','When he comes home, meet him at the door, take his things and greet him with a kiss and his title before anything else.',2,'her',10,'daily'),
('idea:h-ask-before-bed','demand_ideas','Protocol & manners','Ask permission to go to bed','Tonight you don’t just disappear to bed — come to him, ask nicely and wait for his answer.',2,'her',10,'daily'),
('idea:h-quiet-hour','demand_ideas','Protocol & manners','Quiet hour','For one hour this evening, speak only when spoken to. A soft “May I speak?” is allowed if you need something.',3,'her',20,'once'),
('idea:h-serve-first','demand_ideas','Protocol & manners','Serve him first at meals','Plate his food first, pour his drink, and wait until he’s taken a bite before you begin.',2,'her',10,'daily'),
('idea:h-recite-rules','demand_ideas','Protocol & manners','Recite the house rules','Learn the current house rules by heart and recite them to him, kneeling, before dinner.',3,'her',20,'once'),
('idea:h-ask-for-phone','demand_ideas','Protocol & manners','Ask before reaching for your phone','During your evening together, ask before picking up your phone. Every ask earns a smile; every sneak earns a note.',3,'her',15,'once'),
('idea:h-posture-check','demand_ideas','Protocol & manners','Posture check-ins','Three times today, fix your posture — shoulders back, chin up — and message him “Posture corrected, Sir.”',2,'her',10,'daily'),
('idea:h-formal-requests','demand_ideas','Protocol & manners','Make requests formally','Any request today begins with “May I…” and ends with “please, Sir.” Practise until it feels natural.',2,'her',10,'daily'),
('idea:h-goodnight-ritual','demand_ideas','Protocol & manners','Goodnight ritual','Before sleep, kneel by the bed, thank him for one thing from today and ask if he’s pleased with you.',2,'her',10,'daily'),
('idea:h-ask-leave','demand_ideas','Protocol & manners','Ask leave before going out','Before leaving the house, tell him where you’re going and when you’ll be back, and ask if he has instructions.',2,'her',10,'daily'),
('idea:h-morning-drink','demand_ideas','Service','Bring him his morning drink','Learn exactly how he takes his coffee or tea and serve it to him, presented with both hands.',2,'her',10,'daily'),
('idea:h-foot-rub','demand_ideas','Service','Ten-minute foot rub','After his day, offer a slow ten-minute foot rub. Ask how firm he likes it and don’t stop until he says so.',2,'her',15,'once'),
('idea:h-draw-bath','demand_ideas','Service','Draw him a bath','Run his bath, set the temperature, lay out a towel and light a candle. Wait nearby in case he wants anything.',2,'her',20,'once'),
('idea:h-polish-shoes','demand_ideas','Service','Polish his shoes','Clean and polish his shoes, kneeling while you work. Present them to him for inspection when done.',3,'her',20,'once'),
('idea:h-lay-out-clothes','demand_ideas','Service','Lay out his clothes','Pick tomorrow’s outfit for him, iron it and lay it out neatly. Ask if he approves your choices.',2,'her',10,'weekly'),
('idea:h-pack-lunch','demand_ideas','Service','Pack him a lunch with a note','Make his lunch and tuck a little note inside — something sweet or something wicked.',2,'her',15,'once'),
('idea:h-shoulders-on-command','demand_ideas','Service','Shoulder massage on command','Today, whenever he says “shoulders,” drop what you’re doing (within reason) and give him five minutes.',3,'her',20,'daily'),
('idea:h-serve-dinner','demand_ideas','Service','Serve dinner like his waitress','Serve dinner course by course, refill his glass unasked and clear plates without being told.',3,'her',25,'once'),
('idea:h-tidy-his-space','demand_ideas','Service','Tidy his space','Tidy his side of the bedroom or his desk without being asked. Leave it neater than you found it.',2,'her',15,'weekly'),
('idea:h-warm-bed','demand_ideas','Service','Warm the bed','Slip into bed first on a cold night and warm his side. Move over when he arrives.',2,'her',10,'once'),
('idea:h-wash-hair','demand_ideas','Service','Wash his hair','Offer to wash his hair: gentle scalp massage, warm water and your full attention.',2,'her',20,'once'),
('idea:h-attentive-hour','demand_ideas','Service','An hour of attentive service','For one hour, anticipate his needs: drinks, snacks, blanket, remote. The goal is that he never has to ask.',3,'her',25,'once'),
('idea:h-favourite-meal','demand_ideas','Service','Cook his favourite meal','Plan, shop for and cook his favourite meal. Set the table nicely and serve it to him.',2,'her',30,'once'),
('idea:h-errand','demand_ideas','Service','Run an errand for him','Take one thing off his list today — a return, a pickup, a booking — and report back when it’s done.',2,'her',15,'once'),
('idea:h-kneel-serve-drink','demand_ideas','Service','Kneel to serve his drink','Tonight, bring his drink and kneel while you offer it. Stay until he dismisses you.',3,'her',15,'once'),
('idea:h-clean-car','demand_ideas','Service','Clean his car','Wash or tidy his car inside and out, and leave something small on the seat for him to find.',2,'her',30,'once'),
('idea:h-instant-yes','demand_ideas','Obedience training','Instant “Yes, Sir”','Every instruction today gets an immediate “Yes, Sir” before anything else. Practise until hesitation disappears.',2,'her',15,'daily'),
('idea:h-positions-drill','demand_ideas','Obedience training','Positions drill','He calls out positions — kneel, present, wait, attention — and you move into each smoothly. Five minutes, no giggling.',3,'her',20,'once'),
('idea:h-obey-timer','demand_ideas','Obedience training','Obey the timer','Set a random timer three times today. When it rings, pause, sit up straight and message him “Ready, Sir.”',3,'her',20,'daily'),
('idea:h-count-commands','demand_ideas','Obedience training','Count his commands','Keep a tally of every instruction he gives today and report the total — plus which one you liked most.',2,'her',10,'daily'),
('idea:h-freeze-game','demand_ideas','Obedience training','The freeze game','When he says “freeze,” hold perfectly still until released. Practise three times this evening.',3,'her',15,'once'),
('idea:h-fetch-on-command','demand_ideas','Obedience training','Fetch on command','Bring him whatever he asks for today without question — a glass, a book, his slippers — and present it properly.',2,'her',10,'daily'),
('idea:h-silence-training','demand_ideas','Obedience training','Silence training','For twenty minutes, stay silent and attentive while he reads or works. Communicate only with nods.',3,'her',20,'once'),
('idea:h-hold-position','demand_ideas','Obedience training','Hold your position','Hold a kneeling or standing position he chooses for ten minutes. Shift if you need to — comfort comes first.',3,'her',20,'once'),
('idea:h-one-word-commands','demand_ideas','Obedience training','One-word commands','He uses single words — “come,” “kneel,” “stay,” “up.” You respond instantly. Keep the smirk off your face.',3,'her',15,'once'),
('idea:h-redo-properly','demand_ideas','Obedience training','Do it again, properly','Pick a task you rushed this week, redo it slowly and carefully, then present it to him for approval.',2,'her',15,'weekly'),
('idea:h-report-in','demand_ideas','Obedience training','Report in twice a day','Message him at noon and at 6 PM with what you’re doing and how you’re feeling. Short, honest, punctual.',2,'her',10,'daily'),
('idea:h-wait-to-be-called','demand_ideas','Obedience training','Wait to be called','After getting ready tonight, wait in your waiting position in the bedroom until he calls for you.',3,'her',20,'once'),
('idea:h-silent-signal','demand_ideas','Obedience training','Learn a silent signal','Agree a hand signal with him — a snap, a tap, a look — that means “come here.” Answer it every time today.',3,'her',15,'once'),
('idea:h-his-checklist','demand_ideas','Obedience training','Complete his checklist','He writes three small tasks. Do them in order, tick each one and bring him the finished list.',2,'her',15,'once'),
('idea:h-graceful-obedience','demand_ideas','Obedience training','Slow, graceful obedience','Carry out every instruction today deliberately and gracefully — no rushing, no flounce. Elegance is the point.',2,'her',15,'daily'),
('idea:h-brat-free-day','demand_ideas','Obedience training','A brat-free day','No backchat, no testing limits, no “make me.” One perfectly behaved day — or confess every slip.',3,'her',25,'daily'),
('idea:h-ask-before-self-play','demand_ideas','Tease & denial','Ask before touching yourself','Today, any self-pleasure needs his permission first — ask through the app and wait for his answer.',3,'her',20,'daily'),
('idea:h-tease-text','demand_ideas','Tease & denial','Send a teasing message','Send him one message today designed to distract him — suggestive, never explicit, wickedly timed.',2,'her',10,'daily'),
('idea:h-stay-on-edge','demand_ideas','Tease & denial','Stay on the edge','When he allows play tonight, you go right up to the edge and stop. No finish without his explicit yes.',4,'her',30,'once'),
('idea:h-denial-day','demand_ideas','Tease & denial','Denial day','No release today at all, however sweetly you beg. Tell him your heat level at bedtime.',4,'her',25,'daily'),
('idea:h-count-down','demand_ideas','Tease & denial','Count down for him','If he grants permission tonight, count down from ten out loud and wait for his word on one.',4,'her',20,'once'),
('idea:h-beg-nicely','demand_ideas','Tease & denial','Beg nicely','If you want something tonight, ask for it beautifully: three full sentences, with his title.',3,'her',15,'once'),
('idea:h-hands-to-yourself','demand_ideas','Tease & denial','Hands to yourself','Tonight you may not touch him unless invited. Sit close, look lovely and wait.',3,'her',20,'once'),
('idea:h-heat-report','demand_ideas','Tease & denial','Heat report every two hours','Send him your heat level 0–10 every two hours today. He may or may not reply. That’s the point.',3,'her',15,'daily'),
('idea:h-secret-underneath','demand_ideas','Tease & denial','A secret underneath','Wear something lovely under your clothes today and give him only a hint. He finds out later — if he’s earned it.',3,'her',15,'once'),
('idea:h-slow-kiss-stop','demand_ideas','Tease & denial','One slow kiss, then stop','Kiss him slowly for a full minute, then pull away and carry on with your evening. Let the tension build.',2,'her',15,'once'),
('idea:h-wait-for-tomorrow','demand_ideas','Tease & denial','Wait until tomorrow','Tonight he decides you’ll wait until tomorrow. Accept it gracefully and thank him for the anticipation.',4,'her',25,'once'),
('idea:h-permission-phrase','demand_ideas','Tease & denial','Ask in the proper way','Use your set phrase to ask for release: kneel, use his title and say exactly why you deserve it.',3,'her',20,'once'),
('idea:h-whisper-craving','demand_ideas','Tease & denial','Whisper what you crave','At dinner, lean in and whisper one thing you’re craving later. Then behave perfectly until he decides.',3,'her',10,'once'),
('idea:h-week-of-waiting','demand_ideas','Tease & denial','A week of waiting','Seven days with no release unless he grants it. Daily check-ins with your heat level and mood.',4,'her',50,'weekly'),
('idea:h-tasteful-tease-photo','demand_ideas','Tease & denial','A tasteful tease photo','Send him a tasteful, flirty photo — a bare shoulder, your lips, a stocking — privately and only to him.',3,'her',15,'once'),
('idea:h-stop-on-command','demand_ideas','Tease & denial','Stop on command','During play tonight, when he says “stop,” you stop instantly and hold still until he says “continue.”',4,'her',25,'once'),
('idea:h-answer-pet-name','demand_ideas','Pet play','Answer to your pet name','Today you answer only to the pet name he chooses. Respond to it sweetly every time.',2,'her',10,'daily'),
('idea:h-curl-at-feet','demand_ideas','Pet play','Curl up at his feet','Spend twenty minutes curled on a cushion at his feet while he watches TV. Purring optional, petting likely.',3,'her',15,'once'),
('idea:h-drink-from-bowl','demand_ideas','Pet play','Drink from your bowl','Have your evening drink from a pretty bowl he sets out for you, kneeling beside his chair.',3,'her',15,'once'),
('idea:h-collar-time','demand_ideas','Pet play','Collar time','Wear your play collar for an hour this evening. Present it for him to fasten and thank him when he removes it.',3,'her',20,'once'),
('idea:h-play-fetch','demand_ideas','Pet play','Play fetch','He tosses a soft toy; you fetch it on hands and knees and drop it in his hand. Five rounds, good pet.',3,'her',15,'once'),
('idea:h-be-groomed','demand_ideas','Pet play','Be groomed','Kneel while he brushes your hair slowly. Stay still, enjoy it and nuzzle his hand when he’s done.',2,'her',15,'once'),
('idea:h-new-trick','demand_ideas','Pet play','Learn a new trick','Learn one trick — sit pretty, paw, roll over or beg — and perform it on his command.',3,'her',20,'once'),
('idea:h-no-words-hour','demand_ideas','Pet play','Pet hour: no words','For one hour you may only purr, mew, whine or nuzzle. No talking — show him what you want.',3,'her',25,'once'),
('idea:h-wear-ears','demand_ideas','Pet play','Wear your ears','Put on your ears (and tail, if you have one) for the evening and stay in character until he releases you.',3,'her',25,'once'),
('idea:h-happy-greeting','demand_ideas','Pet play','Greet him like a happy pet','When he arrives, greet him with excited pet energy — nuzzles, happy noises, rolling over for belly rubs.',2,'her',15,'once'),
('idea:h-leash-walk','demand_ideas','Pet play','Leash walk around the house','He clips on your leash and leads you room to room. Heel nicely and stop when he stops.',4,'her',25,'once'),
('idea:h-pet-nap','demand_ideas','Pet play','Nap on your blanket','Take a short nap on your blanket at the foot of the bed. Good pets are invited back up after.',3,'her',15,'once'),
('idea:h-earn-a-treat','demand_ideas','Pet play','Earn a treat','Perform three tricks on command. Each one done well earns a treat from his hand.',3,'her',15,'once'),
('idea:h-pet-check-up','demand_ideas','Pet play','Pet check-up','Present yourself for a playful check-up: ears, paws, collar, posture. He decides if you’re a good pet.',3,'her',20,'once'),
('idea:h-pet-mood','demand_ideas','Pet play','Choose your pet mood','Tell him whether you’re a cuddly, playful or naughty pet today — and act accordingly all evening.',2,'her',10,'once'),
('idea:h-pet-log','demand_ideas','Pet play','Keep your pet log','Note in the app what your inner pet needed today: attention, play, rest or a firm hand.',2,'her',10,'daily'),
('idea:h-three-compliments','demand_ideas','Worship & devotion','Three sincere compliments','Give him three specific compliments today — about his body, his mind and the way he leads you.',2,'her',10,'daily'),
('idea:h-kiss-his-hand','demand_ideas','Worship & devotion','Kiss his hand','Each time he gives you an instruction today, kiss his hand before you obey.',3,'her',15,'daily'),
('idea:h-ten-minutes-worship','demand_ideas','Worship & devotion','Ten minutes of worship','With his permission, spend ten slow minutes kissing and caressing him with reverence — no agenda, just devotion.',3,'her',25,'once'),
('idea:h-devotion-letter','demand_ideas','Worship & devotion','Write a devotion letter','Handwrite him a letter about why you love being his. Leave it on his pillow.',2,'her',25,'once'),
('idea:h-kneel-gratitude','demand_ideas','Worship & devotion','Kneel in gratitude','Kneel at his feet for two minutes and tell him what you’re grateful for in how he takes care of you.',2,'her',15,'daily'),
('idea:h-kiss-feet','demand_ideas','Worship & devotion','Kiss his feet','Remove his shoes after his day, kiss the top of each foot and thank him for working so hard.',3,'her',20,'once'),
('idea:h-admire-openly','demand_ideas','Worship & devotion','Admire him out loud','Tell him one thing about him that drove you crazy today. Be specific. Watch him blush.',2,'her',10,'daily'),
('idea:h-voice-adoration','demand_ideas','Worship & devotion','Voice note of adoration','Record a 30-second voice note telling him why he’s the only one for you.',2,'her',10,'once'),
('idea:h-devotion-candle','demand_ideas','Worship & devotion','Devotion candle ritual','Light a candle, kneel and tell him three things you promise to do for him this week.',3,'her',15,'weekly'),
('idea:h-his-scent','demand_ideas','Worship & devotion','Wear the scent he loves','Wear the perfume or lotion he loves most and make sure he notices.',2,'her',10,'once'),
('idea:h-his-evening','demand_ideas','Worship & devotion','His evening, his way','Ask him how he’d like to spend the evening and make it happen, cheerfully, start to finish.',3,'her',30,'once'),
('idea:h-kiss-collar','demand_ideas','Worship & devotion','Kiss your collar','Before putting on your day collar or token, kiss it and quietly remember who you belong to.',2,'her',10,'daily'),
('idea:h-adore-list','demand_ideas','Worship & devotion','List what you adore','Write ten things you adore about him. Read them aloud to him, kneeling.',2,'her',20,'once'),
('idea:h-gaze-hold','demand_ideas','Worship & devotion','Gaze and hold','Hold his gaze for two full minutes without speaking. Let him see exactly how much you want him.',3,'her',15,'once'),
('idea:h-thank-for-rules','demand_ideas','Worship & devotion','Thank him for a rule','Choose one house rule and tell him why you’re grateful he set it.',2,'her',10,'weekly'),
('idea:h-hand-feed-dessert','demand_ideas','Worship & devotion','Hand-feed him dessert','Feed him dessert bite by bite while you sit at his feet.',3,'her',15,'once'),
('idea:h-drink-water','demand_ideas','Body & self-care','Drink your water','Drink eight glasses of water today and send him a tick for each. Hydrated girls are good girls.',2,'her',10,'daily'),
('idea:h-skin-ritual','demand_ideas','Body & self-care','Evening skin ritual','Do your full skincare routine tonight, slowly, and tell him you did it for yourself and for him.',2,'her',10,'daily'),
('idea:h-walk','demand_ideas','Body & self-care','A 20-minute walk','Take a brisk 20-minute walk and report back how you feel.',2,'her',10,'daily'),
('idea:h-bedtime','demand_ideas','Body & self-care','In bed by his bedtime','Lights out by the time he sets. Rest is an order, not a suggestion.',2,'her',15,'daily'),
('idea:h-stretch','demand_ideas','Body & self-care','Stretch session','Ten minutes of stretching or yoga. Flexibility is useful — he’ll think of reasons.',2,'her',10,'daily'),
('idea:h-vitamins','demand_ideas','Body & self-care','Take your vitamins','Take your vitamins or medication on time and confirm it to him.',2,'her',5,'daily'),
('idea:h-smooth-for-him','demand_ideas','Body & self-care','Smooth and soft for him','Pamper yourself smooth and soft before the weekend, then tell him it’s done.',3,'her',15,'weekly'),
('idea:h-own-bath','demand_ideas','Body & self-care','A long bath for yourself','Run yourself a proper bath with music and no phone. Report one thing you enjoyed.',2,'her',15,'weekly'),
('idea:h-proper-lunch','demand_ideas','Body & self-care','Eat a proper lunch','Sit down and eat a real lunch today — no skipping, no desk crumbs. Tell him what you had.',2,'her',10,'daily'),
('idea:h-pelvic-floor','demand_ideas','Body & self-care','Pelvic floor exercises','Three short sets today. Healthy, discreet — and he’ll appreciate the dedication.',2,'her',10,'daily'),
('idea:h-screens-off','demand_ideas','Body & self-care','Screens off before bed','Phone down one hour before sleep. Read, stretch, or come and find him instead.',2,'her',15,'daily'),
('idea:h-nails-his-colour','demand_ideas','Body & self-care','Paint your nails his colour','Paint your nails in the colour he chooses and show him the result.',2,'her',15,'weekly'),
('idea:h-workout','demand_ideas','Body & self-care','Workout session','Complete a 30-minute workout of your choice and send him a glowing post-workout selfie.',2,'her',20,'daily'),
('idea:h-hair-mask','demand_ideas','Body & self-care','Hair mask night','Treat your hair to a mask or oil tonight, then let him run his fingers through it.',2,'her',10,'weekly'),
('idea:h-sleep-his-way','demand_ideas','Body & self-care','Sleep the way he likes','Sleep in what he chooses tonight — his shirt, silk, or nothing at all.',3,'her',10,'once'),
('idea:h-mirror-kindness','demand_ideas','Body & self-care','Three kind words in the mirror','Look in the mirror and say three kind things about yourself out loud. He insists.',2,'her',10,'daily'),
('idea:h-heels-at-home','demand_ideas','Dress & presentation','Heels at home','Wear heels around the house for an hour this evening. Walk slowly. He’s watching.',3,'her',15,'once'),
('idea:h-dress-for-dinner','demand_ideas','Dress & presentation','Dress up for dinner','Change into something pretty for dinner at home, even if it’s just the two of you.',2,'her',15,'once'),
('idea:h-his-outfit-choice','demand_ideas','Dress & presentation','Wear the outfit he picks','Let him choose your outfit for the day, from shoes to earrings. No negotiating.',3,'her',20,'once'),
('idea:h-matching-set','demand_ideas','Dress & presentation','Matching lingerie day','Wear a matching set under your clothes today. He may ask for proof later.',3,'her',15,'once'),
('idea:h-discreet-collar','demand_ideas','Dress & presentation','Wear your discreet day collar','Wear the necklace or bracelet that only you two know is a collar.',2,'her',10,'daily'),
('idea:h-hair-his-way','demand_ideas','Dress & presentation','Hair as he likes it','Style your hair the way he prefers today — up, down, braided, whatever he asks.',2,'her',10,'daily'),
('idea:h-inspection-ready','demand_ideas','Dress & presentation','Present for inspection','Before you go out, stand before him for inspection: outfit, hair, posture, smile.',3,'her',15,'once'),
('idea:h-stockings','demand_ideas','Dress & presentation','Stockings for the evening','Wear stockings tonight and let him notice them on his own.',3,'her',15,'once'),
('idea:h-red-lips','demand_ideas','Dress & presentation','Red lipstick','Wear red lipstick for him tonight and leave one kiss mark somewhere he’ll find it.',2,'her',10,'once'),
('idea:h-no-sweatpants','demand_ideas','Dress & presentation','No sweatpants tonight','No sweats or baggy tees tonight — wear something that makes you feel desirable.',2,'her',10,'once'),
('idea:h-his-shirt','demand_ideas','Dress & presentation','Wear his shirt','Spend the evening in one of his shirts (plus whatever keeps you comfy).',3,'her',15,'once'),
('idea:h-waiting-at-door','demand_ideas','Dress & presentation','Be ready at the door','Be dressed, made up and waiting when he arrives home — exactly as he described.',3,'her',25,'once'),
('idea:h-outfit-check','demand_ideas','Dress & presentation','Outfit check','Send him a photo of today’s outfit before you leave the house.',2,'her',5,'daily'),
('idea:h-wear-his-gift','demand_ideas','Dress & presentation','Wear his gift','Wear a piece of jewellery he gave you and touch it whenever you think of him.',2,'her',10,'daily'),
('idea:h-apron-service','demand_ideas','Dress & presentation','Dress for service','Wear an apron (or the full costume) while you serve dinner tonight.',3,'her',20,'once'),
('idea:h-barefoot','demand_ideas','Dress & presentation','Barefoot at home','No shoes or slippers in the house tonight. A little reminder of your place.',2,'her',10,'once'),
('idea:h-single-column','demand_ideas','Bondage & rope','Learn a single-column tie','Watch a rope tutorial and practise a single-column tie on your wrist or a cushion. Show him.',2,'her',20,'once'),
('idea:h-safety-shears','demand_ideas','Bondage & rope','Check the safety shears','Make sure safety shears are in the toy box and that you both know exactly where they are.',2,'her',5,'weekly'),
('idea:h-hands-behind','demand_ideas','Bondage & rope','Hands behind your back','For ten minutes, keep your hands clasped behind your back while he touches, teases or ignores you.',3,'her',20,'once'),
('idea:h-cuffs-to-dinner','demand_ideas','Bondage & rope','Wear your cuffs to dinner','Wear soft wrist cuffs through dinner at home. Unclipped — for now.',3,'her',15,'once'),
('idea:h-silk-ribbon','demand_ideas','Bondage & rope','Silk ribbon ties','Let him tie your wrists loosely with a silk ribbon for a short scene. Signal or safeword any time.',3,'her',20,'once'),
('idea:h-blindfold-wait','demand_ideas','Bondage & rope','Blindfolded waiting','Wait blindfolded on the bed for five minutes until he arrives. Listen for his footsteps.',4,'her',25,'once'),
('idea:h-rope-care','demand_ideas','Bondage & rope','Care for the rope','Untangle, inspect and neatly coil the rope. Report any fraying to him.',2,'her',10,'weekly'),
('idea:h-circulation-checks','demand_ideas','Bondage & rope','Practise circulation checks','Learn the signs of numbness and agree your check-in words with him before your next tie.',2,'her',15,'once'),
('idea:h-kneel-tied','demand_ideas','Bondage & rope','Kneel tied for him','Kneel while he ties your wrists in front of you. Hold for five minutes with regular check-ins.',4,'her',30,'once'),
('idea:h-set-up-restraints','demand_ideas','Bondage & rope','Help set up restraints','Help him set up the bed restraints and test the quick release together.',3,'her',15,'once'),
('idea:h-invisible-rope','demand_ideas','Bondage & rope','Invisible rope','He tells you not to move your hands. No rope — just obedience. Ten minutes.',3,'her',20,'once'),
('idea:h-chest-harness','demand_ideas','Bondage & rope','Learn a simple harness','Practise a simple rope chest harness with him over a few short sessions.',3,'her',30,'weekly'),
('idea:h-bondage-tape','demand_ideas','Bondage & rope','Try bondage tape','Try a short scene with proper bondage tape (never ordinary tape). Check your skin comfort after.',3,'her',20,'once'),
('idea:h-rope-aftercare','demand_ideas','Bondage & rope','Rope-mark aftercare','After a tie, rub lotion into the rope marks and tell him how it felt.',2,'her',10,'once'),
('idea:h-bondage-limits','demand_ideas','Bondage & rope','Talk bondage limits','Tell him which positions and restraints feel good, which feel scary and where your limits are.',2,'her',15,'once'),
('idea:h-tie-his-tie','demand_ideas','Bondage & rope','Tie his tie','Knot his tie each workday morning and kiss him once it’s perfect. Rope practice in disguise.',2,'her',10,'daily'),
('idea:h-three-lines','demand_ideas','Journaling & reflection','Three journal lines','Write what you did well, where you slipped and what you want from him tomorrow.',2,'her',10,'daily'),
('idea:h-gratitude-list','demand_ideas','Journaling & reflection','Gratitude list','List three things you’re grateful for in your relationship today and share one with him.',2,'her',10,'daily'),
('idea:h-submission-meaning','demand_ideas','Journaling & reflection','What submission means to me','Write a page about what submitting to him gives you. Share it when you’re ready.',2,'her',25,'once'),
('idea:h-write-fantasy','demand_ideas','Journaling & reflection','Write a fantasy','Add a fantasy to the Fantasy journal — mood, setting, what you’d like him to do. Suggestive, not a script.',3,'her',20,'weekly'),
('idea:h-weekly-review','demand_ideas','Journaling & reflection','Weekly review','Rate your week as his: obedience, service, self-care. One thing to improve, one thing to celebrate.',2,'her',20,'weekly'),
('idea:h-limits-review','demand_ideas','Journaling & reflection','Review your limits','Re-read your hard nos and ask-first limits, and update anything that’s changed.',2,'her',15,'weekly'),
('idea:h-scene-reflection','demand_ideas','Journaling & reflection','Reflect on the last scene','Write what you loved, what you’d change and how you felt afterwards.',2,'her',15,'once'),
('idea:h-rate-desires','demand_ideas','Journaling & reflection','Rate five desires','Rate five new items in your Desire profile so he knows what to plan.',2,'her',15,'once'),
('idea:h-future-letter','demand_ideas','Journaling & reflection','Letter to future you','Write to yourself one year from now about the wife and submissive you want to be.',2,'her',25,'once'),
('idea:h-rules-feedback','demand_ideas','Journaling & reflection','Feedback on the rules','Write honestly which rule feels easy, which feels hard and which you’d like added.',2,'her',15,'weekly'),
('idea:h-share-check-in','demand_ideas','Journaling & reflection','Share a check-in','Update your mood and wants in Check in so he can see how you’re doing.',2,'her',10,'daily'),
('idea:h-proud-moment','demand_ideas','Journaling & reflection','Proud moment','Write one moment today you felt proud of yourself — as his, and as you.',2,'her',10,'daily'),
('idea:h-name-the-wobble','demand_ideas','Journaling & reflection','Name what unsettled you','If anything unsettled you today, name it gently and tell him what would help.',2,'her',10,'daily'),
('idea:h-leave-love-note','demand_ideas','Journaling & reflection','Leave him a love note','Write him a short love note in the app. Sweet, cheeky or both.',2,'her',10,'daily'),
('idea:h-dream-evening','demand_ideas','Journaling & reflection','Describe your dream evening','Describe your perfect evening with him — in mood and feeling rather than detail.',3,'her',15,'once'),
('idea:h-monthly-goal','demand_ideas','Journaling & reflection','Set a goal for the month','Choose one personal goal for the month and ask him to hold you to it.',2,'her',15,'once'),
('idea:h-secretary','demand_ideas','Roleplay','Be his secretary','Answer his “calls,” fetch his coffee and manage his schedule tonight. Skirt, glasses, attitude.',3,'her',25,'once'),
('idea:h-strangers-bar','demand_ideas','Roleplay','Strangers at the bar','Meet him out (or in the kitchen) as if you’d never met. Let him win you over.',3,'her',30,'once'),
('idea:h-new-maid','demand_ideas','Roleplay','The new maid','Play the new maid eager to impress the master of the house. Mistakes will be noted.',3,'her',25,'once'),
('idea:h-teachers-pet','demand_ideas','Roleplay','Teacher’s pet','Play the student who badly needs extra credit. Bring him your homework. Be convincing.',3,'her',25,'once'),
('idea:h-nurse-visit','demand_ideas','Roleplay','The nurse’s visit','Play the attentive nurse giving him a very thorough check-up. Bedside manner counts.',3,'her',25,'once'),
('idea:h-princess-guard','demand_ideas','Roleplay','Princess and her guard','Play a spoiled princess who must learn to obey her strict new guard.',3,'her',25,'once'),
('idea:h-job-interview','demand_ideas','Roleplay','Interview for the role','Interview for the position of his wife all over again. He asks the questions; you sell yourself.',2,'her',20,'once'),
('idea:h-spa-therapist','demand_ideas','Roleplay','His private spa therapist','Towels, oils, soft music and a very attentive massage. Tips are at his discretion.',2,'her',25,'once'),
('idea:h-captured-spy','demand_ideas','Roleplay','Captured spy','Play a spy caught snooping. He interrogates; you hold out as long as you can. Your safeword stays real.',4,'her',30,'once'),
('idea:h-photographers-muse','demand_ideas','Roleplay','Photographer’s muse','He’s the photographer, you’re the model taking direction. Tasteful poses, private photos only.',3,'her',20,'once'),
('idea:h-first-date-redo','demand_ideas','Roleplay','Recreate your first date','Recreate your first date as closely as you can — but this time he’s in charge.',2,'her',25,'once'),
('idea:h-secret-admirer','demand_ideas','Roleplay','Secret admirer','Leave him anonymous notes all day as a secret admirer. Reveal yourself tonight.',2,'her',20,'once'),
('idea:h-performance-review','demand_ideas','Roleplay','Performance review','He’s the boss, you’re the employee called in for a review. Expect consequences — or a promotion.',3,'her',25,'once'),
('idea:h-personal-trainer','demand_ideas','Roleplay','Personal trainer','He coaches you through a workout and accepts no excuses. Praise for effort, extra reps for attitude.',3,'her',20,'once'),
('idea:h-pet-adoption','demand_ideas','Roleplay','Adopted pet','Role-play your first day as his newly adopted pet: meeting, naming and learning the house rules.',3,'her',25,'once'),
('idea:h-write-the-scene','demand_ideas','Roleplay','Write the scene','Write a short roleplay premise for him — characters and mood — and let him direct it.',2,'her',20,'weekly'),
('idea:r-full-massage','reward_ideas','Pampering','Full-body massage','An hour-long massage from him with warm oil, soft music and zero expectations.',2,'her',60,null),
('idea:r-breakfast-in-bed','reward_ideas','Pampering','Breakfast in bed','He brings breakfast to you in bed — coffee exactly right, a flower on the tray.',2,'her',30,null),
('idea:r-bath-drawn','reward_ideas','Pampering','A bath drawn for you','He runs your bath, lights candles, brings a drink and leaves you to soak like a queen.',2,'her',25,null),
('idea:r-hair-brushing','reward_ideas','Pampering','Hair brushing session','Twenty minutes of slow hair brushing and scalp massage while you melt.',2,'her',20,null),
('idea:r-foot-spa','reward_ideas','Pampering','Foot spa night','He soaks, scrubs and massages your feet. You just sit there looking pretty.',2,'her',30,null),
('idea:r-lie-in','reward_ideas','Pampering','A lie-in','Sleep as late as you like while he handles the whole morning.',2,'her',40,null),
('idea:r-salon-nails','reward_ideas','Pampering','Salon nails, his treat','A salon manicure or pedicure, booked and paid for by him.',2,'her',60,null),
('idea:r-face-mask','reward_ideas','Pampering','Face-mask night','He applies your face mask, then rubs your shoulders while it sets.',2,'her',20,null),
('idea:r-no-chores-day','reward_ideas','Pampering','A day off chores','Every chore you’d normally do today, he does instead.',2,'her',70,null),
('idea:r-spa-day','reward_ideas','Pampering','Spa day','A booked spa day — or a home spa he sets up with towels, oils and treats.',2,'her',120,null),
('idea:r-lotion-rubdown','reward_ideas','Pampering','Lotion rub-down','He smooths lotion into your skin, slowly, everywhere you point.',3,'her',25,null),
('idea:r-dinner-cooked','reward_ideas','Pampering','Dinner cooked for you','He cooks the dinner of your choice and serves you like you’re the one being worshipped.',2,'her',40,null),
('idea:r-guarded-nap','reward_ideas','Pampering','A guarded nap','An afternoon nap in his arms, phones off, no interruptions allowed.',2,'her',15,null),
('idea:r-reading-hour','reward_ideas','Pampering','Uninterrupted reading hour','An hour with your book and a cup of tea while he keeps the world away.',2,'her',15,null),
('idea:r-pyjama-day','reward_ideas','Pampering','Pyjama day','A full day in pyjamas, snacks delivered, your choice of shows.',2,'her',50,null),
('idea:r-favourite-restaurant','reward_ideas','Dates & outings','Dinner at your favourite restaurant','He books, he drives, he pays — and you get to order dessert first.',2,'her',90,null),
('idea:r-cinema','reward_ideas','Dates & outings','Cinema date, your pick','Your film, your seats, his popcorn budget.',2,'her',40,null),
('idea:r-picnic','reward_ideas','Dates & outings','Picnic date','He packs a picnic and takes you somewhere pretty.',2,'her',50,null),
('idea:r-dancing','reward_ideas','Dates & outings','A night out dancing','A night of dancing together — and he’s not allowed to sit down early.',2,'her',70,null),
('idea:r-weekend-away','reward_ideas','Dates & outings','Weekend away','A weekend away somewhere you choose. He plans every detail.',2,'her',200,null),
('idea:r-surprise-date','reward_ideas','Dates & outings','Surprise date','He plans a date you know nothing about until you arrive.',2,'her',80,null),
('idea:r-gallery','reward_ideas','Dates & outings','Gallery or museum afternoon','An afternoon wandering a gallery or museum, hand in hand.',2,'her',40,null),
('idea:r-stargazing','reward_ideas','Dates & outings','Stargazing night','A blanket, a flask and the night sky. He brings the snacks.',2,'her',30,null),
('idea:r-hotel-night','reward_ideas','Dates & outings','Hotel night','A night in a hotel just for the two of you. Pack something lovely.',3,'her',150,null),
('idea:r-cocktail-bar','reward_ideas','Dates & outings','Candlelit drinks date','Dress up and let him take you somewhere candlelit for cocktails or mocktails.',2,'her',60,null),
('idea:r-shopping-trip','reward_ideas','Dates & outings','Shopping trip with him','He comes shopping with you — patient, opinionated in a good way, and carrying the bags.',2,'her',60,null),
('idea:r-sunrise-walk','reward_ideas','Dates & outings','Sunrise walk','He wakes you early for a sunrise walk and a hot coffee.',2,'her',25,null),
('idea:r-class-together','reward_ideas','Dates & outings','Take a class together','A cooking, pottery or dance class of your choice, side by side.',2,'her',80,null),
('idea:r-lingerie-shopping','reward_ideas','Dates & outings','Lingerie shopping date','You choose, he approves, he pays. Private fashion show later.',3,'her',100,null),
('idea:r-late-drive','reward_ideas','Dates & outings','Late-night drive','A late-night drive with your playlist and no destination.',2,'her',20,null),
('idea:r-brat-pass','reward_ideas','Privileges & passes','Brat pass','One evening of backchat without consequences. Use it wisely, brat.',3,'her',40,null),
('idea:r-skip-task','reward_ideas','Privileges & passes','Skip one task','Skip one Good Girl task of your choice, no penalty.',2,'her',30,null),
('idea:r-choose-dinner','reward_ideas','Privileges & passes','Choose dinner','You choose tonight’s dinner — no vetoes.',2,'her',15,null),
('idea:r-remote-control','reward_ideas','Privileges & passes','Control of the remote','The remote is yours for the whole evening.',2,'her',15,null),
('idea:r-one-veto','reward_ideas','Privileges & passes','One veto','Veto one of his instructions this week, no questions asked. (Safewords never cost points.)',3,'her',50,null),
('idea:r-halve-penance','reward_ideas','Privileges & passes','Penance cut in half','Halve one penance that hasn’t been served yet.',3,'her',60,null),
('idea:r-furniture-privileges','reward_ideas','Privileges & passes','Furniture privileges','Sit wherever you like tonight without asking first.',2,'her',20,null),
('idea:r-late-bedtime','reward_ideas','Privileges & passes','Late bedtime','Stay up as late as you like tonight.',2,'her',15,null),
('idea:r-speak-freely','reward_ideas','Privileges & passes','Speak freely','One evening where protocol relaxes and you can say anything, no titles needed.',2,'her',30,null),
('idea:r-pick-the-scene','reward_ideas','Privileges & passes','You pick the scene','You choose what kind of scene happens next — within both your limits.',3,'her',70,null),
('idea:r-permission-pass','reward_ideas','Privileges & passes','Permission pass','One release of your choosing during your next denial period.',4,'her',80,null),
('idea:r-his-side-of-bed','reward_ideas','Privileges & passes','His side of the bed','Claim his side of the bed for the night.',2,'her',10,null),
('idea:r-protocol-day-off','reward_ideas','Privileges & passes','A day off protocol','A full day with no titles, no kneeling and no asking. Just partners.',2,'her',60,null),
('idea:r-cancel-a-plan','reward_ideas','Privileges & passes','Get out of one plan','Skip one social obligation you’d rather avoid; he makes the excuse.',2,'her',50,null),
('idea:r-he-serves-you','reward_ideas','Privileges & passes','He serves you for an hour','For one hour he takes your instructions (within his limits). Enjoy the view from up there.',3,'her',100,null),
('idea:r-long-tease','reward_ideas','Kinky treats','A long tease session','Half an hour of him teasing you exactly how you like it — and he decides how it ends.',4,'her',60,null),
('idea:r-choose-new-toy','reward_ideas','Kinky treats','Choose a new toy','Pick a new toy from the shop of your choice; he buys it and plans its debut.',3,'her',80,null),
('idea:r-praise-session','reward_ideas','Kinky treats','Praise session','Ten minutes of him telling you, in loving detail, exactly what a good girl you are.',3,'her',25,null),
('idea:r-blindfold-evening','reward_ideas','Kinky treats','Blindfold evening','A sensual blindfolded evening — taste, touch, temperature — curated entirely by him.',3,'her',60,null),
('idea:r-kneel-beside-him','reward_ideas','Kinky treats','Kneel beside him all evening','Spend the evening on a cushion at his side, his hand in your hair.',3,'her',30,null),
('idea:r-collar-overnight','reward_ideas','Kinky treats','Sleep in your collar','Sleep in your play collar tonight — a reminder that you’re his until morning.',3,'her',30,null),
('idea:r-tie-me-up','reward_ideas','Kinky treats','Be tied up','A rope or cuff scene of your choosing, with plenty of check-ins.',4,'her',70,null),
('idea:r-whispered-plans','reward_ideas','Kinky treats','Whispers in your ear','He whispers everything he plans to do with you — then makes you wait.',3,'her',30,null),
('idea:r-ordered-around','reward_ideas','Kinky treats','Be ordered around','An evening of firm, focused commands — exactly the dominance you crave.',4,'her',50,null),
('idea:r-dress-him-up','reward_ideas','Kinky treats','Dress him up','He wears the outfit you choose for a scene. Yes, really.',3,'her',50,null),
('idea:r-boudoir-shoot','reward_ideas','Kinky treats','Private boudoir shoot','He photographs you in something gorgeous. Private, deletable and yours to approve.',3,'her',70,null),
('idea:r-permission-to-finish','reward_ideas','Kinky treats','Permission to finish','Cash in for his permission to finish — at a moment he chooses.',4,'her',60,null),
('idea:r-kissed-all-over','reward_ideas','Kinky treats','Kissed all over','He kisses you slowly from head to toe, missing nothing, rushing nothing.',3,'her',40,null),
('idea:r-leash-evening','reward_ideas','Kinky treats','Leash evening','Your leash, his hand and a whole evening as his pampered pet.',3,'her',50,null),
('idea:r-surprise-scene','reward_ideas','Kinky treats','Surprise scene','He plans a scene in secret, within your limits, and springs it on you.',4,'her',90,null),
('idea:r-flowers','reward_ideas','Gifts','Fresh flowers','A bouquet chosen by him, delivered or carried home.',2,'her',30,null),
('idea:r-chocolates','reward_ideas','Gifts','Your favourite chocolates','A box of your favourite chocolates — no sharing required.',2,'her',15,null),
('idea:r-new-book','reward_ideas','Gifts','A new book','Any book you want, placed in your hands.',2,'her',25,null),
('idea:r-lingerie-he-picks','reward_ideas','Gifts','Lingerie he picks','He chooses a lingerie set for you and gift-wraps it.',3,'her',90,null),
('idea:r-jewellery','reward_ideas','Gifts','A piece of jewellery','A necklace, bracelet or charm he chooses to mark the occasion.',2,'her',150,null),
('idea:r-day-collar','reward_ideas','Gifts','A discreet day collar','An everyday collar — necklace or bracelet — that only you two will recognise.',3,'her',120,null),
('idea:r-perfume','reward_ideas','Gifts','Perfume','A bottle of your favourite perfume, or a new one he thinks suits you.',2,'her',80,null),
('idea:r-luxury-candle','reward_ideas','Gifts','Luxury candle','A beautiful candle for your bath or bedside.',2,'her',20,null),
('idea:r-letter-from-him','reward_ideas','Gifts','A handwritten letter from him','A real letter about why he loves having your heart in his hands.',2,'her',20,null),
('idea:r-silk-sleepwear','reward_ideas','Gifts','Silk sleepwear','Silk pyjamas or a robe that feels like a treat every time you wear it.',2,'her',70,null),
('idea:r-leather-cuffs','reward_ideas','Gifts','Leather cuffs','A pair of quality lined leather cuffs, comfortable and beautiful.',3,'her',80,null),
('idea:r-playlist','reward_ideas','Gifts','A playlist made for you','A playlist he makes just for you — songs that remind him of you.',2,'her',10,null),
('idea:r-plant','reward_ideas','Gifts','A plant for your space','A pretty plant for your corner of the house.',2,'her',25,null),
('idea:r-subscription','reward_ideas','Gifts','A month of a subscription','A month of the streaming, beauty-box or app subscription you’ve been eyeing.',2,'her',50,null),
('idea:r-engraved-keepsake','reward_ideas','Gifts','Something engraved','A small keepsake engraved with a private word only you two understand.',2,'her',130,null),
('idea:r-boss-secretary','reward_ideas','Roleplay scenes','Boss and secretary','A full office roleplay. You decide whether you’re in trouble or getting a raise.',3,'her',60,null),
('idea:r-hotel-stranger','reward_ideas','Roleplay scenes','Stranger at the hotel bar','He plays a stranger who can’t take his eyes off you. You decide how hard to get.',3,'her',80,null),
('idea:r-strict-teacher','reward_ideas','Roleplay scenes','Strict teacher','He plays the strict teacher; you play the student who never does her homework.',3,'her',60,null),
('idea:r-royal-court','reward_ideas','Roleplay scenes','Princess and her captain','Princess and her captain of the guard — he protects, commands and claims.',3,'her',60,null),
('idea:r-doctor-appointment','reward_ideas','Roleplay scenes','Doctor’s appointment','A very thorough, very professional “examination.” Paper gown optional.',3,'her',60,null),
('idea:r-pirate-captive','reward_ideas','Roleplay scenes','Pirate and noble lady','He’s the pirate captain; you’re the lady who swears she’ll never yield.',3,'her',70,null),
('idea:r-vampire','reward_ideas','Roleplay scenes','Vampire seduction','A gothic scene: candlelight, his slow seduction, your resistance melting.',3,'her',70,null),
('idea:r-pet-adoption-scene','reward_ideas','Roleplay scenes','Pet adoption scene','Be adopted as his new pet, with naming, a collar and first lessons.',3,'her',60,null),
('idea:r-tickle-interrogation','reward_ideas','Roleplay scenes','Tickle interrogation','You’re the spy, he’s the interrogator, and tickles are his tools. Your safeword stays real.',4,'her',70,null),
('idea:r-photographer-model','reward_ideas','Roleplay scenes','Photographer and model','He directs you through a private shoot — demanding and admiring in equal measure.',3,'her',50,null),
('idea:r-maid-and-master','reward_ideas','Roleplay scenes','Maid and master','You play the new maid; he’s very particular about how things are done.',3,'her',60,null),
('idea:r-your-fantasy','reward_ideas','Roleplay scenes','Your fantasy, his direction','Pick any fantasy from your journal; he sets it up within both your limits.',4,'her',100,null),
('idea:r-first-meeting','reward_ideas','Roleplay scenes','First-meeting redo','Replay the night you met — with the ending you wish you’d had.',2,'her',50,null),
('idea:r-indecent-proposal','reward_ideas','Roleplay scenes','The wealthy stranger’s offer','A wealthy stranger (him) makes you an indecent offer for one evening. Accept or negotiate.',3,'her',70,null),
('idea:r-knight-and-lady','reward_ideas','Roleplay scenes','Knight and lady','A courtly scene: he earns your favour, then claims his reward.',2,'her',50,null),
('idea:r-warm-up-spanking','reward_ideas','Impact & sensation','Playful warm-up spanking','A sensual hand spanking with plenty of warm-up, rubbing and praise.',3,'her',40,null),
('idea:r-ice-and-warmth','reward_ideas','Impact & sensation','Ice and warmth','He alternates an ice cube and warm hands (or body-safe massage-candle wax) across your skin.',3,'her',50,null),
('idea:r-feather-tease','reward_ideas','Impact & sensation','Feather tease','A long, slow feather tease while you’re blindfolded and told not to move.',3,'her',30,null),
('idea:r-flogger','reward_ideas','Impact & sensation','Flogger session','A rhythmic, thuddy flogging on your back and shoulders, building slowly, with check-ins.',4,'her',70,null),
('idea:r-paddle-play','reward_ideas','Impact & sensation','Paddle play','A short paddle session with warm-up, check-ins and lots of soothing after.',4,'her',60,null),
('idea:r-nail-scratches','reward_ideas','Impact & sensation','Scratches and nails','He drags his nails slowly across your back and thighs. Shivers guaranteed.',3,'her',25,null),
('idea:r-hair-hold','reward_ideas','Impact & sensation','Firm hair holding','He holds your hair firmly at the base while kissing you — confident, at your pace.',3,'her',30,null),
('idea:r-pinwheel','reward_ideas','Impact & sensation','Pinwheel tingles','A Wartenberg wheel rolled lightly across your skin while you hold still.',3,'her',40,null),
('idea:r-counted-treat-spanks','reward_ideas','Impact & sensation','Counted spanks you ask for','Fun, counted spanks you request, with your thank-yous and lots of praise.',4,'her',50,null),
('idea:r-temperature-stones','reward_ideas','Impact & sensation','Temperature play','Warm massage stones and cool metal in a slow, dreamy sensation scene.',3,'her',50,null),
('idea:r-tickle-restrained','reward_ideas','Impact & sensation','Restrained tickling','Gently restrained tickling until you beg. A tap-out or safeword stops it instantly.',3,'her',30,null),
('idea:r-soft-nibbles','reward_ideas','Impact & sensation','Soft nibbles','Gentle nibbles along your neck and shoulders — no lasting marks, just goosebumps.',3,'her',25,null),
('idea:r-sensory-deprivation','reward_ideas','Impact & sensation','Sensory deprivation','Blindfold plus headphones while he chooses every sensation. Your hand signal is agreed first.',4,'her',70,null),
('idea:r-fur-and-leather','reward_ideas','Impact & sensation','Fur and leather','Soft fur and smooth leather traced across your skin while you’re blindfolded.',2,'her',30,null),
('idea:r-crop-taps','reward_ideas','Impact & sensation','Riding-crop taps','Light, precise crop taps with warm-up and frequent check-ins.',4,'her',60,null),
('idea:r-cuddle-hour','reward_ideas','Aftercare & cuddles','An hour of cuddles','A full hour of cuddling, no phones, no agenda.',2,'her',20,null),
('idea:r-aftercare-basket','reward_ideas','Aftercare & cuddles','Your own aftercare basket','He builds you a basket: blanket, snacks, water, lotion and a plushie.',2,'her',40,null),
('idea:r-big-spoon','reward_ideas','Aftercare & cuddles','Held all night','He holds you all night as big spoon. No rolling away.',2,'her',15,null),
('idea:r-gentle-debrief','reward_ideas','Aftercare & cuddles','Gentle debrief','Tea, a blanket and a slow talk about how the last scene felt for you.',2,'her',15,null),
('idea:r-movie-cuddles','reward_ideas','Aftercare & cuddles','Movie and cuddles','Your film, his arms, and a blanket fort if you want one.',2,'her',20,null),
('idea:r-reassurance','reward_ideas','Aftercare & cuddles','Praise and reassurance','Ten minutes of him telling you how proud he is and how loved you are.',2,'her',15,null),
('idea:r-hot-chocolate','reward_ideas','Aftercare & cuddles','Hot chocolate in bed','He makes you a hot chocolate and brings it to you in bed.',2,'her',10,null),
('idea:r-bath-together','reward_ideas','Aftercare & cuddles','Bath together','A warm bath together where he washes your hair and holds you.',2,'her',30,null),
('idea:r-blanket-burrito','reward_ideas','Aftercare & cuddles','Blanket burrito','He bundles you up in a blanket and holds you close until you’re calm.',2,'her',10,null),
('idea:r-forehead-kisses','reward_ideas','Aftercare & cuddles','Forehead kisses on demand','For one evening, forehead kisses whenever you ask.',2,'her',10,null),
('idea:r-kitchen-slow-dance','reward_ideas','Aftercare & cuddles','Slow dance in the kitchen','Your song, his arms, a slow dance in the kitchen.',2,'her',15,null),
('idea:r-lazy-morning','reward_ideas','Aftercare & cuddles','Lazy morning in bed','A whole slow morning in bed together, breakfast brought in.',2,'her',40,null),
('idea:r-pillow-talk','reward_ideas','Aftercare & cuddles','Pillow talk night','Lights low; he asks you questions and listens to every answer.',2,'her',15,null),
('idea:r-afternoon-nap','reward_ideas','Aftercare & cuddles','Afternoon nap together','Curl up together for an unhurried afternoon nap.',2,'her',15,null),
('idea:r-keepsake-note','reward_ideas','Aftercare & cuddles','A note to keep','After a scene he writes what you mean to him — a note for you to keep.',2,'her',15,null),
('idea:p-hundred-lines','penance_ideas','Lines & writing','Write 100 lines','Write “I will listen the first time” 100 times by hand, neatly. Messy lines are rewritten.',3,'her',null,null),
('idea:p-fifty-gratitude-lines','penance_ideas','Lines & writing','Fifty grateful lines','Write “I am grateful for my rules” 50 times, sign it with your title and present it on your knees.',2,'her',null,null),
('idea:p-essay','penance_ideas','Lines & writing','A 300-word essay','Write 300 words on why the rule you broke matters and how you’ll keep it.',2,'her',null,null),
('idea:p-formal-apology-letter','penance_ideas','Lines & writing','Formal apology letter','Handwrite a formal letter of apology and read it aloud to him.',2,'her',null,null),
('idea:p-copy-rules','penance_ideas','Lines & writing','Copy out the house rules','Copy the house rules out by hand three times.',2,'her',null,null),
('idea:p-neatest-handwriting','penance_ideas','Lines & writing','Lines in your neatest hand','Write 30 lines in your very best handwriting. One smudge and the page starts again.',3,'her',null,null),
('idea:p-ten-reasons','penance_ideas','Lines & writing','Ten reasons list','List ten sincere reasons why obedience makes you happier — one per line.',2,'her',null,null),
('idea:p-typed-lines','penance_ideas','Lines & writing','Typed lines, no copy-paste','Type 50 lines in a message to him, each one typed fresh. He’ll know if you paste.',3,'her',null,null),
('idea:p-prevention-plan','penance_ideas','Lines & writing','Write your prevention plan','Write exactly what you’ll do next time to avoid the same slip.',2,'her',null,null),
('idea:p-kneeling-lines','penance_ideas','Lines & writing','Lines while kneeling','Write 25 lines kneeling at the coffee table. A cushion is allowed — comfort first.',3,'her',null,null),
('idea:p-define-term','penance_ideas','Lines & writing','Define the term','Write a paragraph defining a D/s term he chooses and how it applies to you.',2,'her',null,null),
('idea:p-letter-to-brat','penance_ideas','Lines & writing','Letter to your bratty self','Write a cheeky but sincere letter to your bratty self explaining why she needs to behave.',2,'her',null,null),
('idea:p-daily-lines-week','penance_ideas','Lines & writing','Daily lines for a week','Write 10 lines every day for a week. A missed day doubles the next one.',3,'her',null,null),
('idea:p-recite-rule','penance_ideas','Lines & writing','Recite from memory','Memorise the rule you broke word for word and recite it to him three times.',2,'her',null,null),
('idea:p-corner-ten','penance_ideas','Corner & stillness','Ten minutes in the corner','Stand facing the corner, hands behind your back, for ten quiet minutes.',3,'her',null,null),
('idea:p-corner-kneel','penance_ideas','Corner & stillness','Kneel in the corner','Kneel on a cushion facing the corner for five minutes, then thank him.',3,'her',null,null),
('idea:p-corner-reflection','penance_ideas','Corner & stillness','Corner time with reflection','Ten minutes in the corner thinking about what you did. Afterwards, tell him what you concluded.',3,'her',null,null),
('idea:p-still-chair','penance_ideas','Corner & stillness','Sit perfectly still','Sit on a hard chair, hands in your lap, for ten minutes without fidgeting.',2,'her',null,null),
('idea:p-wall-stand','penance_ideas','Corner & stillness','Stand by the wall','Stand with your back to the wall in a position he chooses for five minutes.',3,'her',null,null),
('idea:p-quiet-time-out','penance_ideas','Corner & stillness','Quiet time-out','Fifteen minutes alone with no phone, no book and no music. Just you and your thoughts.',2,'her',null,null),
('idea:p-hold-the-book','penance_ideas','Corner & stillness','Hold the book','Hold a light book flat on your palms for five minutes. Drop it and you start again.',3,'her',null,null),
('idea:p-silent-kneeling','penance_ideas','Corner & stillness','Silent kneeling','Kneel silently at his feet for ten minutes while he reads. Not a word.',3,'her',null,null),
('idea:p-statue','penance_ideas','Corner & stillness','Statue game','Be his statue for five minutes in a pose he chooses. Every wobble adds a minute.',3,'her',null,null),
('idea:p-hands-on-head','penance_ideas','Corner & stillness','Hands on head','Stand with your hands on your head for five minutes while he explains your mistake.',3,'her',null,null),
('idea:p-wait-dismissed','penance_ideas','Corner & stillness','Wait to be dismissed','After your scolding, hold your waiting position until he dismisses you (within reason).',3,'her',null,null),
('idea:p-early-bedtime','penance_ideas','Corner & stillness','Early bedtime','Go to bed thirty minutes early tonight — quietly, thinking about it.',2,'her',null,null),
('idea:p-corner-count','penance_ideas','Corner & stillness','Corner and count','Face the corner and count slowly to 300. Lose count and you start over.',3,'her',null,null),
('idea:p-blindfold-stillness','penance_ideas','Corner & stillness','Blindfolded stillness','Sit still, blindfolded, for five minutes with only his voice for company. Signal any time.',4,'her',null,null),
('idea:p-phone-confiscated','penance_ideas','Loss of privileges','No phone tonight','Hand him your phone for the evening (emergencies excepted).',3,'her',null,null),
('idea:p-floor-only','penance_ideas','Loss of privileges','Floor only tonight','No sofa for you tonight — a cushion on the floor at his feet.',3,'her',null,null),
('idea:p-no-dessert','penance_ideas','Loss of privileges','No dessert','No dessert or sweet treats for the day.',2,'her',null,null),
('idea:p-no-social-media','penance_ideas','Loss of privileges','No social media','No scrolling social media for 24 hours.',3,'her',null,null),
('idea:p-release-revoked','penance_ideas','Loss of privileges','Release revoked','No release for three days. Begging is noted, not answered.',4,'her',null,null),
('idea:p-no-shows','penance_ideas','Loss of privileges','No shows tonight','No TV or streaming tonight. Find something useful to do instead.',2,'her',null,null),
('idea:p-he-picks-clothes','penance_ideas','Loss of privileges','He picks your clothes','He chooses your outfits for the next two days.',3,'her',null,null),
('idea:p-rewards-frozen','penance_ideas','Loss of privileges','Rewards frozen','No reward claims for three days.',3,'her',null,null),
('idea:p-no-cuddles-initiated','penance_ideas','Loss of privileges','Cuddles on his terms','No cuddles started by you tonight; he decides when you’re forgiven.',3,'her',null,null),
('idea:p-pet-name-withheld','penance_ideas','Loss of privileges','Pet name withheld','He stops using your pet name until you’ve earned it back.',2,'her',null,null),
('idea:p-no-treat-drink','penance_ideas','Loss of privileges','No treat drink','Your fancy coffee or treat drink is off the menu for two days.',2,'her',null,null),
('idea:p-lose-playlist','penance_ideas','Loss of privileges','Lose the playlist','He chooses all the music in the car and the house for the weekend.',2,'her',null,null),
('idea:p-curfew','penance_ideas','Loss of privileges','Curfew','Home by the time he sets and in bed by his bedtime for three days.',3,'her',null,null),
('idea:p-brat-pass-void','penance_ideas','Loss of privileges','Brat passes confiscated','Any saved brat passes are void, and backchat costs double this week.',3,'her',null,null),
('idea:p-dishes-week','penance_ideas','Chores & service','Dishes for a week','Every dish is yours for seven days.',2,'her',null,null),
('idea:p-scrub-bathroom','penance_ideas','Chores & service','Scrub the bathroom','Clean the bathroom top to bottom, then present it for inspection.',2,'her',null,null),
('idea:p-laundry-duty','penance_ideas','Chores & service','Laundry duty','Wash, fold and put away all the laundry this weekend.',2,'her',null,null),
('idea:p-wash-his-car','penance_ideas','Chores & service','Wash his car','Hand-wash his car inside and out.',2,'her',null,null),
('idea:p-clean-fridge','penance_ideas','Chores & service','Clean out the fridge','Empty, wipe down and reorganise the fridge.',2,'her',null,null),
('idea:p-polish-all-shoes','penance_ideas','Chores & service','Polish all his shoes','Polish every pair of his shoes, kneeling while you work.',3,'her',null,null),
('idea:p-scrub-floor','penance_ideas','Chores & service','Scrub the floor','Mop or scrub the kitchen floor by hand, carefully.',3,'her',null,null),
('idea:p-iron-sheets','penance_ideas','Chores & service','Change and iron the sheets','Change the bed and iron the pillowcases. Hospital corners, please.',2,'her',null,null),
('idea:p-yard-work','penance_ideas','Chores & service','An hour of yard work','An hour of weeding, sweeping or garden tidying.',2,'her',null,null),
('idea:p-errand-duty','penance_ideas','Chores & service','Errand duty','Run all of his errands this weekend, cheerfully.',2,'her',null,null),
('idea:p-cook-three-nights','penance_ideas','Chores & service','Cook dinner three nights','Cook dinner three nights this week — his choice of menu.',2,'her',null,null),
('idea:p-wait-on-him','penance_ideas','Chores & service','Wait on him all evening','Serve him the whole evening: drinks, snacks, slippers, every whim.',3,'her',null,null),
('idea:p-declutter','penance_ideas','Chores & service','Declutter a cupboard','Pick the messiest drawer or cupboard and make it perfect.',2,'her',null,null),
('idea:p-white-glove','penance_ideas','Chores & service','White-glove inspection','Clean a room he chooses; he inspects with a white glove. Fail, and you go again.',3,'her',null,null),
('idea:p-titles-every-sentence','penance_ideas','Protocol tightening','Titles in every sentence','For 24 hours, every sentence to him ends with his title.',3,'her',null,null),
('idea:p-permission-for-everything','penance_ideas','Protocol tightening','Ask permission for everything','For one evening, ask before you sit, drink, use your phone or leave the room.',4,'her',null,null),
('idea:p-kneel-to-speak','penance_ideas','Protocol tightening','Kneel to speak','For the evening, kneel before you speak to him. Cushions allowed.',4,'her',null,null),
('idea:p-eyes-lowered','penance_ideas','Protocol tightening','Eyes lowered','For an evening, keep your eyes lowered unless he tells you to look at him.',3,'her',null,null),
('idea:p-formal-speech','penance_ideas','Protocol tightening','Formal speech','No slang, no swearing and no sarcasm for 24 hours.',3,'her',null,null),
('idea:p-hourly-check-ins','penance_ideas','Protocol tightening','Hourly check-ins','Message him every waking hour tomorrow with what you’re doing.',3,'her',null,null),
('idea:p-collar-all-day','penance_ideas','Protocol tightening','Collar all day at home','Wear your collar at home all day as a reminder of your place.',3,'her',null,null),
('idea:p-strict-greeting','penance_ideas','Protocol tightening','Strict greeting protocol','For a week, greet him at the door on your knees (cushion allowed) every day.',3,'her',null,null),
('idea:p-ask-to-eat','penance_ideas','Protocol tightening','Ask to eat','Ask his permission before every meal and snack for a day.',3,'her',null,null),
('idea:p-positions-on-demand','penance_ideas','Protocol tightening','Positions on demand','For the evening, whenever he names a position you take it immediately.',4,'her',null,null),
('idea:p-third-person','penance_ideas','Protocol tightening','Speak in the third person','For an evening, call yourself “your good girl” (or your title) instead of “I.”',3,'her',null,null),
('idea:p-bedtime-report','penance_ideas','Protocol tightening','Bedtime behaviour report','Every night for a week, give him an honest report of your behaviour before bed.',2,'her',null,null),
('idea:p-serve-first-week','penance_ideas','Protocol tightening','He’s served first all week','For a week he’s served first at every meal and you wait for permission to eat.',3,'her',null,null),
('idea:p-floor-protocol','penance_ideas','Protocol tightening','Floor protocol','Sit only on the floor or a cushion in his presence for the evening.',4,'her',null,null),
('idea:p-counted-hand','penance_ideas','Discipline (impact, always with safeword)','Counted hand spanking','Ten counted hand spanks over his knee after a warm-up. Thank him for each. Your safeword stops everything.',4,'her',null,null),
('idea:p-paddle-five','penance_ideas','Discipline (impact, always with safeword)','Five with the paddle','Five measured paddle swats after warm-up. Count aloud. Your safeword is always honoured.',4,'her',null,null),
('idea:p-otk-lecture','penance_ideas','Discipline (impact, always with safeword)','Over-the-knee lecture','Lie over his knee while he explains exactly why you’re there. Swats optional; safeword always.',3,'her',null,null),
('idea:p-hairbrush','penance_ideas','Discipline (impact, always with safeword)','Hairbrush swats','Six swats with a flat hairbrush after a warm-up, with a check-in halfway. Red means stop.',4,'her',null,null),
('idea:p-crop-per-eyeroll','penance_ideas','Discipline (impact, always with safeword)','A crop tap per eye roll','One light crop tap for each eye roll this week, counted, with a check-in after each set.',4,'her',null,null),
('idea:p-bent-over-bed','penance_ideas','Discipline (impact, always with safeword)','Bent over the bed','Bend over the bed for ten firm hand spanks. Count, thank him, and safeword whenever you need.',4,'her',null,null),
('idea:p-swat-per-slip','penance_ideas','Discipline (impact, always with safeword)','A swat for every slip','One swat for each slip this week, counted together. “Yellow” slows down; “red” stops.',4,'her',null,null),
('idea:p-disciplinary-flogging','penance_ideas','Discipline (impact, always with safeword)','Disciplinary flogging','A short, measured flogging on the upper back (never spine or kidneys), counted aloud, checking in every five.',4,'her',null,null),
('idea:p-spank-then-corner','penance_ideas','Discipline (impact, always with safeword)','Spanking, then the corner','Ten swats followed by five minutes in the corner to think. Aftercare follows.',4,'her',null,null),
('idea:p-maintenance-spanking','penance_ideas','Discipline (impact, always with safeword)','Maintenance spanking','A short scheduled spanking that isn’t for a slip — just a reminder of who’s in charge. Safeword applies.',3,'her',null,null),
('idea:p-thank-you-swats','penance_ideas','Discipline (impact, always with safeword)','Thank-you swats','Five gentle swats, thanking him after each one. Humility, not pain, is the point.',3,'her',null,null),
('idea:p-ruler-palm','penance_ideas','Discipline (impact, always with safeword)','Ruler on the palm','Five light ruler taps on the palm, counted. Never on fingers or knuckles.',3,'her',null,null),
('idea:p-swats-recitation','penance_ideas','Discipline (impact, always with safeword)','Swats while reciting the rule','Recite the rule you broke while he delivers slow swats between lines. Your safeword always works.',4,'her',null,null),
('idea:p-choose-implement','penance_ideas','Discipline (impact, always with safeword)','Choose the implement','You choose the implement and the count (within his range). Owning it is part of the lesson.',4,'her',null,null),
('idea:p-sincere-apology','penance_ideas','Reflection & apology','A sincere apology','Kneel, look at him and apologise properly: what you did, why it mattered and what you’ll do differently.',2,'her',null,null),
('idea:p-talk-it-through','penance_ideas','Reflection & apology','Talk it through','Sit together and talk honestly about what led to the slip. No defensiveness.',2,'her',null,null),
('idea:p-make-amends','penance_ideas','Reflection & apology','Make amends','Choose one kind act to make up for what happened and do it today.',2,'her',null,null),
('idea:p-voice-apology','penance_ideas','Reflection & apology','Voice-note apology','Record a sincere voice-note apology he can keep.',2,'her',null,null),
('idea:p-journal-lesson','penance_ideas','Reflection & apology','Journal the lesson','Write a journal entry about what you learned and how you felt during your penance.',2,'her',null,null),
('idea:p-ask-forgiveness','penance_ideas','Reflection & apology','Ask for forgiveness','Kneel and ask for his forgiveness. Wait for his answer before you rise.',3,'her',null,null),
('idea:p-earn-back','penance_ideas','Reflection & apology','Earn your way back','Complete three small services before you’re considered forgiven.',3,'her',null,null),
('idea:p-explain-rule','penance_ideas','Reflection & apology','Explain the rule back','Explain the rule in your own words and why he set it.',2,'her',null,null),
('idea:p-propose-consequence','penance_ideas','Reflection & apology','Choose your own consequence','Propose a fair penance for yourself. He decides if it’s enough.',3,'her',null,null),
('idea:p-thank-correction','penance_ideas','Reflection & apology','Thank him for the correction','After your penance, thank him for caring enough to correct you.',2,'her',null,null),
('idea:p-apology-love-note','penance_ideas','Reflection & apology','Apology love note','Leave a sweet apology love note in the app for him to find.',2,'her',null,null),
('idea:p-trust-check-in','penance_ideas','Reflection & apology','Trust check-in','Talk about whether the rule still works for you both. If it doesn’t, say so — honesty is never a slip.',2,'her',null,null),
('idea:p-apology-gesture','penance_ideas','Reflection & apology','Apology gesture','Make or buy a small, thoughtful gesture to say sorry.',2,'her',null,null),
('idea:p-clean-slate','penance_ideas','Reflection & apology','Clean-slate ritual','After penance, light a candle together: he declares the slate clean and you’re fully forgiven.',2,'her',null,null),
('idea:ht-set-weekly-rules','demand_ideas','Dominant duties','Set her rules for the week','Sit down on Sunday and write her rules for the week — clear, fair and achievable. Read them to her and ask what she thinks.',2,'him',20,'weekly'),
('idea:ht-morning-instruction','demand_ideas','Dominant duties','Give her a morning instruction','Before the day starts, give her one small instruction to carry with her. Follow up tonight and praise her for it.',2,'him',10,'daily'),
('idea:ht-nightly-review','demand_ideas','Dominant duties','Nightly behaviour review','Spend five minutes at bedtime reviewing her day with her: what pleased you, what to work on. Always end with praise.',2,'him',10,'daily'),
('idea:ht-limits-check','demand_ideas','Dominant duties','Check in on her limits','Ask her calmly, with zero pressure, whether any limit has moved — firmer, softer or new. Write down what she says.',2,'him',20,'weekly'),
('idea:ht-follow-through','demand_ideas','Dominant duties','Follow through, every time','Every rule you set today gets followed up — praise when she keeps it, a calm word when she doesn’t. Consistency is your job.',3,'him',15,'daily'),
('idea:ht-use-her-title','demand_ideas','Dominant duties','Use her title with intent','Call her by the title she chose at least three times today — once where only she will notice.',2,'him',10,'daily'),
('idea:ht-posture-correction','demand_ideas','Dominant duties','Correct her posture gently','Catch her slouching once today and correct it with a touch and a quiet word. Firm, never harsh.',3,'him',10,'daily'),
('idea:ht-lead-the-evening','demand_ideas','Dominant duties','Lead the evening','Plan tonight from start to finish and tell her the plan. She doesn’t have to decide a single thing.',2,'him',25,'once'),
('idea:ht-update-house-rules','demand_ideas','Dominant duties','Update the house rules','Review the house rules in the app. Retire one that no longer serves you both and propose a better one.',2,'him',20,'weekly'),
('idea:ht-review-promptly','demand_ideas','Dominant duties','Review her tasks promptly','Approve or send back every Good Girl task waiting on you today, with real feedback — not just a tap.',2,'him',15,'daily'),
('idea:ht-command-voice','demand_ideas','Dominant duties','Practise your command voice','Give her three instructions today in your low, unhurried command voice. No asking, no fidgeting — calm certainty.',3,'him',15,'once'),
('idea:ht-answer-asks','demand_ideas','Dominant duties','Answer her asks quickly','When she asks permission today, answer within the hour. Leaving her hanging isn’t dominance, it’s admin.',2,'him',10,'daily'),
('idea:ht-fresh-task','demand_ideas','Dominant duties','Set her a fresh task','Create one new Good Girl task that stretches her a little and suits her mood this week.',2,'him',15,'weekly'),
('idea:ht-claim-attention','demand_ideas','Dominant duties','Claim her attention','Once today, lift her chin, hold her gaze and tell her exactly what you expect of her tonight. Sweet and certain.',3,'him',15,'once'),
('idea:ht-keep-your-word','demand_ideas','Dominant duties','Keep every promise today','Whatever you promise her today — a reward, a call, a scene — deliver it. A Dom’s word is his own collar.',2,'him',15,'daily'),
('idea:ht-deliver-rewards','demand_ideas','Dominant duties','Deliver her rewards on time','Deliver any reward she has claimed within 48 hours. Late rewards make good girls sulky.',2,'him',20,'weekly'),
('idea:ht-calm-correction','demand_ideas','Dominant duties','Correct calmly','If she slips today, correct her without a raised voice or sarcasm. Breathe first, then speak.',3,'him',15,'daily'),
('idea:ht-plan-scene','demand_ideas','Scene planning','Plan a scene for her','Plan a scene start to finish: mood, music, toys, safewords and aftercare. Share the outline with her before the night.',3,'him',30,'weekly'),
('idea:ht-negotiate','demand_ideas','Scene planning','Negotiate before play','Before your next scene, sit with her and talk through what’s in, what’s out, safewords and aftercare. No shortcuts.',2,'him',20,'once'),
('idea:ht-scene-playlist','demand_ideas','Scene planning','Build a scene playlist','Make a playlist for your next scene — slow build, peak, soft landing. Tell her the title, not the songs.',2,'him',15,'once'),
('idea:ht-set-the-room','demand_ideas','Scene planning','Set the room','Before she comes in, set the bedroom: low light, safely placed candles, towels, water and toys laid out.',3,'him',20,'once'),
('idea:ht-anticipation-text','demand_ideas','Scene planning','Send an anticipation message','Midday, send her a short, suggestive message hinting at tonight’s plans. Tease, don’t tell.',3,'him',10,'once'),
('idea:ht-roleplay-premise','demand_ideas','Scene planning','Write a roleplay premise','Write a short roleplay premise for you both — characters, setting, the first line. She can veto anything.',3,'him',20,'once'),
('idea:ht-propose-new','demand_ideas','Scene planning','Propose something new','Pick one item she rated Try or Maybe on her desire list and propose a gentle first version of it.',3,'him',25,'once'),
('idea:ht-lead-debrief','demand_ideas','Scene planning','Lead a debrief','The day after a scene, ask what she loved, what she’d change and how she feels. Listen more than you talk.',2,'him',15,'once'),
('idea:ht-day-of-teasing','demand_ideas','Scene planning','Plan a day of teasing','Plan three small teases across the day — a whisper, a touch, a message — that build towards the evening.',3,'him',20,'once'),
('idea:ht-non-verbal-signal','demand_ideas','Scene planning','Agree a non-verbal signal','Choose a non-verbal safeword with her — dropping a ball, three taps — for scenes where speaking is hard.',2,'him',15,'once'),
('idea:ht-scene-menu','demand_ideas','Scene planning','Write her a scene menu','Write three possible scenes and let her pick one. Dominance can still come with a menu.',3,'him',20,'once'),
('idea:ht-agreed-surprise','demand_ideas','Scene planning','Plan a surprise she agreed to','Plan a surprise inside limits she has already agreed — she knows something is coming, just not what.',4,'him',30,'once'),
('idea:ht-protocol-night','demand_ideas','Scene planning','Plan a high-protocol night','Plan an evening of formal protocol: titles, positions, serving. Agree the rules and the end time with her first.',4,'him',30,'once'),
('idea:ht-sensation-night','demand_ideas','Scene planning','Plan a slow sensation night','Plan a night of feathers, ice and warm hands — unhurried sensation play, blindfolded if she likes.',3,'him',25,'once'),
('idea:ht-block-play-time','demand_ideas','Scene planning','Block out play time','Put a real date in both calendars for play and guard it like a meeting with someone important — because it is.',2,'him',10,'weekly'),
('idea:ht-what-ifs','demand_ideas','Scene planning','Think through the what-ifs','Before an intense scene, plan for cramp, tears, a phone call or a giggle fit. Know exactly how you’ll respond.',2,'him',15,'once'),
('idea:ht-log-the-scene','demand_ideas','Scene planning','Log the scene together','After a scene, add it to your shared experiences — what you did and how it felt — so you both remember.',2,'him',10,'once'),
('idea:ht-single-column','demand_ideas','Skills & learning','Learn a single-column tie','Learn a single-column tie from a reputable tutorial and practise on a cushion or your own leg until it’s smooth.',2,'him',25,'once'),
('idea:ht-double-column','demand_ideas','Skills & learning','Learn a double-column tie','Master a double-column tie on a chair leg or bedpost before you ever use it on her wrists.',3,'him',30,'once'),
('idea:ht-rope-safety','demand_ideas','Skills & learning','Study rope safety','Read up on nerve safety, circulation checks and safety shears. Tell her three things you learned.',2,'him',20,'once'),
('idea:ht-kink-chapter','demand_ideas','Skills & learning','Read a chapter on kink','Read a chapter of a well-regarded book on D/s or BDSM and share one idea you want to try.',2,'him',15,'weekly'),
('idea:ht-impact-zones','demand_ideas','Skills & learning','Learn safe impact zones','Learn where impact is safe and where it never is. Show her the zones, gently, with your hands.',2,'him',20,'once'),
('idea:ht-practise-aim','demand_ideas','Skills & learning','Practise your aim','Practise with your crop or flogger on a pillow until every stroke lands exactly where you mean it to.',3,'him',20,'once'),
('idea:ht-massage-technique','demand_ideas','Skills & learning','Learn a massage technique','Watch a massage tutorial and learn one new technique. Test it on her shoulders tonight.',2,'him',15,'once'),
('idea:ht-learn-drop','demand_ideas','Skills & learning','Learn about drop','Read about sub drop and Dom drop, then agree with her what helps each of you on a low day.',2,'him',15,'once'),
('idea:ht-wax-safety','demand_ideas','Skills & learning','Learn wax play safety','Learn about low-temperature candles and test the heat on your own wrist before ever using it on her.',3,'him',20,'once'),
('idea:ht-knot-practice','demand_ideas','Skills & learning','Ten minutes of knot practice','Ten minutes of rope practice — tie, untie, tie faster. A fast release is the skill that matters most.',2,'him',10,'daily'),
('idea:ht-quick-release','demand_ideas','Skills & learning','Practise quick release','Practise getting her out of every restraint you own in under ten seconds. Time yourself.',2,'him',15,'once'),
('idea:ht-study-signals','demand_ideas','Skills & learning','Study her signals','During your next cuddle, pay close attention to her breathing and body language. Tell her what you noticed.',2,'him',15,'once'),
('idea:ht-kink-podcast','demand_ideas','Skills & learning','Listen to a kink-ed episode','Listen to an episode of a kink-education podcast and tell her one thing that made you think.',2,'him',10,'weekly'),
('idea:ht-first-aid','demand_ideas','Skills & learning','Refresh basic first aid','Brush up on basic first aid and know where the kit is. Responsible tops are prepared tops.',2,'him',20,'once'),
('idea:ht-restraint-position','demand_ideas','Skills & learning','Learn a new restraint position','Learn one new comfortable bondage position and how long it can be held safely.',3,'him',20,'once'),
('idea:ht-praise-words','demand_ideas','Skills & learning','Practise your praise words','Write ten new ways to praise her, from sweet to wicked, and use two of them tonight.',3,'him',15,'once'),
('idea:ht-consent-guide','demand_ideas','Skills & learning','Read about consent in kink','Read a short guide on negotiation and ongoing consent, then share what you’d like to do better.',2,'him',15,'once'),
('idea:ht-aftercare-kit','demand_ideas','Aftercare & care','Build an aftercare kit','Fill a box with her aftercare favourites: water, snacks, a soft blanket, lotion, a hair tie. Keep it by the bed.',2,'him',25,'once'),
('idea:ht-water-ready','demand_ideas','Aftercare & care','Have water ready','Before any scene, have a glass of water and a snack ready for afterwards. Every single time.',2,'him',10,'once'),
('idea:ht-next-day-check','demand_ideas','Aftercare & care','Next-day check-in','The day after play, message her: how’s your body, how’s your heart? Then actually listen.',2,'him',10,'once'),
('idea:ht-aftercare-cuddles','demand_ideas','Aftercare & care','Twenty minutes of aftercare cuddles','After play, hold her for at least twenty minutes — blanket, soft voice, no phones.',2,'him',15,'once'),
('idea:ht-specific-praise','demand_ideas','Aftercare & care','Praise her after','After a scene, tell her three specific things she did beautifully. Generic doesn’t count.',2,'him',10,'once'),
('idea:ht-soothe-skin','demand_ideas','Aftercare & care','Soothe her skin','After impact play, smooth a soothing lotion where she was played with, slowly and gently.',2,'him',15,'once'),
('idea:ht-husband-check','demand_ideas','Aftercare & care','Ask how she really is','Ask how she’s really feeling today — not as her Dom, just as her husband. Listen without fixing.',2,'him',10,'daily'),
('idea:ht-drop-plan','demand_ideas','Aftercare & care','Make a drop plan','Agree with her what you’ll do if she feels low after a scene, and save it in the app so neither of you forgets.',2,'him',15,'once'),
('idea:ht-after-bath','demand_ideas','Aftercare & care','Run her a bath after play','After a scene, run her a warm bath and sit with her while she soaks.',2,'him',15,'once'),
('idea:ht-protect-sleep','demand_ideas','Aftercare & care','Protect her sleep','Make sure she’s in bed on time tonight and the room is quiet, dark and cool. Rest is part of care.',2,'him',10,'daily'),
('idea:ht-hard-days','demand_ideas','Aftercare & care','Care on her hard days','On her achy or low days, bring the hot-water bottle, the snacks and the patience — no asking needed.',2,'him',15,'once'),
('idea:ht-water-reminder','demand_ideas','Aftercare & care','Remind her to drink water','Twice today, remind her to drink water — and bring her a glass while you’re at it.',2,'him',5,'daily'),
('idea:ht-what-helped','demand_ideas','Aftercare & care','Ask what helped','After aftercare, ask her what helped most and what she’d like next time. Write it down.',2,'him',10,'once'),
('idea:ht-dom-self-care','demand_ideas','Aftercare & care','Look after yourself too','Take twenty minutes for yourself after an intense scene — a walk, a shower, a breath. Dom drop is real.',2,'him',10,'once'),
('idea:ht-morning-note','demand_ideas','Aftercare & care','Leave a reassurance note','After a scene, leave a note she’ll find in the morning saying how proud of her you are.',2,'him',10,'once'),
('idea:ht-tuck-in','demand_ideas','Aftercare & care','Tuck her in','Tuck her in tonight, kiss her forehead and tell her she was good today.',2,'him',5,'daily'),
('idea:ht-comfort-food','demand_ideas','Aftercare & care','Make her comfort food','After a long or intense day, make her favourite comfort food without being asked.',2,'him',15,'once'),
('idea:ht-date-night','demand_ideas','Romance & dates','Take her on a date','Plan and book a proper date — you choose, you drive, you pay. Tell her what to wear.',2,'him',40,'once'),
('idea:ht-praise-letter','demand_ideas','Romance & dates','Write her a praise letter','Handwrite a letter praising her devotion, her beauty and one moment this week you loved. Seal it.',2,'him',25,'once'),
('idea:ht-flowers','demand_ideas','Romance & dates','Bring her flowers','Bring home flowers for no reason. Tell her the reason is that she’s yours.',2,'him',15,'once'),
('idea:ht-kitchen-dance','demand_ideas','Romance & dates','Dance with her in the kitchen','Put on a song and lead her in a slow dance in the kitchen. You lead; she follows.',2,'him',10,'once'),
('idea:ht-three-compliments','demand_ideas','Romance & dates','Three compliments a day','Give her three sincere compliments today — her looks, her mind and her obedience.',2,'him',10,'daily'),
('idea:ht-first-date-redux','demand_ideas','Romance & dates','Recreate your first date','Recreate your first date as closely as you can, with a private twist only you two will understand.',2,'him',50,'once'),
('idea:ht-small-gift','demand_ideas','Romance & dates','A small surprise gift','Buy her a small, thoughtful gift — her favourite chocolate, a ribbon, the book she mentioned.',2,'him',20,'once'),
('idea:ht-stargazing','demand_ideas','Romance & dates','Take her stargazing','Find a dark spot, bring a blanket and something warm to drink. Hold her hand and name the stars.',2,'him',25,'once'),
('idea:ht-phone-free-dinner','demand_ideas','Romance & dates','Phone-free dinner','Dinner tonight with both phones in a drawer. Ask her three questions you’ve never asked before.',2,'him',10,'once'),
('idea:ht-favourite-memory','demand_ideas','Romance & dates','Share a favourite memory','Write down one favourite memory of the two of you and read it to her before bed.',2,'him',10,'once'),
('idea:ht-day-collar-shop','demand_ideas','Romance & dates','Choose a day collar with her','Shop together for a discreet day collar — a necklace or bracelet she can wear anywhere.',3,'him',40,'once'),
('idea:ht-weekend-away','demand_ideas','Romance & dates','Plan a weekend away','Plan a weekend away for two and handle every booking. She just packs what you tell her to.',2,'him',60,'once'),
('idea:ht-good-morning','demand_ideas','Romance & dates','Good-morning message','Send her a good-morning message before she wakes — sweet, and a little possessive.',2,'him',5,'daily'),
('idea:ht-courtesy','demand_ideas','Romance & dates','Old-fashioned courtesy','Open doors, pull out her chair, take her coat. Today she’s treated like the treasure she is.',2,'him',10,'daily'),
('idea:ht-hold-hands','demand_ideas','Romance & dates','Hold her hand','Hold her hand every time you walk somewhere together today.',2,'him',5,'daily'),
('idea:ht-home-cinema','demand_ideas','Romance & dates','Build a home cinema night','Blankets, popcorn and her choice of film. You handle every detail.',2,'him',20,'once'),
('idea:ht-dynamic-anniversary','demand_ideas','Romance & dates','Mark your dynamic’s anniversary','Plan something meaningful for the anniversary of your dynamic or her collaring.',2,'him',40,'once'),
('idea:ht-full-massage','demand_ideas','Service to her','Give her a full massage','Give her a thirty-minute massage with warm oil. Ask about pressure, then take your time.',2,'him',25,'once'),
('idea:ht-cook-dinner','demand_ideas','Service to her','Cook dinner tonight','Cook dinner tonight start to finish, and plate hers first.',2,'him',20,'once'),
('idea:ht-breakfast-in-bed','demand_ideas','Service to her','Breakfast in bed for her','Bring her breakfast in bed — coffee exactly how she likes it, and a note on the tray.',2,'him',20,'once'),
('idea:ht-brush-her-hair','demand_ideas','Service to her','Brush her hair','Brush her hair slowly for ten minutes. A good owner grooms what’s his.',2,'him',10,'once'),
('idea:ht-paint-toenails','demand_ideas','Service to her','Paint her toenails','Paint her toenails in a colour you choose. Neatness counts.',2,'him',15,'once'),
('idea:ht-take-a-chore','demand_ideas','Service to her','Take one of her chores','Take one of her regular chores off her list this week — unasked and without complaint.',2,'him',15,'weekly'),
('idea:ht-foot-rub','demand_ideas','Service to her','Rub her feet','Give her a ten-minute foot rub after her day. She just has to sit there looking pretty.',2,'him',10,'once'),
('idea:ht-her-errand','demand_ideas','Service to her','Run an errand for her','Take one errand off her list today and report back when it’s done.',2,'him',10,'once'),
('idea:ht-warm-towel','demand_ideas','Service to her','Warm her towel','Warm her towel on the radiator or in the dryer before her shower.',2,'him',5,'once'),
('idea:ht-meal-plan','demand_ideas','Service to her','Plan the week’s meals','Plan the week’s meals and do the shopping. One less thing for her to carry.',2,'him',20,'weekly'),
('idea:ht-bedtime-reading','demand_ideas','Service to her','Read to her at bedtime','Read her a chapter of a book she loves in bed tonight, until she’s drowsy.',2,'him',10,'once'),
('idea:ht-fresh-sheets','demand_ideas','Service to her','Fresh sheets and a tidy room','Tidy the bedroom, change the sheets and leave it ready and inviting for her.',2,'him',15,'once'),
('idea:ht-wash-her-hair','demand_ideas','Service to her','Wash her hair','Wash her hair in the bath or shower with a slow, attentive scalp massage.',2,'him',15,'once'),
('idea:ht-her-car','demand_ideas','Service to her','Look after her car','Fill her tank, check the tyres or clean her car — she should never have to think about it.',2,'him',15,'once'),
('idea:ht-lunch-instruction','demand_ideas','Service to her','Pack her lunch with a note','Pack her lunch and tuck in a note with a little instruction for her lunch break.',2,'him',10,'once'),
('idea:ht-hot-drink','demand_ideas','Service to her','Bring her a hot drink','Bring her a hot drink, made exactly right, while she’s busy.',2,'him',5,'daily'),
('idea:ht-choose-outfit','demand_ideas','Service to her','Choose and lay out her outfit','Pick her outfit for tomorrow, down to the jewellery, and lay it out. She wears what you choose — if she loves it.',3,'him',15,'once'),
('idea:ht-workout','demand_ideas','Self-discipline','Work out','Thirty minutes of exercise. A strong Dom is a steady Dom — and she likes the view.',2,'him',15,'daily'),
('idea:ht-groom','demand_ideas','Self-discipline','Groom for her','Shave or trim, smell good, look sharp. Present yourself to her as if it’s a date.',2,'him',10,'daily'),
('idea:ht-lights-out','demand_ideas','Self-discipline','Lights out on time','In bed by eleven tonight. Leading well starts with sleeping well.',2,'him',10,'daily'),
('idea:ht-screen-free-hour','demand_ideas','Self-discipline','Screen-free hour','One hour tonight with your phone in a drawer, fully present with her.',2,'him',10,'daily'),
('idea:ht-keep-temper','demand_ideas','Self-discipline','Keep your temper','No snapping, no sulking today. If you’re frustrated, say so calmly and take a breather.',2,'him',15,'daily'),
('idea:ht-dom-journal','demand_ideas','Self-discipline','Write in your Dom journal','Write a few lines about how you led today — what worked and where you could be better.',2,'him',10,'daily'),
('idea:ht-hydrate','demand_ideas','Self-discipline','Drink your water','Two litres of water today. Report back to her — yes, she gets to check on you.',2,'him',5,'daily'),
('idea:ht-stillness','demand_ideas','Self-discipline','Ten minutes of stillness','Ten minutes of quiet breathing or meditation. Calm presence is the most dominant thing there is.',2,'him',10,'daily'),
('idea:ht-tidy-things','demand_ideas','Self-discipline','Keep your things tidy','Put away your clothes, shoes and mugs today. The rules apply to the rule-maker too.',2,'him',10,'daily'),
('idea:ht-brisk-walk','demand_ideas','Self-discipline','Take a walk','A brisk thirty-minute walk — better still, take her with you and hold her hand.',2,'him',10,'daily'),
('idea:ht-lead-by-example','demand_ideas','Self-discipline','Lead by example','Pick one rule you’ve given her and follow it yourself for a day.',2,'him',15,'once'),
('idea:ht-eat-well','demand_ideas','Self-discipline','Eat well today','Three proper meals today, vegetables included. You can’t take care of her if you don’t take care of you.',2,'him',10,'daily'),
('idea:ht-stand-tall','demand_ideas','Self-discipline','Stand tall','Mind your posture today: shoulders back, chin up. Carry yourself like the man in charge.',2,'him',5,'daily'),
('idea:ht-count-to-five','demand_ideas','Self-discipline','Count to five','When she’s slow or bratty today, count to five before you respond. Patience is power.',2,'him',10,'daily'),
('idea:ht-dress-sharp','demand_ideas','Self-discipline','Dress sharp for dinner','Wear a proper shirt to dinner tonight. Let her see exactly what she’s submitting to.',2,'him',10,'once'),
('idea:ht-finish-project','demand_ideas','Self-discipline','Finish a household project','Finish one household job you’ve been putting off. Leaders don’t leave loose ends.',2,'him',25,'once'),
('idea:ht-household-admin','demand_ideas','Self-discipline','Handle the household admin','Do the bills, bookings or paperwork this week so she doesn’t have to worry about them.',2,'him',20,'weekly'),
('idea:ht-clean-toys','demand_ideas','Gear & toys','Clean the toys','Clean and dry every toy you used this week with proper toy cleaner, then put them away neatly.',2,'him',15,'weekly'),
('idea:ht-charge-toys','demand_ideas','Gear & toys','Charge everything','Charge every toy and remote so nothing dies mid-scene.',2,'him',5,'weekly'),
('idea:ht-organise-kit','demand_ideas','Gear & toys','Organise the toy box','Sort your toys and gear by type — clean, tidy, batteries checked. Neat kit, happy sub.',2,'him',20,'once'),
('idea:ht-new-toy-together','demand_ideas','Gear & toys','Choose a new toy together','Browse a reputable shop with her and choose one new toy she’s curious about. Body-safe materials only.',3,'him',30,'once'),
('idea:ht-rope-care','demand_ideas','Gear & toys','Care for your rope','Inspect your rope for fraying, wash or condition it as recommended and coil it neatly.',2,'him',15,'once'),
('idea:ht-shears-check','demand_ideas','Gear & toys','Keep safety shears handy','Buy or check your safety shears and keep them within reach of the bed.',2,'him',10,'once'),
('idea:ht-condition-leather','demand_ideas','Gear & toys','Condition the leather','Condition leather cuffs, collar and paddle so they stay soft and supple.',2,'him',15,'once'),
('idea:ht-check-buckles','demand_ideas','Gear & toys','Check every buckle and clip','Check every cuff, clip and buckle for wear. Replace anything you wouldn’t trust completely.',2,'him',10,'once'),
('idea:ht-massage-candles','demand_ideas','Gear & toys','Stock body-safe candles','Buy proper low-temperature massage candles — never ordinary candles — for wax play.',3,'him',15,'once'),
('idea:ht-restock','demand_ideas','Gear & toys','Restock the essentials','Restock lube, wipes, massage oil and batteries before they run out.',2,'him',10,'once'),
('idea:ht-perfect-blindfold','demand_ideas','Gear & toys','Find the perfect blindfold','Choose a soft blindfold that blocks the light without pressing on her eyes.',3,'him',15,'once'),
('idea:ht-polish-collar','demand_ideas','Gear & toys','Polish her collar','Clean and polish her collar, then present it back to her with a kiss.',3,'him',10,'once'),
('idea:ht-discreet-storage','demand_ideas','Gear & toys','Set up discreet storage','Set up discreet, lockable storage for your toys so they stay private and dust-free.',2,'him',20,'once'),
('idea:ht-bedside-kit','demand_ideas','Gear & toys','Set up a bedside kit','Keep shears, water, wipes and a light blanket in a bedside drawer, ready for every scene.',2,'him',15,'once'),
('idea:ht-under-bed-restraints','demand_ideas','Gear & toys','Install under-bed restraints','Set up an under-mattress restraint system and test it yourself before she ever tries it.',3,'him',30,'once'),
('idea:ht-sensation-kit','demand_ideas','Gear & toys','Make a sensation kit','Gather feathers, a soft brush, fur, a silk scarf and an ice tray into one sensation kit.',2,'him',15,'once'),
('idea:ht-shared-wishlist','demand_ideas','Gear & toys','Keep a shared toy wish list','Start a wish list of toys and gear you both want to try, and add one idea of your own.',2,'him',10,'once'),
('idea:hr-waited-on','reward_ideas','Her service','Waited on all evening','She serves you the whole evening — drinks, snacks, slippers, every whim — on her very best behaviour.',3,'him',50,null),
('idea:hr-drink-kneeling','reward_ideas','Her service','Drink served kneeling','She brings your drink and kneels while she offers it, then waits for you to dismiss her.',3,'him',15,null),
('idea:hr-doorway-greeting','reward_ideas','Her service','A proper doorway greeting','She meets you at the door, takes your things and greets you with a kiss and your title.',2,'him',10,null),
('idea:hr-shoes-polished','reward_ideas','Her service','Shoes polished for you','She polishes your shoes, kneeling while she works, and presents them for your inspection.',3,'him',25,null),
('idea:hr-dinner-served','reward_ideas','Her service','Dinner served course by course','She serves dinner like your private waitress — course by course, your glass never empty.',3,'him',40,null),
('idea:hr-lunch-note','reward_ideas','Her service','Lunch packed with a note','She packs your lunch and tucks a wicked little note inside.',2,'him',15,null),
('idea:hr-hot-towel-shave','reward_ideas','Her service','A hot-towel shave','She gives you a slow, careful shave with hot towels and her full attention.',3,'him',40,null),
('idea:hr-outfit-laid-out','reward_ideas','Her service','Your outfit laid out','She irons and lays out your clothes for tomorrow, exactly as you like them.',2,'him',15,null),
('idea:hr-attentive-hour','reward_ideas','Her service','An hour of attentive service','For one hour she anticipates every need before you have to ask.',3,'him',30,null),
('idea:hr-car-washed','reward_ideas','Her service','Car washed by her','She washes your car inside and out and leaves a little something on the seat for you.',2,'him',35,null),
('idea:hr-errands-done','reward_ideas','Her service','She runs your errands','She takes your errand list for the day and reports back, with your title, when it’s all done.',2,'him',30,null),
('idea:hr-coffee-in-bed-week','reward_ideas','Her service','Coffee in bed for a week','Every morning for a week, your coffee arrives in bed, made exactly right.',2,'him',50,null),
('idea:hr-bath-drawn','reward_ideas','Her service','A bath drawn for you','She runs your bath, lays out a towel and waits nearby in case you want anything.',2,'him',20,null),
('idea:hr-chores-taken','reward_ideas','Her service','She takes all your chores','Every one of your chores for a day becomes hers — done cheerfully.',2,'him',60,null),
('idea:hr-footrest','reward_ideas','Her service','Your devoted footrest','She kneels on a cushion as your footrest while you watch something — a quiet, devoted half-hour.',4,'him',30,null),
('idea:hr-assistant-day','reward_ideas','Her service','Personal assistant for a day','She handles your bookings, reminders and to-dos for a whole day, reporting back with your title.',2,'him',50,null),
('idea:hr-formal-service','reward_ideas','Her service','High-protocol service night','A night of formal service: titles, positions, permission to speak. Agreed rules, agreed end time.',4,'him',80,null),
('idea:hr-full-massage','reward_ideas','Pampering','Full-body massage','An hour-long massage from her with warm oil, soft music and nothing expected of you.',2,'him',60,null),
('idea:hr-foot-rub','reward_ideas','Pampering','Foot rub on demand','Twenty minutes of foot rub whenever you call for it today.',2,'him',20,null),
('idea:hr-shoulder-rub','reward_ideas','Pampering','Shoulder rub after work','She works the knots out of your shoulders for fifteen unhurried minutes.',2,'him',15,null),
('idea:hr-scalp-massage','reward_ideas','Pampering','Scalp massage','A slow, deep scalp massage until you forget what day it is.',2,'him',15,null),
('idea:hr-face-treatment','reward_ideas','Pampering','Hot towels and a face mask','Hot towels, a face mask and her gentle hands. Rugged men deserve soft treatment too.',2,'him',25,null),
('idea:hr-home-spa','reward_ideas','Pampering','Home spa night','She sets up a home spa for you — towels, oils, music and her full attention.',2,'him',60,null),
('idea:hr-hair-washed','reward_ideas','Pampering','Hair washed by her','She washes your hair with a slow scalp massage, warm water and wandering hands.',3,'him',20,null),
('idea:hr-lotion-rubdown','reward_ideas','Pampering','Lotion rub-down','She smooths lotion into your skin, slowly, wherever you point.',3,'him',25,null),
('idea:hr-back-scratches','reward_ideas','Pampering','Back scratches','Ten minutes of slow back scratches exactly where you want them.',2,'him',10,null),
('idea:hr-guarded-nap','reward_ideas','Pampering','A guarded nap','An afternoon nap with phones off while she keeps the world away.',2,'him',15,null),
('idea:hr-hand-massage','reward_ideas','Pampering','Hand and forearm massage','She massages your hands and forearms after a long week at the desk or the gym.',2,'him',15,null),
('idea:hr-grooming-session','reward_ideas','Pampering','A grooming session','She trims your nails, tidies your beard and fusses over you like the prize you are.',2,'him',25,null),
('idea:hr-bed-warmed','reward_ideas','Pampering','Bed warmed for you','She slips in first to warm your side, then moves over when you arrive.',2,'him',10,null),
('idea:hr-lie-in','reward_ideas','Pampering','A lie-in','Sleep as late as you like while she handles the whole morning.',2,'him',40,null),
('idea:hr-assisted-stretch','reward_ideas','Pampering','Assisted stretching','She helps you through a post-workout stretch with gentle pressure and a lot of admiring.',2,'him',20,null),
('idea:hr-pampering-weekend','reward_ideas','Pampering','A pampering weekend','A whole weekend where your comfort is her one mission.',2,'him',120,null),
('idea:hr-sauna-date','reward_ideas','Pampering','Sauna or steam date','She books you a sauna or steam session — and joins you if you want company.',2,'him',50,null),
('idea:hr-lingerie-choice','reward_ideas','Outfits & looks','Lingerie of your choice','You choose her lingerie for the evening; she wears it and shows it off for you.',3,'him',40,null),
('idea:hr-heels-at-dinner','reward_ideas','Outfits & looks','Heels at dinner','She wears heels and your favourite dress to dinner at home.',3,'him',25,null),
('idea:hr-only-your-shirt','reward_ideas','Outfits & looks','Wearing only your shirt','She spends the evening in nothing but one of your shirts.',3,'him',30,null),
('idea:hr-collar-at-home','reward_ideas','Outfits & looks','Collar all day at home','She wears her collar all day at home as a sweet reminder of who she belongs to.',3,'him',30,null),
('idea:hr-stockings','reward_ideas','Outfits & looks','Stockings and suspenders','Stockings and suspenders under her outfit all day — revealed only to you.',3,'him',35,null),
('idea:hr-new-outfit','reward_ideas','Outfits & looks','You pick a new outfit','You choose a new outfit for her, online or in store, and she models it for you.',3,'him',70,null),
('idea:hr-hair-your-way','reward_ideas','Outfits & looks','Her hair your way','She styles her hair exactly the way you ask, all day.',2,'him',15,null),
('idea:hr-red-lipstick','reward_ideas','Outfits & looks','Red lipstick night','Red lipstick, your favourite perfume and a dress that makes you stare.',2,'him',20,null),
('idea:hr-fashion-show','reward_ideas','Outfits & looks','Private fashion show','She models five outfits for you while you sit back and score each one.',3,'him',50,null),
('idea:hr-costume','reward_ideas','Outfits & looks','A costume of your choice','She wears a costume you choose — maid, nurse, secretary — for an evening of play.',4,'him',60,null),
('idea:hr-bedtime-attire','reward_ideas','Outfits & looks','Bedtime attire your way','She goes to bed tonight wearing only what you allow.',3,'him',25,null),
('idea:hr-gift-wrapped','reward_ideas','Outfits & looks','Wrapped in a ribbon','She presents herself wrapped in a ribbon, waiting to be unwrapped.',3,'him',40,null),
('idea:hr-dressed-for-date','reward_ideas','Outfits & looks','Dressed up for a night in','She dresses up as if for a first date — just for a night in with you.',2,'him',25,null),
('idea:hr-your-colour','reward_ideas','Outfits & looks','A matching set in your colour','She wears a matching set in your favourite colour under her clothes all day.',3,'him',30,null),
('idea:hr-ears-and-tail','reward_ideas','Outfits & looks','Kitten ears and tail','She wears pet-play ears, and a tail if she likes, for an evening as your pet.',4,'him',40,null),
('idea:hr-private-photos','reward_ideas','Outfits & looks','A private photo shoot','She poses for tasteful photos for your eyes only, kept privately between you two.',3,'him',60,null),
('idea:hr-heels-and-smile','reward_ideas','Outfits & looks','Heels and a smile','She greets you wearing heels, a smile and very little else.',4,'him',60,null),
('idea:hr-lap-dance','reward_ideas','Kinky treats','A slow lap dance','Lights down, your song on: she gives you a slow, teasing lap dance.',3,'him',50,null),
('idea:hr-striptease','reward_ideas','Kinky treats','A striptease','She performs a striptease to a song you choose. Your hands stay on the armrests.',4,'him',60,null),
('idea:hr-worship-session','reward_ideas','Kinky treats','Body worship session','Twenty minutes of her worshipping you with kisses, touch and adoring words.',3,'him',50,null),
('idea:hr-slow-tease','reward_ideas','Kinky treats','She teases you slowly','Half an hour of her teasing you, following your rules about when it stops.',4,'him',50,null),
('idea:hr-offers-wrists','reward_ideas','Kinky treats','She offers her wrists','She kneels, offers her wrists and asks you to tie her for an evening of your choosing.',4,'him',60,null),
('idea:hr-asks-for-spanking','reward_ideas','Kinky treats','She asks for a spanking','She drapes herself over your knee and politely asks for a playful spanking.',4,'him',40,null),
('idea:hr-sweet-begging','reward_ideas','Kinky treats','She begs nicely','Tonight she has to beg — sweetly, earnestly, with your title — for everything she wants.',4,'him',35,null),
('idea:hr-kneeling-welcome','reward_ideas','Kinky treats','Waiting for you, kneeling','When you come home she’s waiting in her kneeling position, ready for instructions.',4,'him',40,null),
('idea:hr-wicked-messages','reward_ideas','Kinky treats','A day of wicked messages','She sends you suggestive messages all day, each one bolder than the last.',3,'him',25,null),
('idea:hr-hour-of-yes','reward_ideas','Kinky treats','An hour of yes','For one hour she says yes to whatever you ask, within her limits.',4,'him',70,null),
('idea:hr-tickle-her','reward_ideas','Kinky treats','Tickle her helpless','She lets you hold her down and tickle her until she begs. A tap-out ends it.',3,'him',30,null),
('idea:hr-blindfold-him','reward_ideas','Kinky treats','She blindfolds you','She blindfolds you and spoils you with slow, unpredictable touch. You choose when it ends.',3,'him',40,null),
('idea:hr-sensation-on-her','reward_ideas','Kinky treats','Sensation play on her','She lies still while you explore her with feathers, ice and fingertips.',3,'him',40,null),
('idea:hr-pet-night','reward_ideas','Kinky treats','Your pet for the night','She becomes your pet for the evening — tricks, treats and head pats.',4,'him',50,null),
('idea:hr-deny-her','reward_ideas','Kinky treats','Tease and deny her','You decide when — or whether — she finishes tonight. She asks permission nicely.',4,'him',50,null),
('idea:hr-wake-up-surprise','reward_ideas','Kinky treats','A wake-up surprise','She wakes you in the most affectionate way the two of you have agreed on.',4,'him',50,null),
('idea:hr-remote-in-pocket','reward_ideas','Kinky treats','Remote in your pocket','She wears a toy you control from your pocket all evening at home.',4,'him',60,null),
('idea:hr-your-scene','reward_ideas','Scenes of your choice','A scene of your choosing','You choose the scene within her limits, and on the night she follows your lead.',4,'him',100,null),
('idea:hr-roleplay-fantasy','reward_ideas','Scenes of your choice','Your roleplay fantasy','She plays the character you choose — script, costume and all.',4,'him',70,null),
('idea:hr-rope-evening','reward_ideas','Scenes of your choice','A full rope evening','An evening where she’s your rope model for as long as you both enjoy it.',4,'him',80,null),
('idea:hr-impact-session','reward_ideas','Scenes of your choice','An impact session','Your choice of implement after a proper warm-up, with check-ins and her safeword always honoured.',4,'him',70,null),
('idea:hr-protocol-weekend','reward_ideas','Scenes of your choice','A protocol weekend','A whole weekend of agreed protocol: titles, positions and permission for everything.',4,'him',150,null),
('idea:hr-wax-scene','reward_ideas','Scenes of your choice','A wax play scene','A slow scene with body-safe massage candles, drip by warm drip.',4,'him',60,null),
('idea:hr-primal-chase','reward_ideas','Scenes of your choice','Primal chase','A playful chase around the house that ends in a pin and a growl.',3,'him',50,null),
('idea:hr-captive-spy','reward_ideas','Scenes of your choice','Captive spy interrogation','She’s your captured spy; you extract her secrets with tickles and teasing.',3,'him',50,null),
('idea:hr-obedience-test','reward_ideas','Scenes of your choice','An obedience test','Put her through a positions-and-commands test. Points for grace; smirks noted.',3,'him',40,null),
('idea:hr-sensory-scene','reward_ideas','Scenes of your choice','Sensory deprivation scene','Blindfold and ear defenders on her, and every touch is yours to choose. Agree a signal first.',4,'him',70,null),
('idea:hr-strict-teacher','reward_ideas','Scenes of your choice','Strict teacher scene','You play the strict teacher; she’s the student who needs a lesson in manners.',4,'him',60,null),
('idea:hr-boss-secretary','reward_ideas','Scenes of your choice','Boss and secretary','You’re the demanding boss; she’s the eager new secretary.',4,'him',60,null),
('idea:hr-slow-seduction','reward_ideas','Scenes of your choice','A slow seduction','She seduces you slowly, from the first look to the last kiss, entirely at your pace.',3,'him',60,null),
('idea:hr-your-rules-night','reward_ideas','Scenes of your choice','A night of your rules','You write the rules for the evening and she follows every one.',4,'him',60,null),
('idea:hr-new-toy-test','reward_ideas','Scenes of your choice','Try a new toy on her','Pick a toy from the box she hasn’t tried yet — she’s your willing test subject.',4,'him',50,null),
('idea:hr-mystery-drive','reward_ideas','Scenes of your choice','Blindfolded mystery drive','She rides blindfolded in the passenger seat while you drive her somewhere you’ve planned.',3,'him',60,null),
('idea:hr-fantasy-night','reward_ideas','Scenes of your choice','Fantasy night','Pick one fantasy from your shared journal that she’s marked yes. Tonight it happens.',4,'him',100,null),
('idea:hr-night-off-chores','reward_ideas','Privileges & passes','A night off chores','Every one of your chores tonight is hers.',2,'him',30,null),
('idea:hr-remote-control','reward_ideas','Privileges & passes','The TV remote is yours','Total control of the remote all evening. No complaints, no sighs.',2,'him',15,null),
('idea:hr-pick-restaurant','reward_ideas','Privileges & passes','You choose the restaurant','You pick where you eat out this week — no debate.',2,'him',30,null),
('idea:hr-skip-a-task','reward_ideas','Privileges & passes','Skip one task','Skip one task she has set you, with no penalty and no pout.',2,'him',25,null),
('idea:hr-veto-card','reward_ideas','Privileges & passes','A veto card','One veto on any plan this week, within reason.',2,'him',40,null),
('idea:hr-friends-night','reward_ideas','Privileges & passes','A night with your friends','A free night out with your friends — no questions, and she waves you off with a kiss.',2,'him',60,null),
('idea:hr-gaming-marathon','reward_ideas','Privileges & passes','Gaming marathon','An uninterrupted gaming session while she keeps the snacks coming.',2,'him',40,null),
('idea:hr-weekend-sleep-ins','reward_ideas','Privileges & passes','Weekend sleep-ins','Both weekend mornings to sleep in while she handles everything.',2,'him',60,null),
('idea:hr-match-in-peace','reward_ideas','Privileges & passes','Watch the match in peace','The whole game uninterrupted, with snacks delivered at half-time.',2,'him',30,null),
('idea:hr-she-asks-first','reward_ideas','Privileges & passes','She asks before deciding','For one evening she asks your permission before every decision.',4,'him',40,null),
('idea:hr-guilt-free-purchase','reward_ideas','Privileges & passes','A guilt-free purchase','Buy one thing you’ve been eyeing — she won’t raise an eyebrow.',2,'him',70,null),
('idea:hr-your-weekend','reward_ideas','Privileges & passes','Plan the weekend your way','You plan the whole weekend, every hour on your terms.',2,'him',60,null),
('idea:hr-hobby-afternoon','reward_ideas','Privileges & passes','Hobby afternoon','A full afternoon for your hobby, completely guilt-free.',2,'him',35,null),
('idea:hr-your-film','reward_ideas','Privileges & passes','Your film, her full attention','Your pick of film, and she watches all of it without touching her phone.',2,'him',15,null),
('idea:hr-music-control','reward_ideas','Privileges & passes','Control of the music','You choose all the music in the car and the house for the weekend.',2,'him',15,null),
('idea:hr-banked-favour','reward_ideas','Privileges & passes','Bank a favour','Save this for one favour of your choice later — she agrees to it, within her limits.',3,'him',80,null),
('idea:hr-chauffeur','reward_ideas','Privileges & passes','She’s your driver','She drives you everywhere this weekend while you relax in the passenger seat.',2,'him',25,null),
('idea:hr-favourite-meal','reward_ideas','Food & comfort','Your favourite meal','She cooks your favourite meal from scratch and serves it to you.',2,'him',40,null),
('idea:hr-breakfast-in-bed','reward_ideas','Food & comfort','Breakfast in bed','A full breakfast brought to you in bed, coffee made exactly right.',2,'him',30,null),
('idea:hr-homemade-dessert','reward_ideas','Food & comfort','Homemade dessert','She bakes your favourite dessert just for you.',2,'him',30,null),
('idea:hr-she-grills','reward_ideas','Food & comfort','She runs the barbecue','You relax; she handles the grill, the drinks and the clean-up.',2,'him',40,null),
('idea:hr-snack-tray','reward_ideas','Food & comfort','A snack tray delivered','A tray of your favourite snacks delivered while you game or watch.',2,'him',15,null),
('idea:hr-takeaway','reward_ideas','Food & comfort','Takeaway of your choice','Your choice of takeaway — ordered, collected and served by her.',2,'him',30,null),
('idea:hr-picnic','reward_ideas','Food & comfort','A picnic in your honour','She packs a picnic of your favourites and takes you somewhere pretty.',2,'him',50,null),
('idea:hr-coffee-delivered','reward_ideas','Food & comfort','Fancy coffee delivered','She brings your favourite fancy coffee to wherever you are.',2,'him',15,null),
('idea:hr-sunday-roast','reward_ideas','Food & comfort','Sunday roast','A full Sunday roast with all the trimmings, cooked by her.',2,'him',50,null),
('idea:hr-candlelit-dinner','reward_ideas','Food & comfort','Candlelit dinner at home','A candlelit dinner for two, cooked and served by her.',2,'him',50,null),
('idea:hr-hand-fed','reward_ideas','Food & comfort','Hand-fed dessert','She feeds you dessert by hand, one slow bite at a time.',3,'him',30,null),
('idea:hr-cosy-night','reward_ideas','Food & comfort','Cosy night in','Blankets, your film, your snacks and her curled up against you.',2,'him',20,null),
('idea:hr-lunch-on-her','reward_ideas','Food & comfort','Lunch on her','She takes you out to lunch somewhere you love — her treat.',2,'him',40,null),
('idea:hr-tasting-night','reward_ideas','Food & comfort','A tasting night','She sets up a tasting of your favourite cheeses, chocolates or snacks, with a little scorecard.',2,'him',35,null),
('idea:hr-warm-cookies','reward_ideas','Food & comfort','Warm cookies','A fresh batch of your favourite cookies, warm from the oven.',2,'him',20,null),
('idea:hr-breakfast-week','reward_ideas','Food & comfort','A week of breakfasts','Breakfast made for you every morning for a week.',2,'him',70,null),
('idea:hr-slippers-and-drink','reward_ideas','Food & comfort','Slippers and a drink','When you sit down tonight, your slippers and a drink appear without you asking.',2,'him',10,null),
('idea:hr-game-night','reward_ideas','Fun & games','Game night of your choice','Board games, card games or video games — your pick, all night long.',2,'him',25,null),
('idea:hr-strip-cards','reward_ideas','Fun & games','Strip cards','A game of cards where she loses a piece of clothing every hand she loses.',3,'him',40,null),
('idea:hr-truth-or-dare','reward_ideas','Fun & games','Truth or dare','A flirty game of truth or dare — her limits in place, your questions first.',3,'him',30,null),
('idea:hr-kinky-dice','reward_ideas','Fun & games','Roll the kinky dice','Make a pair of kinky dice — an action and a place to kiss or touch — and she obeys every roll, within limits.',4,'him',40,null),
('idea:hr-hide-and-seek','reward_ideas','Fun & games','Hide and seek, with a prize','She hides; when you find her, she’s yours for ten minutes.',3,'him',30,null),
('idea:hr-trivia-forfeits','reward_ideas','Fun & games','Trivia with forfeits','Quiz her on your favourite topic. Every wrong answer earns a forfeit you choose.',3,'him',30,null),
('idea:hr-arcade-date','reward_ideas','Fun & games','Arcade or bowling date','She takes you to the arcade or bowling — the loser buys dessert.',2,'him',50,null),
('idea:hr-biggest-fan','reward_ideas','Fun & games','Your biggest fan','She comes to your game or match and cheers louder than anyone.',2,'him',30,null),
('idea:hr-play-wrestling','reward_ideas','Fun & games','Playful wrestling','A playful wrestling match on the bed. A tap ends it; the winner picks what happens next.',3,'him',30,null),
('idea:hr-scavenger-hunt','reward_ideas','Fun & games','A scavenger hunt for you','She hides clues around the house that lead to a prize you’ll enjoy.',3,'him',40,null),
('idea:hr-naughty-twister','reward_ideas','Fun & games','Naughty Twister','A game of Twister wearing very little. Laughter guaranteed.',3,'him',30,null),
('idea:hr-karaoke-duet','reward_ideas','Fun & games','Karaoke duet','She sings a duet with you — your song, full commitment.',2,'him',20,null),
('idea:hr-fantasy-hour','reward_ideas','Fun & games','Whispered fantasy hour','An hour of whispered fantasies: you ask, she answers honestly.',3,'him',30,null),
('idea:hr-movie-marathon','reward_ideas','Fun & games','Movie marathon','Your choice of trilogy, all in one go, with her snuggled in.',2,'him',30,null),
('idea:hr-dare-jar','reward_ideas','Fun & games','Dare jar','You fill a jar with playful dares; she draws three this week.',3,'him',40,null),
('idea:hr-loser-serves','reward_ideas','Fun & games','Loser serves','Challenge her to any game. If she loses, she serves you for the evening.',3,'him',35,null),
('idea:hr-two-truths','reward_ideas','Fun & games','Two truths and a fantasy','She shares two true confessions and one secret fantasy — you guess which is which.',3,'him',20,null)
on conflict do nothing;

insert into public.bm_library_glossary(term, meaning) values
('24/7','A dynamic that runs all the time, not just during scenes — usually in softer, everyday ways.'),
('Accountability','Owning your actions — slips and successes — honestly and without excuses.'),
('Affirmation','Words of encouragement and approval that reinforce the dynamic and make a sub glow.'),
('Aftercare','The care after a scene: cuddles, water, blankets, reassurance and talking it through.'),
('Afterglow','The warm, floaty, connected feeling after a good scene. Savour it together.'),
('Anticipation','Building desire by making someone wait — one of a Dom’s favourite tools.'),
('Arm binder','A sleeve that holds both arms together behind the back. Keep it short and check shoulders and hands often.'),
('Ask-first limit','Something that may be okay, but only after asking in the moment. Never assumed.'),
('Attention position','A standing pose: feet together, back straight, hands behind the back, eyes forward or lowered.'),
('BDSM','Umbrella term for bondage & discipline, dominance & submission, and sadism & masochism — consensual power and sensation play.'),
('Bedroom Dom','Someone dominant during intimacy who keeps everyday life relaxed and equal.'),
('Bedtime ritual','A nightly act that closes the day inside the dynamic — kneeling, thanks, a kiss on the collar.'),
('Begging','Asking sweetly and earnestly for something. A favourite way to earn a yes.'),
('Behaviour report','A sub’s honest summary of how she kept her rules, given to her Dom.'),
('Bight','The folded middle of a length of rope, where most ties begin.'),
('Blindfold','Covering the eyes to heighten every other sense and the anticipation.'),
('Body worship','Adoring a partner’s body slowly with kisses, touch and praise. Sensual, never rushed.'),
('Body writing','Writing words or titles on skin with body-safe markers. It washes away; the feeling lingers.'),
('Body-safe','Toy materials like silicone, glass and stainless steel that are non-porous and easy to clean.'),
('Bondage','Restraining with rope, cuffs, ribbon or tape for the feeling of being held.'),
('Bondage mittens','Padded mitts that keep hands balled up and unable to grab — playful helplessness.'),
('Bondage tape','Tape that sticks only to itself, not skin or hair — never use ordinary tape.'),
('Bottom','The partner receiving the action in a scene. Not always the submissive.'),
('Boundaries','The lines each partner sets around what feels okay. Healthy dynamics respect them without argument.'),
('Box tie','An intermediate rope tie binding the arms behind the back. Learn it from a good teacher; it carries nerve risk.'),
('Brat','A playful sub who teases, pushes buttons and resists — on purpose — to be put in their place.'),
('Brat tamer','A Dom who enjoys outwitting and correcting a brat with humour and firmness.'),
('Bratting','Playfully misbehaving on purpose to provoke a reaction — teasing, backchat, “forgetting” rules.'),
('Butterfly vibe','A small wearable vibrator, often remote- or app-controlled, worn under clothing.'),
('Cane','A slim, flexible rod for intense, stingy impact. Advanced: start very lightly and only on safe zones.'),
('Caning','Impact play with a cane. Precise and intense — warm up, go slowly and check in often.'),
('Captor/captive','A roleplay where one partner is “captured” by the other. Pure fantasy built on trust and safewords.'),
('Cat-o’-nine-tails','A flogger with knotted tails, historically harsh. Modern versions are softer but still advanced.'),
('CCCC','Caring, Communication, Consent and Caution — a modern framework for kink safety.'),
('Chastity','Agreed denial of release, sometimes with a device, where one partner holds the key.'),
('Check-in','A quick question during play — “Colour?” or “Still good?” — to confirm comfort.'),
('Circulation check','Checking for numbness, tingling, coldness or colour change during bondage.'),
('Clamps','Small clips that pinch for a sharp, focused sensation. Keep sessions short; removal can sting more than wearing.'),
('Clothespins','Wooden pegs used as simple clamps — a classic household pervertable.'),
('Collar','A symbol of ownership and commitment, worn in play or every day.'),
('Collar of consideration','A first, trial collar: we’re exploring a dynamic together, without a long-term promise yet.'),
('Collar of protection','A collar signalling a Dom’s care and guidance while a relationship grows.'),
('Collaring','A ceremony or moment where a Dom offers a collar and a sub accepts it. Often deeply meaningful.'),
('Colour check','Asking “Colour?” and hearing green, yellow or red back. Quick, clear and easy mid-scene.'),
('Command','A clear instruction from the Dom. Best given calmly — and once.'),
('Consent','A clear, enthusiastic, ongoing yes. It can be withdrawn at any time.'),
('Consequence','The agreed result of breaking a rule — a correction, a penance or a lost privilege.'),
('Contract','A written (non-legal) agreement of rules, limits, rewards and expectations.'),
('Contract review','Revisiting your agreement regularly to update rules, limits and rewards as you grow.'),
('Cool-down','Easing out of intense play with slower, gentler touch before aftercare begins.'),
('Corner kneeling','Kneeling on a cushion facing a corner to reflect. A softer cousin of standing corner time.'),
('Corner time','Standing or kneeling facing a corner to reflect quietly.'),
('Correction','A calm reminder or small consequence when a rule slips. Firm, kind and quickly over.'),
('Corset','A fitted, laced garment that shapes the waist. Lace it snugly, never so tight that breathing is restricted.'),
('Counting','The sub counts strokes or tasks aloud, often with a thank-you — focus and accountability in one.'),
('Crawling','Moving on hands and knees as a display of submission or in pet play. Rugs or knee pads help.'),
('Cuffs','Padded wrist or ankle restraints, often clipped together or to the bed.'),
('D/s','Dominance and submission: one partner leads, the other gladly follows, by agreement.'),
('Daddy Dom','A nurturing, protective Dominant who mixes firm rules with lots of care. Between adults only.'),
('Day collar','A discreet everyday collar — often a necklace or bracelet — that looks like ordinary jewellery.'),
('Debrief','A calm conversation after play about what worked, what didn’t and how each of you feels.'),
('Degradation (consensual)','Carefully negotiated play with demeaning words or roles that never carries outside the scene.'),
('Devotion','Wholehearted dedication to a partner and the dynamic, shown in small daily acts.'),
('Discipline','Agreed consequences for broken rules, aimed at growth and connection, not harm.'),
('Discipline journal','A notebook where a sub records rules, slips, lessons and reflections.'),
('Display position','A pose that shows the sub off — chin up, shoulders back, hands behind the head or back.'),
('Dom drop','The Dominant’s version of drop — tiredness, doubt or sadness after play. Doms need care too.'),
('Dom/me','A gender-neutral way of writing Dom or Domme.'),
('Domestic discipline','A relationship style where agreed rules have agreed consequences at home.'),
('Dominance','Taking the lead with responsibility: setting the pace, making decisions and protecting the other’s wellbeing.'),
('Dominant (Dom)','The partner who takes control, sets rules and guides the dynamic — and carries responsibility for care.'),
('Dominatrix','A female Dominant, often a professional, known for her commanding presence.'),
('Domme','A female Dominant.'),
('Dungeon','A room or space set up for kink play. Yours can be a corner of the bedroom.'),
('Dungeon monitor (DM)','A safety volunteer at kink events who watches scenes and steps in if needed.'),
('Edge play','Higher-risk activities beyond most people’s limits. This app never suggests them.'),
('Edging','Bringing someone close to the peak and stopping, again and again, to build intensity.'),
('Emotional aftercare','Reassurance, praise and closeness after play so big feelings land softly.'),
('Enthusiastic consent','A clear, eager yes — not silence, pressure or reluctant agreement.'),
('Erotic hypnosis','Using relaxed, suggestive talk to guide a willing partner into a dreamy, focused state.'),
('Exhibitionism','Enjoying being seen. Between a couple it can be as simple as dancing for your partner.'),
('Eye contact protocol','Rules about when the sub may look at her Dom — eyes lowered until invited, for example.'),
('Feather tickler','A feather wand for light, teasing sensation play.'),
('Fetish','A strong focus of desire on a particular object, material, body part or act.'),
('Fetish wear','Clothing that heightens the mood: leather, latex, lace, corsets and collars.'),
('Flogger','A handle with many soft tails, used for rhythmic thuddy or stingy sensation.'),
('Flogging','Rhythmic strokes with a flogger on the upper back or bottom, from soothing to intense.'),
('FLR','Female-Led Relationship: a dynamic where the woman holds authority.'),
('Foot worship','Adoring a partner’s feet with massage, kisses and attention.'),
('Forced orgasm','Consensual play where the Dom keeps bringing the sub over the edge, within agreed limits and safewords.'),
('Formal address','Speaking with titles and set phrases: “Yes, Sir,” “May I…,” “Thank you, Sir.”'),
('Free use','An agreed openness to affection or intimacy at any time — always revocable, always within limits.'),
('Frog tie','A rope tie that folds the leg and binds ankle to thigh. Check circulation often.'),
('Funishment','A “punishment” both of you secretly (or openly) enjoy. Brats love these.'),
('Fur mitt','A soft fur glove for slow, stroking sensation play.'),
('Futomomo','The Japanese name for a rope tie binding a bent leg — the frog tie.'),
('Gag','Something that muffles speech. Agree a non-verbal safeword first and never block breathing.'),
('Gear','Your collection of toys, restraints and implements.'),
('Good girl','Classic praise for a sub who pleases her Dom. Simple words, huge effect.'),
('Greeting ritual','The way a sub greets her Dom — at the door, kneeling, with a kiss and his title.'),
('Grounding','Bringing someone back to the present after play: a blanket, their name, a drink, slow breathing.'),
('Hair pulling','A firm grip at the base of the hair for a sense of control — never yanking.'),
('Handcuffs','Metal or padded wrist restraints. Padded is kinder; keep the key close.'),
('Handler','The person who cares for and trains a pet in pet play.'),
('Hard limit','Something that is never on the table. Respected without debate.'),
('Harness (rope)','A decorative rope pattern tied around the torso.'),
('Head of household (HoH)','A partner who takes the lead in household decisions within a loving, agreed structure.'),
('Headspace','The mental state someone is in during play — submissive, dominant, playful, pet or calm.'),
('Heel','A pet-play command to stay close at the handler’s side.'),
('Hemp rope','Natural-fibre rope with a rustic feel and good grip. Needs conditioning.'),
('High protocol','Formal, strict rules — titles, positions, permission for everything.'),
('Hishi','A diamond pattern in rope work, created by repeated crossings.'),
('Hogtie','Wrists and ankles tied together behind the back. Advanced — keep it short and well supported.'),
('House rules','The agreed rules for daily life in a dynamic, usually written down.'),
('Humiliation (consensual)','Playful embarrassment that both enjoy, within clear limits. Never used outside the agreement.'),
('Ice play','Running ice over skin for a sharp, cold thrill. Keep it moving.'),
('Impact play','Striking with hands or implements for sensation — spanking, paddling, flogging.'),
('Implement','Any tool used for impact: paddle, crop, flogger, hairbrush.'),
('Informed consent','Agreeing with full understanding of what will happen and any risks involved.'),
('Inspection','When the Dom checks the sub’s appearance, posture or completed task.'),
('Interrogation scene','Roleplay where secrets are “extracted” through teasing and tickles.'),
('Jute rope','Traditional natural rope used in shibari — light, grippy and beautiful against skin.'),
('Karada','A decorative rope “dress” tied around the torso that doesn’t restrict movement.'),
('Keyholder','The partner who holds the key — to a lock, a chastity device or simply the decision.'),
('Kinbaku','The Japanese art of erotic rope bondage, focused on connection between the two people.'),
('Kink','Any non-conventional desire or practice enjoyed consensually.'),
('Kink inventory','A list of activities each partner rates — yes, no, maybe — to compare interests.'),
('Kink-friendly','Accepting of kink without judgement — said of a shop, therapist or doctor.'),
('Kinkster','Someone who enjoys kink.'),
('Kitten play','Pet play as a playful, curious, purring kitten.'),
('Kneeling','A classic posture of respect and surrender. Cushions are always allowed.'),
('Latex','Shiny rubber clothing loved for its look, feel and squeeze. Check for allergies first.'),
('Leash','A lead clipped to a collar for guiding a pet in play.'),
('Leash training','Practising walking at heel on a leash in pet play.'),
('Leather','Both a material and a kink culture of leather clothing, gear and respect.'),
('Lifestyle','Living a kink dynamic as part of daily life, not only in scenes.'),
('Limits list','A written list of hard and soft limits, revisited as things change.'),
('Lines','Writing a sentence many times as a penance. Old school and effective.'),
('Low protocol','Relaxed everyday rules — small rituals that keep the dynamic present.'),
('Maid play','Roleplay as a maid serving her employer, often in a frilly uniform.'),
('Maintenance','Scheduled discipline that isn’t for a slip — a reminder of the dynamic.'),
('Mantra','A phrase a sub repeats to focus her submission, like “I am his good girl.”'),
('Massage candle','A low-temperature candle whose melted wax becomes warm massage oil.'),
('Master','A Dominant title, especially in Master/slave relationships.'),
('Master/slave (M/s)','A deep power exchange where the slave consents to extensive authority — always by choice, always revocable.'),
('Medium protocol','In-between rules: some formality without the full ceremony.'),
('Mental bondage','Holding still by command alone, no restraints: “Don’t move.”'),
('Mind games','Playful psychological teasing — suspense, misdirection — agreed in advance.'),
('Mistress','A title for a female Dominant.'),
('Munch','A casual, non-sexual social meetup for kinky people, usually in a café or pub.'),
('Nadu','A formal kneeling position: knees apart, back straight, hands palms-down on the thighs.'),
('Negotiation','Talking through desires, limits, safewords and aftercare before a scene.'),
('Nerve safety','Avoiding pressure on nerves at the wrists, upper arms and ankles during bondage. Tingling means stop.'),
('Non-verbal safeword','A signal — dropping an object, tapping three times — used when speaking isn’t easy.'),
('Nylon rope','Smooth, washable synthetic rope. Knots can slip and fast pulls can cause friction burn.'),
('O/p','Owner/pet: a dynamic where one partner is the owner and the other the pet.'),
('Obedience','Following instructions willingly and promptly.'),
('Obedience training','Practising commands, positions and responses until they feel natural.'),
('Objectification','Consensual play where a sub becomes an object — furniture, an ornament — for a while.'),
('Ongoing consent','Consent that’s checked throughout, not given once and assumed forever.'),
('Orgasm control','The Dom decides when — or whether — the sub may finish.'),
('Orgasm denial','Withholding release for a set time to build longing.'),
('Orgasm on command','Finishing only when told to — not a moment before.'),
('Over the knee (OTK)','A classic spanking position draped across the Dom’s lap.'),
('Over-the-door restraints','Cuffs anchored over the top of a closed door for standing bondage. Never hang body weight from them.'),
('Overstimulation','Continuing sensation past the usual peak. Intense, so check in often.'),
('Owner','A Dominant who “owns” a consenting sub or pet within their dynamic.'),
('Ownership','The feeling of belonging to a partner, by mutual agreement.'),
('Pacing','Adjusting speed and intensity to your partner’s responses.'),
('Paddle','A flat implement for impact play, usually wood or leather.'),
('Paddling','Impact play with a paddle.'),
('Permission','Asking before doing something — sitting, speaking, finishing — as part of the dynamic.'),
('Pervertables','Everyday household items used as toys — wooden spoons, clothespins, scarves.'),
('Pet','The submissive partner in pet play.'),
('Pet name','An affectionate name used for a partner in or out of play.'),
('Pet play','Roleplay where a partner becomes a playful pet — kitten, puppy, bunny — with care, tricks and treats.'),
('Physical aftercare','Water, snacks, warmth, skin care and rest after play.'),
('Play','Doing kink activities together.'),
('Play partner','The person you play with. Here, that’s your spouse.'),
('Pleasure Dom','A Dominant whose focus is the sub’s pleasure — teasing, spoiling and overwhelming her.'),
('Pony play','Pet play as a pony — prancing, grooming, harness and showing off.'),
('Positions','Agreed postures — kneel, wait, present, attention — that the sub learns to take on command.'),
('Power exchange','The consensual transfer of some control from one partner to the other.'),
('Praise','Specific, sincere approval. In D/s it’s both a reward and a powerful tool.'),
('Praise kink','Deep enjoyment of being praised — “good girl” can be the most powerful words.'),
('Predator/prey','A primal dynamic of chase and capture.'),
('Predicament bondage','Playful restraint where staying comfortable means choosing between two awkward options. Keep it gentle.'),
('Presenting','Taking an agreed position to show readiness and offer yourself to your Dom.'),
('PRICK','Personal Responsibility, Informed Consensual Kink — each person owns their choices.'),
('Primal play','Instinctive, playful wrestling and chasing — growls, pins and playful struggle.'),
('Princess sub','A sub who loves being spoiled and pampered as part of her submission.'),
('Processing','Talking through feelings after a scene or a slip.'),
('Protocol','Agreed rules of behaviour — how to speak, sit, greet and ask.'),
('Protocol slip','A minor breach of protocol, usually followed by a gentle correction.'),
('Punishment','A consequence for breaking a rule, aimed at correction. Compare funishment.'),
('Puppy play','Pet play as an eager, playful puppy — fetch, belly rubs and wagging.'),
('Quick-release knot','A knot that comes undone with one pull — essential for safe bondage.'),
('RACK','Risk-Aware Consensual Kink — knowing the risks of what you do and agreeing to them together.'),
('Remote toy','A vibrator controlled by app or remote, often by the other partner.'),
('Reward system','Earning privileges or treats through good behaviour — like this app’s points.'),
('Riding crop','A slim implement with a small leather tip for precise, light-to-sharp taps.'),
('Rigger','The person who ties the rope.'),
('Ritual','A repeated act that marks the dynamic — a morning greeting, kneeling at night, a collar kiss.'),
('Roleplay','Acting out characters and scenarios — boss and secretary, teacher and student.'),
('Rope bunny','The person who enjoys being tied.'),
('Rope marks','Temporary impressions left by rope that fade within hours.'),
('Rope top / rope bottom','The person tying and the person being tied.'),
('Rules','The agreed expectations a sub follows.'),
('S&M','Sadomasochism: the consensual giving and receiving of intensity or pain for pleasure.'),
('Sadist / masochist','Someone who enjoys giving (sadist) or receiving (masochist) consensual intensity.'),
('Safe zones','Fleshy areas suitable for impact (buttocks, thighs, upper back). Avoid spine, kidneys, joints and head.'),
('Safety shears','Blunt-tipped scissors kept nearby to cut rope quickly if needed.'),
('Safeword','An agreed word that stops a scene immediately, no questions, no penalty.'),
('SAM','Smart-Ass Masochist: a brat who provokes to get the intensity they crave.'),
('Scene','A planned or spontaneous session of kink play with a clear start and end.'),
('Scratching','Dragging nails across skin for a shivery sensation — lightly, never breaking the skin.'),
('Self-aftercare','Caring for yourself after play: rest, food, a walk, journaling.'),
('Sensation play','Exploring touch — feathers, ice, fur, nails — for heightened feeling.'),
('Sensory deprivation','Reducing senses — sight, sound — so each touch feels bigger. Agree a signal first.'),
('Sensual domination','Gentle, loving dominance focused on slow seduction and pleasure.'),
('Service submission','Submission expressed through acts of service — cooking, massages, care.'),
('Service top','A top who acts at the bottom’s request, focused on giving them what they want.'),
('Shibari','Japanese-inspired decorative rope bondage, admired for its beauty and patterns.'),
('Single-column tie','A basic rope tie around one limb or both wrists together — the first tie to learn.'),
('Sir','A respectful title for a male Dominant.'),
('Slapper','A flat leather implement that makes a loud crack with a light sting.'),
('Slave','A submissive in an M/s dynamic who consents to deep authority — always by choice.'),
('Slip','A small broken rule or forgotten protocol. Owned honestly, it’s an easy fix.'),
('Soft Dom','A gentle, nurturing Dominant who leads with warmth rather than strictness.'),
('Soft limit','Something that’s maybe, ask-first or only in certain circumstances.'),
('Somerville bowline','A secure, non-collapsing knot often used for single-column ties.'),
('Spanking','Striking the buttocks with a hand or implement, warmed up gradually.'),
('Spanking bench','A padded bench to kneel or lie over during impact play, keeping the body supported.'),
('Speech protocol','Rules about how the sub speaks: titles, permission to speak, set phrases.'),
('Spreader bar','A bar with cuffs at each end that keeps limbs apart.'),
('SSC','Safe, Sane and Consensual — a classic guiding principle for kink.'),
('St Andrew’s cross','An X-shaped frame to which a standing partner is cuffed for play.'),
('Struggle play','Playfully resisting restraint or a pin to feel the other’s strength. A tap ends it.'),
('Sub drop','A low mood that can follow a scene hours or days later. Extra aftercare helps.'),
('Subby','Slang for feeling submissive, soft and eager to please.'),
('Submission','Choosing to yield control to a trusted partner.'),
('Submissive (sub)','The partner who chooses to yield control within agreed limits. Submission is a gift, never an obligation.'),
('Subspace','A floaty, euphoric headspace some subs reach during intense play. Decisions wait until after.'),
('Surrender','Letting go of control fully and trusting your partner to hold it.'),
('Switch','Someone who enjoys both dominant and submissive roles, sometimes with the same partner.'),
('Switching','Changing roles between Dom and sub, in a scene or over time.'),
('Taken in hand (TiH)','A dynamic where one partner gently takes charge of the other’s wellbeing and behaviour.'),
('Tawse','A split leather strap for impact play, from the Scottish tradition.'),
('Teacher/student','A classic roleplay of lessons, rules and consequences.'),
('Tease and denial','Arousing without allowing release, for anticipation and longing.'),
('Temperature play','Using warm and cool things — ice, warm stones, massage-candle wax — on the skin.'),
('Thud vs sting','Thuddy impact feels deep and heavy (floggers); stingy impact is sharp and surface-level (crops).'),
('Tickle torture','Consensual restrained tickling until someone begs. A tap-out ends it.'),
('Title / honorific','A special name used for a partner — Sir, Master, Daddy, Good Girl — that signals the dynamic.'),
('Top','The partner doing the action in a scene — tying, spanking, teasing.'),
('Topping from the bottom','When a sub tries to steer the scene from below. Sometimes cheeky, sometimes worth discussing.'),
('Toppy','Slang for feeling dominant and in the mood to lead.'),
('Topspace','The focused, powerful headspace a top can reach during play.'),
('TPE','Total Power Exchange: a dynamic where the sub hands over control in most areas of life, by agreement.'),
('Traffic-light system','Green = all good, yellow = slow down or check in, red = stop now.'),
('Training','Gradual, structured learning of new behaviours, positions or skills.'),
('Training collar','A collar worn while a sub learns her Dom’s ways, before a formal collaring.'),
('Trust','The foundation of every power exchange.'),
('TTWD','“This Thing We Do” — a discreet way of referring to kink.'),
('Under-bed restraints','Straps that run under the mattress with a cuff at each corner.'),
('Uniform play','Roleplay with uniforms — maid, nurse, officer, secretary.'),
('Vanilla','Non-kinky intimacy or activities. Nothing wrong with vanilla — it’s a lovely flavour.'),
('Vetting','Checking someone’s trustworthiness before playing. Married couples have usually done this already.'),
('Waiting position','An agreed resting pose — often kneeling, hands on thighs — held while waiting for instruction.'),
('Wand','A powerful massager often used for intense vibration.'),
('Warm-up','Starting gently and building slowly so the skin and mind are ready for more.'),
('Wartenberg wheel','A small spiked pinwheel rolled lightly over skin for a tingly sensation.'),
('Wax play','Dripping low-temperature, body-safe candle wax on skin. Test the heat first.'),
('Whip','A long single-tail implement. Advanced and precise; it takes real practice and training.'),
('Worship','Showing adoration with touch, kisses, words and attention.'),
('Yes/No/Maybe list','A checklist where each partner marks activities yes, no or maybe.'),
('YKINMK','“Your Kink Is Not My Kink” (and that’s okay) — accepting tastes you don’t share.')
on conflict do nothing;

do $$ begin
  if (select count(*) from public.bm_library_entries where seed_key like 'idea:%') <> 666 then raise exception 'Library seed incomplete'; end if;
  if (select count(*) from public.bm_library_glossary) < 277 then raise exception 'Glossary seed incomplete'; end if;
end $$;

notify pgrst, 'reload schema';
