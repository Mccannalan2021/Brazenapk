-- Rebuild Part A Phase 4 (expand): structured records move out of bm_notes into real tables.
-- Today bm_notes holds 28 JSON record types next to plain love notes. This migration:
--   1) takes a verified snapshot first (bm_private.take_snapshot, 20261022120000);
--   2) creates one real, member-readable table per type, with the fields the app's parsers read, keyed by the
--      note's own id (so inbox items, deep links and references keep resolving);
--   3) copies every existing note (backfill) and keeps copying while the current app still writes notes (mirror
--      trigger, after insert/update on bm_notes; a copy problem is recorded, never blocks the app's save);
--   4) records every note a screen can't read today in bm_private.notes_unparsed (with the reason), so the counts
--      reconcile: notes of a type = rows copied + unparsed. The migration fails (nothing applied) if any type
--      doesn't reconcile;
--   5) adds bm_love_notes (only plain love notes) and bm_relationships.engine_version (1 = current app; the
--      per-couple switch to the new tables arrives in the next migration and runs only after the full review).
-- Nothing in bm_notes is changed or deleted; the app keeps working unchanged. New tables are read-only for
-- members until the switch. Rollback (new migration): drop trigger bm_note_sync, the functions, the view and
-- the new tables (they are copies; bm_notes is the source until the switch).

select bm_private.take_snapshot('before Part A Phase 4 tables');

alter table public.bm_relationships add column if not exists engine_version smallint not null default 1
  check (engine_version in (1, 2));

create function bm_private.jstr(j jsonb, k text) returns text language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j -> k) = 'string' then j ->> k end
$$;

create function bm_private.jnum(j jsonb, k text) returns numeric language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j -> k) = 'number' then (j ->> k)::numeric end
$$;

create table bm_private.notes_unparsed (
  note_id uuid primary key references public.bm_notes(id),
  relationship_id uuid not null,
  note_type text not null,
  reason text not null,
  recorded_at timestamptz not null default now()
);

alter table bm_private.notes_unparsed enable row level security;

revoke all on bm_private.notes_unparsed from public, anon, authenticated;

-- Every ticked day of a reminder, kept for good (the note itself keeps only the last 60 days).
create table public.bm_reminder_completions (
  reminder_id uuid not null,
  relationship_id uuid not null references public.bm_relationships(id),
  day date not null,
  created_at timestamptz not null default now(),
  primary key (reminder_id, day)
);

create index on public.bm_reminder_completions(relationship_id, day desc);

alter table public.bm_reminder_completions enable row level security;

revoke all on public.bm_reminder_completions from public, anon, authenticated;

grant select on public.bm_reminder_completions to authenticated;

create policy members_read on public.bm_reminder_completions for select to authenticated
  using (bm_private.role_in(relationship_id) is not null);

-- partner-alert → public.bm_alerts
create table public.bm_alerts (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  version smallint,
  event text,
  message text,
  notes text,
  proof_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_alerts is 'Partner alerts (Notify partner). Immutable once shared. Copied from bm_notes type "partner-alert" (same id).';

create index on public.bm_alerts(relationship_id, created_at desc);

create index on public.bm_alerts(author_id);

-- permission-request → public.bm_permission_requests
create table public.bm_permission_requests (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  act text,
  message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_permission_requests is 'Ask permission: one request. Copied from bm_notes type "permission-request" (same id).';

create index on public.bm_permission_requests(relationship_id, created_at desc);

create index on public.bm_permission_requests(author_id);

-- permission-answer → public.bm_permission_answers
create table public.bm_permission_answers (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  request_id uuid,
  decision text,
  note text,
  spot text,
  spot_other text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_permission_answers is 'The partner''s yes or no to a permission request. Copied from bm_notes type "permission-answer" (same id).';

create index on public.bm_permission_answers(relationship_id, created_at desc);

create index on public.bm_permission_answers(author_id);

-- permission-report → public.bm_permission_reports
create table public.bm_permission_reports (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  request_id uuid,
  spot text,
  spot_other text,
  description text,
  proof_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_permission_reports is 'His report (and optional proof) after an approved request. Copied from bm_notes type "permission-report" (same id).';

create index on public.bm_permission_reports(relationship_id, created_at desc);

create index on public.bm_permission_reports(author_id);

-- submission → public.bm_task_submissions
create table public.bm_task_submissions (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  occurrence_id uuid,
  text text,
  photo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_task_submissions is 'Her words or photo with a Good Girl task submission. Copied from bm_notes type "submission" (same id).';

create index on public.bm_task_submissions(relationship_id, created_at desc);

create index on public.bm_task_submissions(author_id);

-- penance-submission → public.bm_penance_submissions
create table public.bm_penance_submissions (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  punishment_id uuid,
  text text,
  photo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_penance_submissions is 'Her words or photo when paying a penance. Copied from bm_notes type "penance-submission" (same id).';

create index on public.bm_penance_submissions(relationship_id, created_at desc);

create index on public.bm_penance_submissions(author_id);

-- penance-review → public.bm_penance_reviews
create table public.bm_penance_reviews (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  punishment_id uuid,
  verdict text,
  feedback text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_penance_reviews is 'His verdict on a paid penance. Copied from bm_notes type "penance-review" (same id).';

create index on public.bm_penance_reviews(relationship_id, created_at desc);

create index on public.bm_penance_reviews(author_id);

-- calendar-entry → public.bm_diary_days
create table public.bm_diary_days (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  day date,
  positions text,
  toys text,
  acts text,
  orgasm text,
  liked text,
  disliked text,
  notes text,
  stress smallint,
  loved smallint,
  period text,
  photo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_diary_days is 'Diary / shared calendar day, one per author per day (period lives here until Family Planning). Copied from bm_notes type "calendar-entry" (same id).';

create index on public.bm_diary_days(relationship_id, created_at desc);

create index on public.bm_diary_days(author_id);

-- experience → public.bm_experiences
create table public.bm_experiences (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  category text,
  status text,
  date_text text,
  notes text,
  photo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_experiences is 'Our experiences. The experience''s name is note_title. Copied from bm_notes type "experience" (same id).';

create index on public.bm_experiences(relationship_id, created_at desc);

create index on public.bm_experiences(author_id);

-- experience-review → public.bm_experience_reviews
create table public.bm_experience_reviews (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  entry_id uuid,
  feeling text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_experience_reviews is 'A partner''s feedback on an experience. Copied from bm_notes type "experience-review" (same id).';

create index on public.bm_experience_reviews(relationship_id, created_at desc);

create index on public.bm_experience_reviews(author_id);

-- house-rule → public.bm_house_rules
create table public.bm_house_rules (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  title text,
  body text,
  category text,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_house_rules is 'His house rules. Copied from bm_notes type "house-rule" (same id).';

create index on public.bm_house_rules(relationship_id, created_at desc);

create index on public.bm_house_rules(author_id);

-- house-settings → public.bm_house_settings
create table public.bm_house_settings (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  base_points numeric,
  bonus_points numeric,
  multipliers jsonb,
  penance_categories jsonb,
  penance_tiers jsonb,
  restitution jsonb,
  pet_full_hours numeric,
  pet_xp_curve numeric,
  pet_hunger_alert numeric,
  pet_food_value numeric,
  reward_streams jsonb,
  penance_overrides jsonb,
  task_difficulty jsonb,
  removed_ids jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_house_settings is 'House economy, penance calibration and pet tuning (raw values; the app clamps on read). Copied from bm_notes type "house-settings" (same id).';

create index on public.bm_house_settings(relationship_id, created_at desc);

create index on public.bm_house_settings(author_id);

-- good-girl-level → public.bm_good_girl_levels
create table public.bm_good_girl_levels (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  level numeric,
  level_updated_at text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_good_girl_levels is 'His Good Girl level for her (0-100). Copied from bm_notes type "good-girl-level" (same id).';

create index on public.bm_good_girl_levels(relationship_id, created_at desc);

create index on public.bm_good_girl_levels(author_id);

-- daily-reminder → public.bm_reminders
create table public.bm_reminders (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  title text,
  details text,
  time text,
  repeat text,
  start_date date,
  status text,
  auto text,
  link text,
  rev integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_reminders is 'Daily reminders (each partner''s own list). Ticked days are in bm_reminder_completions. Copied from bm_notes type "daily-reminder" (same id).';

create index on public.bm_reminders(relationship_id, created_at desc);

create index on public.bm_reminders(author_id);

-- reminder-approval → public.bm_reminder_approvals
create table public.bm_reminder_approvals (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  reminder_id uuid,
  rev integer,
  status text,
  points integer,
  note text,
  approved_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_reminder_approvals is 'His decision on one version (rev) of her reminder. Copied from bm_notes type "reminder-approval" (same id).';

create index on public.bm_reminder_approvals(relationship_id, created_at desc);

create index on public.bm_reminder_approvals(author_id);

-- husband-task → public.bm_favour_tasks
create table public.bm_favour_tasks (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  title text,
  details text,
  time text,
  repeat text,
  start_date date,
  status text,
  auto text,
  link text,
  points integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_favour_tasks is 'Tasks she sets him (His rewards / Favours). Copied from bm_notes type "husband-task" (same id).';

create index on public.bm_favour_tasks(relationship_id, created_at desc);

create index on public.bm_favour_tasks(author_id);

-- husband-task-done → public.bm_favour_task_done
create table public.bm_favour_task_done (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  task_id uuid,
  day date,
  points integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_favour_task_done is 'One day of a favour task he completed. Copied from bm_notes type "husband-task-done" (same id).';

create index on public.bm_favour_task_done(relationship_id, created_at desc);

create index on public.bm_favour_task_done(author_id);

-- wifely-favour → public.bm_favours
create table public.bm_favours (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  title text,
  details text,
  cost integer,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_favours is 'Wifely favours she offers him. Copied from bm_notes type "wifely-favour" (same id).';

create index on public.bm_favours(relationship_id, created_at desc);

create index on public.bm_favours(author_id);

-- favour-claim → public.bm_favour_claims
create table public.bm_favour_claims (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  favour_id uuid,
  title text,
  cost integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_favour_claims is 'His claim of a wifely favour (pending until she gives it). Copied from bm_notes type "favour-claim" (same id).';

create index on public.bm_favour_claims(relationship_id, created_at desc);

create index on public.bm_favour_claims(author_id);

-- favour-given → public.bm_favour_given
create table public.bm_favour_given (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  claim_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_favour_given is 'She marked his claimed favour as given. Copied from bm_notes type "favour-given" (same id).';

create index on public.bm_favour_given(relationship_id, created_at desc);

create index on public.bm_favour_given(author_id);

-- pet-purchase → public.bm_pet_purchases
create table public.bm_pet_purchases (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  item text,
  cost integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_pet_purchases is 'Pet wardrobe purchases (paw coins). Copied from bm_notes type "pet-purchase" (same id).';

create index on public.bm_pet_purchases(relationship_id, created_at desc);

create index on public.bm_pet_purchases(author_id);

-- us-entry → public.bm_entries
create table public.bm_entries (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  category text,
  text text,
  photo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_entries is 'Your words (Us entries and combined goals). Copied from bm_notes type "us-entry" (same id).';

create index on public.bm_entries(relationship_id, created_at desc);

create index on public.bm_entries(author_id);

-- scott-report → public.bm_scott_reports
create table public.bm_scott_reports (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  report text,
  generated_at text,
  entry_count integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_scott_reports is 'Scott''s marital synthesis reports. Copied from bm_notes type "scott-report" (same id).';

create index on public.bm_scott_reports(relationship_id, created_at desc);

create index on public.bm_scott_reports(author_id);

-- quote → public.bm_questions
create table public.bm_questions (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  excerpt text,
  question text,
  where_path text,
  where_breadcrumb text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_questions is 'Questions (press and hold to ask). Copied from bm_notes type "quote" (same id).';

create index on public.bm_questions(relationship_id, created_at desc);

create index on public.bm_questions(author_id);

-- quote-reply → public.bm_question_replies
create table public.bm_question_replies (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  quote_id uuid,
  body text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_question_replies is 'Replies in a question thread. Copied from bm_notes type "quote-reply" (same id).';

create index on public.bm_question_replies(relationship_id, created_at desc);

create index on public.bm_question_replies(author_id);

-- bug-report → public.bm_bug_reports
create table public.bm_bug_reports (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  kind text,
  title text,
  details text,
  severity text,
  where_path text,
  where_breadcrumb text,
  photo text,
  photo_failed boolean,
  diagnostics jsonb,
  reporter_role text,
  logged_at text,
  bug_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_bug_reports is 'Bug log (kind ''bug''; ''feature'' requests arrive in Part B). Copied from bm_notes type "bug-report" (same id).';

create index on public.bm_bug_reports(relationship_id, created_at desc);

create index on public.bm_bug_reports(author_id);

-- bug-status → public.bm_bug_status_events
create table public.bm_bug_status_events (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  report_id uuid,
  status text,
  by_role text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_bug_status_events is 'Status changes of a logged bug (latest wins). Copied from bm_notes type "bug-status" (same id).';

create index on public.bm_bug_status_events(relationship_id, created_at desc);

create index on public.bm_bug_status_events(author_id);

-- position-unlock → public.bm_position_unlocks
create table public.bm_position_unlocks (
  id uuid primary key,
  relationship_id uuid not null references public.bm_relationships(id),
  author_id uuid references auth.users(id) on delete set null,
  note_title text not null default '',
  position_id uuid,
  name text,
  category text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_position_unlocks is 'Positions drawn on the wheel (unlocked for both, earliest draw wins). Copied from bm_notes type "position-unlock" (same id).';

create index on public.bm_position_unlocks(relationship_id, created_at desc);

create index on public.bm_position_unlocks(author_id);

-- Members read; nobody writes directly yet (writes arrive with the per-couple switch).
do $$ declare t text; begin
  foreach t in array array['bm_alerts','bm_permission_requests','bm_permission_answers','bm_permission_reports','bm_task_submissions','bm_penance_submissions','bm_penance_reviews','bm_diary_days','bm_experiences','bm_experience_reviews','bm_house_rules','bm_house_settings','bm_good_girl_levels','bm_reminders','bm_reminder_approvals','bm_favour_tasks','bm_favour_task_done','bm_favours','bm_favour_claims','bm_favour_given','bm_pet_purchases','bm_entries','bm_scott_reports','bm_questions','bm_question_replies','bm_bug_reports','bm_bug_status_events','bm_position_unlocks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy members_read on public.%I for select to authenticated using (bm_private.role_in(relationship_id) is not null)', t);
  end loop;
end $$;

-- Copies one note into its real table (insert or refresh). Notes a screen can't read today go to
-- bm_private.notes_unparsed with the reason, so every structured note is accounted for.
create function bm_private.sync_note(n public.bm_notes) returns void
language plpgsql security definer set search_path = '' as $$
declare j jsonb := bm_private.note_json(n.body); t text := j->>'type'; ok boolean := false;
begin
  if t is null or jsonb_typeof(j->'type') <> 'string' then return; end if;
  if false then null;
  elsif t = 'partner-alert' then
    if j->'version' in ('1'::jsonb,'2'::jsonb) and bm_private.jstr(j,'event') in ('masturbation','orgasm','touch','cuddle','kiss','miss_you','thinking','playful','time','support','aftercare','space','talk','custom') and jsonb_typeof(j->'message')='string' and jsonb_typeof(j->'notes')='string' and (j->'version'='1'::jsonb or (length(btrim(j->>'message'))>0 and (j->'proof' is null or j->'proof'='null'::jsonb or jsonb_typeof(j->'proof'->'path')='string'))) then
      insert into public.bm_alerts(id, relationship_id, author_id, note_title, version, event, message, notes, proof_path, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, (j->>'version')::smallint, bm_private.jstr(j,'event'), bm_private.jstr(j,'message'), bm_private.jstr(j,'notes'), bm_private.jstr(j->'proof','path'), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, version=excluded.version, event=excluded.event, message=excluded.message, notes=excluded.notes, proof_path=excluded.proof_path, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_alerts where id = n.id;
    end if;
  elsif t = 'permission-request' then
    if j->'version'='1'::jsonb and bm_private.jstr(j,'act') in ('touch','orgasm','both') and jsonb_typeof(j->'message')='string' then
      insert into public.bm_permission_requests(id, relationship_id, author_id, note_title, act, message, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.jstr(j,'act'), bm_private.jstr(j,'message'), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, act=excluded.act, message=excluded.message, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_permission_requests where id = n.id;
    end if;
  elsif t = 'permission-answer' then
    if j->'version'='1'::jsonb and bm_private.valid_uuid(bm_private.jstr(j,'request_id')) is not null and bm_private.jstr(j,'decision') in ('approved','denied') and jsonb_typeof(j->'note')='string' then
      insert into public.bm_permission_answers(id, relationship_id, author_id, note_title, request_id, decision, note, spot, spot_other, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'request_id')), bm_private.jstr(j,'decision'), bm_private.jstr(j,'note'), bm_private.jstr(j,'spot'), bm_private.jstr(j,'spot_other'), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, request_id=excluded.request_id, decision=excluded.decision, note=excluded.note, spot=excluded.spot, spot_other=excluded.spot_other, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_permission_answers where id = n.id;
    end if;
  elsif t = 'permission-report' then
    if j->'version'='1'::jsonb and bm_private.valid_uuid(bm_private.jstr(j,'request_id')) is not null and bm_private.jstr(j,'spot') in ('inside','mouth','face','chest','tummy','back','bum','thighs','feet','tissue','his_choice','other') and jsonb_typeof(j->'description')='string' then
      insert into public.bm_permission_reports(id, relationship_id, author_id, note_title, request_id, spot, spot_other, description, proof_path, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'request_id')), bm_private.jstr(j,'spot'), bm_private.jstr(j,'spot_other'), bm_private.jstr(j,'description'), bm_private.jstr(j->'proof','path'), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, request_id=excluded.request_id, spot=excluded.spot, spot_other=excluded.spot_other, description=excluded.description, proof_path=excluded.proof_path, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_permission_reports where id = n.id;
    end if;
  elsif t = 'submission' then
    if j->'version'='1'::jsonb and bm_private.valid_uuid(bm_private.jstr(j,'occurrence_id')) is not null then
      insert into public.bm_task_submissions(id, relationship_id, author_id, note_title, occurrence_id, text, photo, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'occurrence_id')), coalesce(bm_private.jstr(j,'text'),''), nullif(bm_private.jstr(j,'photo'),''), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, occurrence_id=excluded.occurrence_id, text=excluded.text, photo=excluded.photo, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_task_submissions where id = n.id;
    end if;
  elsif t = 'penance-submission' then
    if j->'version'='1'::jsonb and bm_private.valid_uuid(bm_private.jstr(j,'punishment_id')) is not null then
      insert into public.bm_penance_submissions(id, relationship_id, author_id, note_title, punishment_id, text, photo, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'punishment_id')), coalesce(bm_private.jstr(j,'text'),''), nullif(bm_private.jstr(j,'photo'),''), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, punishment_id=excluded.punishment_id, text=excluded.text, photo=excluded.photo, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_penance_submissions where id = n.id;
    end if;
  elsif t = 'penance-review' then
    if j->'version'='1'::jsonb and bm_private.valid_uuid(bm_private.jstr(j,'punishment_id')) is not null and bm_private.jstr(j,'verdict') in ('accepted','revise') then
      insert into public.bm_penance_reviews(id, relationship_id, author_id, note_title, punishment_id, verdict, feedback, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'punishment_id')), bm_private.jstr(j,'verdict'), coalesce(bm_private.jstr(j,'feedback'),''), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, punishment_id=excluded.punishment_id, verdict=excluded.verdict, feedback=excluded.feedback, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_penance_reviews where id = n.id;
    end if;
  elsif t = 'calendar-entry' then
    if j->'version'='1'::jsonb and bm_private.valid_day(bm_private.jstr(j,'date')) is not null and jsonb_typeof(j->'positions')='string' and jsonb_typeof(j->'toys')='string' and jsonb_typeof(j->'acts')='string' and jsonb_typeof(j->'orgasm')='string' and jsonb_typeof(j->'liked')='string' and jsonb_typeof(j->'disliked')='string' and jsonb_typeof(j->'notes')='string' and bm_private.jstr(j,'period') in ('Not shared','No period','Period started','Light flow','Medium flow','Heavy flow','Spotting','Period ended') and (j->'stress' is null or j->'stress'='null'::jsonb or (jsonb_typeof(j->'stress')='number' and (j->>'stress')::numeric in (1,2,3,4,5,6,7,8,9,10))) and (j->'loved' is null or j->'loved'='null'::jsonb or (jsonb_typeof(j->'loved')='number' and (j->>'loved')::numeric in (1,2,3,4,5,6,7,8,9,10))) then
      insert into public.bm_diary_days(id, relationship_id, author_id, note_title, day, positions, toys, acts, orgasm, liked, disliked, notes, stress, loved, period, photo, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_day(bm_private.jstr(j,'date')), bm_private.jstr(j,'positions'), bm_private.jstr(j,'toys'), bm_private.jstr(j,'acts'), bm_private.jstr(j,'orgasm'), bm_private.jstr(j,'liked'), bm_private.jstr(j,'disliked'), bm_private.jstr(j,'notes'), (case when jsonb_typeof(j->'stress')='number' then trunc((j->>'stress')::numeric)::smallint end), (case when jsonb_typeof(j->'loved')='number' then trunc((j->>'loved')::numeric)::smallint end), bm_private.jstr(j,'period'), nullif(bm_private.jstr(j,'photo'),''), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, day=excluded.day, positions=excluded.positions, toys=excluded.toys, acts=excluded.acts, orgasm=excluded.orgasm, liked=excluded.liked, disliked=excluded.disliked, notes=excluded.notes, stress=excluded.stress, loved=excluded.loved, period=excluded.period, photo=excluded.photo, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_diary_days where id = n.id;
    end if;
  elsif t = 'experience' then
    if j->'version'='1'::jsonb and jsonb_typeof(j->'notes')='string' and bm_private.jstr(j,'category') in ('Positions','Toys','Acts','Places','Connection','Other') and bm_private.jstr(j,'status') in ('Want to try','Tried','Try again','Not for us') and jsonb_typeof(j->'date')='string' then
      insert into public.bm_experiences(id, relationship_id, author_id, note_title, category, status, date_text, notes, photo, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.jstr(j,'category'), bm_private.jstr(j,'status'), bm_private.jstr(j,'date'), bm_private.jstr(j,'notes'), nullif(bm_private.jstr(j,'photo'),''), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, category=excluded.category, status=excluded.status, date_text=excluded.date_text, notes=excluded.notes, photo=excluded.photo, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_experiences where id = n.id;
    end if;
  elsif t = 'experience-review' then
    if j->'version'='1'::jsonb and jsonb_typeof(j->'notes')='string' and bm_private.valid_uuid(bm_private.jstr(j,'entry_id')) is not null and jsonb_typeof(j->'feeling')='string' then
      insert into public.bm_experience_reviews(id, relationship_id, author_id, note_title, entry_id, feeling, notes, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'entry_id')), bm_private.jstr(j,'feeling'), bm_private.jstr(j,'notes'), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, entry_id=excluded.entry_id, feeling=excluded.feeling, notes=excluded.notes, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_experience_reviews where id = n.id;
    end if;
  elsif t = 'house-rule' then
    if length(btrim(coalesce(bm_private.jstr(j,'title'),'')))>0 then
      insert into public.bm_house_rules(id, relationship_id, author_id, note_title, title, body, category, status, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, btrim(j->>'title'), coalesce(bm_private.jstr(j,'body'),''), coalesce(nullif(btrim(coalesce(bm_private.jstr(j,'category'),'')),''),'Other'), case when bm_private.jstr(j,'status') in ('active','archived') then j->>'status' else 'draft' end, n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, title=excluded.title, body=excluded.body, category=excluded.category, status=excluded.status, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_house_rules where id = n.id;
    end if;
  elsif t = 'house-settings' then
    if true then
      insert into public.bm_house_settings(id, relationship_id, author_id, note_title, base_points, bonus_points, multipliers, penance_categories, penance_tiers, restitution, pet_full_hours, pet_xp_curve, pet_hunger_alert, pet_food_value, reward_streams, penance_overrides, task_difficulty, removed_ids, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.jnum(j->'economy','basePoints'), bm_private.jnum(j->'economy','bonusPoints'), j->'economy'->'multipliers', j->'penance'->'categories', j->'penance'->'tiers', j->'penance'->'restitution', bm_private.jnum(j->'pet','fullHours'), bm_private.jnum(j->'pet','xpCurve'), bm_private.jnum(j->'pet','hungerAlert'), bm_private.jnum(j->'pet','foodValue'), j->'rewards', j->'penances', j->'tasks', j->'removed', n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, base_points=excluded.base_points, bonus_points=excluded.bonus_points, multipliers=excluded.multipliers, penance_categories=excluded.penance_categories, penance_tiers=excluded.penance_tiers, restitution=excluded.restitution, pet_full_hours=excluded.pet_full_hours, pet_xp_curve=excluded.pet_xp_curve, pet_hunger_alert=excluded.pet_hunger_alert, pet_food_value=excluded.pet_food_value, reward_streams=excluded.reward_streams, penance_overrides=excluded.penance_overrides, task_difficulty=excluded.task_difficulty, removed_ids=excluded.removed_ids, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_house_settings where id = n.id;
    end if;
  elsif t = 'good-girl-level' then
    if jsonb_typeof(j->'level')='number' then
      insert into public.bm_good_girl_levels(id, relationship_id, author_id, note_title, level, level_updated_at, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, (case when jsonb_typeof(j->'level')='number' then (j->>'level')::numeric end), bm_private.jstr(j,'updated_at'), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, level=excluded.level, level_updated_at=excluded.level_updated_at, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_good_girl_levels where id = n.id;
    end if;
  elsif t = 'daily-reminder' then
    if length(btrim(coalesce(bm_private.jstr(j,'title'),'')))>0 and bm_private.valid_day(bm_private.jstr(j,'date')) is not null then
      insert into public.bm_reminders(id, relationship_id, author_id, note_title, title, details, time, repeat, start_date, status, auto, link, rev, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, btrim(j->>'title'), coalesce(bm_private.jstr(j,'details'),''), (case when bm_private.jstr(j,'time') ~ '^([01]\d|2[0-3]):[0-5]\d$' then j->>'time' else '' end), case when bm_private.jstr(j,'repeat') in ('daily','weekdays','weekends','once') then j->>'repeat' else 'daily' end, bm_private.valid_day(bm_private.jstr(j,'date')), case when j->>'status'='archived' then 'archived' else 'active' end, left(bm_private.jstr(j,'auto'),80), case when left(bm_private.jstr(j,'link'),1)='/' then left(j->>'link',120) end, (case when jsonb_typeof(j->'rev')='number' then trunc((j->>'rev')::numeric)::integer end), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, title=excluded.title, details=excluded.details, time=excluded.time, repeat=excluded.repeat, start_date=excluded.start_date, status=excluded.status, auto=excluded.auto, link=excluded.link, rev=excluded.rev, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_reminders where id = n.id;
    end if;
  elsif t = 'reminder-approval' then
    if bm_private.valid_uuid(bm_private.jstr(j,'reminder_id')) is not null and bm_private.jstr(j,'status') in ('approved','declined','unlocked') then
      insert into public.bm_reminder_approvals(id, relationship_id, author_id, note_title, reminder_id, rev, status, points, note, approved_on, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'reminder_id')), (case when jsonb_typeof(j->'rev')='number' then trunc((j->>'rev')::numeric)::integer end), bm_private.jstr(j,'status'), (case when jsonb_typeof(j->'points')='number' then trunc((j->>'points')::numeric)::integer end), coalesce(bm_private.jstr(j,'note'),''), bm_private.valid_day(bm_private.jstr(j,'approved_on')), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, reminder_id=excluded.reminder_id, rev=excluded.rev, status=excluded.status, points=excluded.points, note=excluded.note, approved_on=excluded.approved_on, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_reminder_approvals where id = n.id;
    end if;
  elsif t = 'husband-task' then
    if length(btrim(coalesce(bm_private.jstr(j,'title'),'')))>0 and bm_private.valid_day(bm_private.jstr(j,'date')) is not null then
      insert into public.bm_favour_tasks(id, relationship_id, author_id, note_title, title, details, time, repeat, start_date, status, auto, link, points, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, btrim(j->>'title'), coalesce(bm_private.jstr(j,'details'),''), (case when bm_private.jstr(j,'time') ~ '^([01]\d|2[0-3]):[0-5]\d$' then j->>'time' else '' end), case when bm_private.jstr(j,'repeat') in ('daily','weekdays','weekends','once') then j->>'repeat' else 'daily' end, bm_private.valid_day(bm_private.jstr(j,'date')), case when j->>'status'='archived' then 'archived' else 'active' end, left(bm_private.jstr(j,'auto'),80), case when left(bm_private.jstr(j,'link'),1)='/' then left(j->>'link',120) end, (case when jsonb_typeof(j->'points')='number' then trunc((j->>'points')::numeric)::integer end), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, title=excluded.title, details=excluded.details, time=excluded.time, repeat=excluded.repeat, start_date=excluded.start_date, status=excluded.status, auto=excluded.auto, link=excluded.link, points=excluded.points, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_favour_tasks where id = n.id;
    end if;
  elsif t = 'husband-task-done' then
    if bm_private.valid_uuid(bm_private.jstr(j,'task_id')) is not null and bm_private.valid_day(bm_private.jstr(j,'day')) is not null then
      insert into public.bm_favour_task_done(id, relationship_id, author_id, note_title, task_id, day, points, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'task_id')), bm_private.valid_day(bm_private.jstr(j,'day')), (case when jsonb_typeof(j->'points')='number' then trunc((j->>'points')::numeric)::integer end), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, task_id=excluded.task_id, day=excluded.day, points=excluded.points, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_favour_task_done where id = n.id;
    end if;
  elsif t = 'wifely-favour' then
    if length(btrim(coalesce(bm_private.jstr(j,'title'),'')))>0 then
      insert into public.bm_favours(id, relationship_id, author_id, note_title, title, details, cost, status, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, btrim(j->>'title'), coalesce(bm_private.jstr(j,'details'),''), (case when jsonb_typeof(j->'cost')='number' then trunc((j->>'cost')::numeric)::integer end), case when j->>'status'='archived' then 'archived' else 'active' end, n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, title=excluded.title, details=excluded.details, cost=excluded.cost, status=excluded.status, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_favours where id = n.id;
    end if;
  elsif t = 'favour-claim' then
    if bm_private.valid_uuid(bm_private.jstr(j,'favour_id')) is not null then
      insert into public.bm_favour_claims(id, relationship_id, author_id, note_title, favour_id, title, cost, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'favour_id')), coalesce(bm_private.jstr(j,'title'),''), (case when jsonb_typeof(j->'cost')='number' then trunc((j->>'cost')::numeric)::integer end), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, favour_id=excluded.favour_id, title=excluded.title, cost=excluded.cost, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_favour_claims where id = n.id;
    end if;
  elsif t = 'favour-given' then
    if bm_private.valid_uuid(bm_private.jstr(j,'claim_id')) is not null then
      insert into public.bm_favour_given(id, relationship_id, author_id, note_title, claim_id, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'claim_id')), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, claim_id=excluded.claim_id, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_favour_given where id = n.id;
    end if;
  elsif t = 'pet-purchase' then
    if bm_private.jstr(j,'item') in ('bow','tophat','crown','cap','sunhat','grad','helmet','flower','shades','specs','goggles','mask','cigarette','lollipop','rose','bone','pacifier','dress','bikini','swimsuit','tie','coat','kimono','chains','pearls','martini','wine','champagne','balloon','cash','whip','heart','pony','unicorn','pig','cow','camel','zebra','elephant','giraffe','bison','deer','turtle','croc','shark','whale','trex','dragon') and jsonb_typeof(j->'cost')='number' and (j->>'cost')::numeric>=0 then
      insert into public.bm_pet_purchases(id, relationship_id, author_id, note_title, item, cost, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.jstr(j,'item'), (case when jsonb_typeof(j->'cost')='number' then trunc((j->>'cost')::numeric)::integer end), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, item=excluded.item, cost=excluded.cost, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_pet_purchases where id = n.id;
    end if;
  elsif t = 'us-entry' then
    if j->'version'='1'::jsonb and bm_private.jstr(j,'category') in ('Reflection','Family thoughts','Readiness','Priorities','Emotional check-in','Desire','Journal response','Goal') and jsonb_typeof(j->'text')='string' then
      insert into public.bm_entries(id, relationship_id, author_id, note_title, category, text, photo, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.jstr(j,'category'), bm_private.jstr(j,'text'), nullif(bm_private.jstr(j,'photo'),''), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, category=excluded.category, text=excluded.text, photo=excluded.photo, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_entries where id = n.id;
    end if;
  elsif t = 'scott-report' then
    if j->'version'='1'::jsonb and length(btrim(coalesce(bm_private.jstr(j,'report'),'')))>0 and jsonb_typeof(j->'generated_at')='string' and jsonb_typeof(j->'entry_count')='number' then
      insert into public.bm_scott_reports(id, relationship_id, author_id, note_title, report, generated_at, entry_count, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.jstr(j,'report'), bm_private.jstr(j,'generated_at'), (case when jsonb_typeof(j->'entry_count')='number' then trunc((j->>'entry_count')::numeric)::integer end), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, report=excluded.report, generated_at=excluded.generated_at, entry_count=excluded.entry_count, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_scott_reports where id = n.id;
    end if;
  elsif t = 'quote' then
    if length(btrim(coalesce(bm_private.jstr(j,'excerpt'),'')))>0 and length(btrim(coalesce(bm_private.jstr(j,'question'),'')))>0 then
      insert into public.bm_questions(id, relationship_id, author_id, note_title, excerpt, question, where_path, where_breadcrumb, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, btrim(j->>'excerpt'), btrim(j->>'question'), bm_private.jstr(j->'where','path'), bm_private.jstr(j->'where','breadcrumb'), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, excerpt=excluded.excerpt, question=excluded.question, where_path=excluded.where_path, where_breadcrumb=excluded.where_breadcrumb, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_questions where id = n.id;
    end if;
  elsif t = 'quote-reply' then
    if bm_private.valid_uuid(bm_private.jstr(j,'quote_id')) is not null and length(btrim(coalesce(bm_private.jstr(j,'body'),'')))>0 then
      insert into public.bm_question_replies(id, relationship_id, author_id, note_title, quote_id, body, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'quote_id')), btrim(j->>'body'), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, quote_id=excluded.quote_id, body=excluded.body, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_question_replies where id = n.id;
    end if;
  elsif t = 'bug-report' then
    if length(coalesce(bm_private.jstr(j,'title'),''))>0 then
      insert into public.bm_bug_reports(id, relationship_id, author_id, note_title, kind, title, details, severity, where_path, where_breadcrumb, photo, photo_failed, diagnostics, reporter_role, logged_at, bug_key, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, 'bug', bm_private.jstr(j,'title'), coalesce(bm_private.jstr(j,'details'),''), case when bm_private.jstr(j,'severity') in ('annoying','broken','blocking') then j->>'severity' else 'broken' end, bm_private.jstr(j->'where','path'), bm_private.jstr(j->'where','breadcrumb'), nullif(bm_private.jstr(j,'photo'),''), coalesce(j->'photo_failed'='true'::jsonb,false), case when jsonb_typeof(j->'diagnostics')='object' then j->'diagnostics' end, case when bm_private.jstr(j,'role') in ('husband','wife') then j->>'role' else 'wife' end, bm_private.jstr(j,'logged_at'), left(nullif(bm_private.jstr(j,'key'),''),12), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, kind=excluded.kind, title=excluded.title, details=excluded.details, severity=excluded.severity, where_path=excluded.where_path, where_breadcrumb=excluded.where_breadcrumb, photo=excluded.photo, photo_failed=excluded.photo_failed, diagnostics=excluded.diagnostics, reporter_role=excluded.reporter_role, logged_at=excluded.logged_at, bug_key=excluded.bug_key, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_bug_reports where id = n.id;
    end if;
  elsif t = 'bug-status' then
    if bm_private.valid_uuid(bm_private.jstr(j,'report_id')) is not null and bm_private.jstr(j,'status') in ('open','in_progress','fixed') then
      insert into public.bm_bug_status_events(id, relationship_id, author_id, note_title, report_id, status, by_role, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'report_id')), bm_private.jstr(j,'status'), case when bm_private.jstr(j,'by_role') in ('husband','wife') then j->>'by_role' else 'wife' end, n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, report_id=excluded.report_id, status=excluded.status, by_role=excluded.by_role, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_bug_status_events where id = n.id;
    end if;
  elsif t = 'position-unlock' then
    if bm_private.valid_uuid(bm_private.jstr(j,'position_id')) is not null then
      insert into public.bm_position_unlocks(id, relationship_id, author_id, note_title, position_id, name, category, created_at, updated_at)
      values (n.id, n.relationship_id, n.author_id, n.title, bm_private.valid_uuid(bm_private.jstr(j,'position_id')), coalesce(bm_private.jstr(j,'name'),''), bm_private.jstr(j,'category'), n.created_at, n.updated_at)
      on conflict (id) do update set author_id=excluded.author_id, note_title=excluded.note_title, position_id=excluded.position_id, name=excluded.name, category=excluded.category, updated_at=excluded.updated_at;
      ok := true;
    else
      delete from public.bm_position_unlocks where id = n.id;
    end if;
  else
    insert into bm_private.notes_unparsed(note_id, relationship_id, note_type, reason) values (n.id, n.relationship_id, t, 'unknown type')
    on conflict (note_id) do update set note_type=excluded.note_type, reason=excluded.reason, recorded_at=now();
    return;
  end if;
  if ok then
    delete from bm_private.notes_unparsed where note_id = n.id;
  else
    insert into bm_private.notes_unparsed(note_id, relationship_id, note_type, reason) values (n.id, n.relationship_id, t, 'fails the app''s parser')
    on conflict (note_id) do update set note_type=excluded.note_type, reason=excluded.reason, recorded_at=now();
  end if;
  if t = 'daily-reminder' and ok then
    -- Ticked days only ever accumulate here (the note keeps the last 60; history is kept).
    insert into public.bm_reminder_completions(reminder_id, relationship_id, day)
    select n.id, n.relationship_id, d.day from (
      select bm_private.valid_day(x) as day from jsonb_array_elements_text(case when jsonb_typeof(j->'done')='array' then j->'done' else '[]'::jsonb end) x
    ) d where d.day is not null
    on conflict do nothing;
  end if;
end $$;

-- Per-type reconciliation: every structured note is either in its table or recorded as unparsed.
create function bm_private.note_migration_report()
returns table(note_type text, table_name text, notes bigint, copied bigint, unparsed bigint, ok boolean)
language sql stable security definer set search_path = '' as $$
  select x.*, x.notes = x.copied + x.unparsed from (
    select 'partner-alert'::text, 'bm_alerts'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='partner-alert'), (select count(*) from public.bm_alerts), (select count(*) from bm_private.notes_unparsed u where u.note_type='partner-alert')
    union all select 'permission-request'::text, 'bm_permission_requests'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='permission-request'), (select count(*) from public.bm_permission_requests), (select count(*) from bm_private.notes_unparsed u where u.note_type='permission-request')
    union all select 'permission-answer'::text, 'bm_permission_answers'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='permission-answer'), (select count(*) from public.bm_permission_answers), (select count(*) from bm_private.notes_unparsed u where u.note_type='permission-answer')
    union all select 'permission-report'::text, 'bm_permission_reports'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='permission-report'), (select count(*) from public.bm_permission_reports), (select count(*) from bm_private.notes_unparsed u where u.note_type='permission-report')
    union all select 'submission'::text, 'bm_task_submissions'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='submission'), (select count(*) from public.bm_task_submissions), (select count(*) from bm_private.notes_unparsed u where u.note_type='submission')
    union all select 'penance-submission'::text, 'bm_penance_submissions'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='penance-submission'), (select count(*) from public.bm_penance_submissions), (select count(*) from bm_private.notes_unparsed u where u.note_type='penance-submission')
    union all select 'penance-review'::text, 'bm_penance_reviews'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='penance-review'), (select count(*) from public.bm_penance_reviews), (select count(*) from bm_private.notes_unparsed u where u.note_type='penance-review')
    union all select 'calendar-entry'::text, 'bm_diary_days'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='calendar-entry'), (select count(*) from public.bm_diary_days), (select count(*) from bm_private.notes_unparsed u where u.note_type='calendar-entry')
    union all select 'experience'::text, 'bm_experiences'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='experience'), (select count(*) from public.bm_experiences), (select count(*) from bm_private.notes_unparsed u where u.note_type='experience')
    union all select 'experience-review'::text, 'bm_experience_reviews'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='experience-review'), (select count(*) from public.bm_experience_reviews), (select count(*) from bm_private.notes_unparsed u where u.note_type='experience-review')
    union all select 'house-rule'::text, 'bm_house_rules'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='house-rule'), (select count(*) from public.bm_house_rules), (select count(*) from bm_private.notes_unparsed u where u.note_type='house-rule')
    union all select 'house-settings'::text, 'bm_house_settings'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='house-settings'), (select count(*) from public.bm_house_settings), (select count(*) from bm_private.notes_unparsed u where u.note_type='house-settings')
    union all select 'good-girl-level'::text, 'bm_good_girl_levels'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='good-girl-level'), (select count(*) from public.bm_good_girl_levels), (select count(*) from bm_private.notes_unparsed u where u.note_type='good-girl-level')
    union all select 'daily-reminder'::text, 'bm_reminders'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='daily-reminder'), (select count(*) from public.bm_reminders), (select count(*) from bm_private.notes_unparsed u where u.note_type='daily-reminder')
    union all select 'reminder-approval'::text, 'bm_reminder_approvals'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='reminder-approval'), (select count(*) from public.bm_reminder_approvals), (select count(*) from bm_private.notes_unparsed u where u.note_type='reminder-approval')
    union all select 'husband-task'::text, 'bm_favour_tasks'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='husband-task'), (select count(*) from public.bm_favour_tasks), (select count(*) from bm_private.notes_unparsed u where u.note_type='husband-task')
    union all select 'husband-task-done'::text, 'bm_favour_task_done'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='husband-task-done'), (select count(*) from public.bm_favour_task_done), (select count(*) from bm_private.notes_unparsed u where u.note_type='husband-task-done')
    union all select 'wifely-favour'::text, 'bm_favours'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='wifely-favour'), (select count(*) from public.bm_favours), (select count(*) from bm_private.notes_unparsed u where u.note_type='wifely-favour')
    union all select 'favour-claim'::text, 'bm_favour_claims'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='favour-claim'), (select count(*) from public.bm_favour_claims), (select count(*) from bm_private.notes_unparsed u where u.note_type='favour-claim')
    union all select 'favour-given'::text, 'bm_favour_given'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='favour-given'), (select count(*) from public.bm_favour_given), (select count(*) from bm_private.notes_unparsed u where u.note_type='favour-given')
    union all select 'pet-purchase'::text, 'bm_pet_purchases'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='pet-purchase'), (select count(*) from public.bm_pet_purchases), (select count(*) from bm_private.notes_unparsed u where u.note_type='pet-purchase')
    union all select 'us-entry'::text, 'bm_entries'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='us-entry'), (select count(*) from public.bm_entries), (select count(*) from bm_private.notes_unparsed u where u.note_type='us-entry')
    union all select 'scott-report'::text, 'bm_scott_reports'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='scott-report'), (select count(*) from public.bm_scott_reports), (select count(*) from bm_private.notes_unparsed u where u.note_type='scott-report')
    union all select 'quote'::text, 'bm_questions'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='quote'), (select count(*) from public.bm_questions), (select count(*) from bm_private.notes_unparsed u where u.note_type='quote')
    union all select 'quote-reply'::text, 'bm_question_replies'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='quote-reply'), (select count(*) from public.bm_question_replies), (select count(*) from bm_private.notes_unparsed u where u.note_type='quote-reply')
    union all select 'bug-report'::text, 'bm_bug_reports'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='bug-report'), (select count(*) from public.bm_bug_reports), (select count(*) from bm_private.notes_unparsed u where u.note_type='bug-report')
    union all select 'bug-status'::text, 'bm_bug_status_events'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='bug-status'), (select count(*) from public.bm_bug_status_events), (select count(*) from bm_private.notes_unparsed u where u.note_type='bug-status')
    union all select 'position-unlock'::text, 'bm_position_unlocks'::text, (select count(*) from public.bm_notes n where bm_private.note_type(n.body)='position-unlock'), (select count(*) from public.bm_position_unlocks), (select count(*) from bm_private.notes_unparsed u where u.note_type='position-unlock')
  ) x(note_type, table_name, notes, copied, unparsed)
  union all
  select '(other types)', 'bm_private.notes_unparsed', (select count(*) from public.bm_notes n where bm_private.note_type(n.body) is not null
      and bm_private.note_type(n.body) not in ('partner-alert','permission-request','permission-answer','permission-report','submission','penance-submission','penance-review','calendar-entry','experience','experience-review','house-rule','house-settings','good-girl-level','daily-reminder','reminder-approval','husband-task','husband-task-done','wifely-favour','favour-claim','favour-given','pet-purchase','us-entry','scott-report','quote','quote-reply','bug-report','bug-status','position-unlock')),
    0, (select count(*) from bm_private.notes_unparsed u where u.reason = 'unknown type'),
    (select count(*) from public.bm_notes n where bm_private.note_type(n.body) is not null
      and bm_private.note_type(n.body) not in ('partner-alert','permission-request','permission-answer','permission-report','submission','penance-submission','penance-review','calendar-entry','experience','experience-review','house-rule','house-settings','good-girl-level','daily-reminder','reminder-approval','husband-task','husband-task-done','wifely-favour','favour-claim','favour-given','pet-purchase','us-entry','scott-report','quote','quote-reply','bug-report','bug-status','position-unlock'))
    = (select count(*) from bm_private.notes_unparsed u where u.reason = 'unknown type')
$$;

-- Never lets a copy problem block the current app's save: it is recorded instead.
create function bm_private.sync_note_safe(n public.bm_notes) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform bm_private.sync_note(n);
exception when others then
  insert into bm_private.notes_unparsed(note_id, relationship_id, note_type, reason)
  values (n.id, n.relationship_id, coalesce(bm_private.note_type(n.body), '?'), left('copy failed: ' || sqlerrm, 300))
  on conflict (note_id) do update set reason = excluded.reason, recorded_at = now();
end $$;

create function bm_private.note_sync() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform bm_private.sync_note_safe(new);
  return null;
end $$;

create trigger bm_note_sync after insert or update on public.bm_notes
  for each row when (left(new.body, 1) = '{') execute function bm_private.note_sync();

-- Plain love notes only (the Love Notes screen no longer needs to filter structured records).
create view public.bm_love_notes with (security_invoker = true) as
  select n.id, n.relationship_id, n.author_id, n.title, n.body, n.created_at, n.updated_at
  from public.bm_notes n where bm_private.note_type(n.body) is null;

revoke all on public.bm_love_notes from public, anon, authenticated;

grant select on public.bm_love_notes to authenticated;

-- The view runs as the caller: the pure type check must be executable (it reads no data).
grant execute on function bm_private.note_type(text) to authenticated;

revoke all on function bm_private.jstr(jsonb, text) from public, anon, authenticated;

-- Backfill, oldest first, then verify every type.
do $$ declare n public.bm_notes; bad text; begin
  for n in select * from public.bm_notes where left(body, 1) = '{' order by created_at, id loop
    perform bm_private.sync_note_safe(n);
  end loop;
  select string_agg(format('%s: %s notes, %s copied, %s unparsed', note_type, notes, copied, unparsed), '; ')
    into bad from bm_private.note_migration_report() where not ok;
  if bad is not null then raise exception 'Note copy does not reconcile: %', bad; end if;
  if exists (select 1 from bm_private.notes_unparsed where reason like 'copy failed%') then
    raise exception 'Some notes failed to copy: %', (select string_agg(note_type || ' ' || reason, '; ') from bm_private.notes_unparsed where reason like 'copy failed%');
  end if;
end $$;

revoke all on function bm_private.jnum(jsonb, text), bm_private.sync_note(public.bm_notes),
  bm_private.sync_note_safe(public.bm_notes), bm_private.note_sync(), bm_private.note_migration_report()
  from public, anon, authenticated;

notify pgrst, 'reload schema';
