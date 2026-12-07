-- Rebuild Part B Phase 8, batch 1 (the BDSM library): the library's structure and its first content.
--   - Sections: the 11 keys fixed in Phases 1-2 (toys_gear, positions, dom_scenes, sub_plays, acts, demand_ideas,
--     reward_ideas, penance_ideas, rituals, aftercare, safety), listed by bm_library_sections() with counts.
--   - Positions join the library with the same ids, kept in step with bm_positions (the Circle and the current app keep
--     using bm_positions). The library shows a couple only the positions they have unlocked on the wheel, plus their own.
--   - Favourites (each person, per couple, both can see), Our Toy Box (the couple's own toys, up to 300), customs (the
--     couple's own entries, up to 500).
--   - bm_library: search and filters. bm_library_entry: the full entry. bm_library_prefill: the fields for the Demand,
--     Task, Reward, Favour, Penance and Fantasy editors (nothing is saved until the editor saves). bm_library_send: send
--     an idea to the partner's Inbox (muted with partner alerts). bm_library_roll: the Circle's dice (an act, a toy from
--     Our Toy Box, a position).
--   - Content batch 1: Toys & Gear (31) and Acts (36), each with steps or instructions, safety, softer and harder.
--     Nothing with serious injury risk (no breath play, nothing over the mouth or nose); seeded intensity-5 entries must
--     carry a negotiation note (constraint).
-- Reads and the couple's own library rows work for every couple: the current app has no library to conflict with.
-- Additive. Rollback (new migration): drop the new tables, functions and trigger, delete the rows with seed keys
-- 'toy:%', 'act:%' and 'position:%' and the custom positions' copies, and drop the new constraint.

select bm_private.take_snapshot('before Part B Phase 8 batch 1');

-- Seeded entries at the top intensity must say how to negotiate them.
alter table public.bm_library_entries add constraint bm_library_entries_int5_negotiated
  check (relationship_id is not null or intensity < 5 or safety ~* '(negotiat|agree)');

-- ---------------------------------------------------------------------------------------------
-- 1) Positions in the library (same ids), kept in step with bm_positions
-- ---------------------------------------------------------------------------------------------
create function bm_private.position_to_library() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- A copy a task still points at stays (as its custom entry); otherwise it goes with the position.
    delete from public.bm_library_entries e where e.id = old.id and e.section = 'positions'
      and not exists(select 1 from public.bm_habits h where h.library_entry_id = old.id);
    return null;
  end if;
  insert into public.bm_library_entries(id, relationship_id, seed_key, section, category, name, description, intensity,
    for_whom, time_needed, gear, steps, safety, softer, harder, created_by, created_at, updated_at)
  values (new.id, new.relationship_id, case when new.relationship_id is null then 'position:' || new.id end, 'positions',
    new.category, new.name, new.summary, new.intensity, 'both', '', new.gear, '{}', new.safety, '', '', new.created_by,
    new.created_at, now())
  on conflict (id) do update set category = excluded.category, name = excluded.name, description = excluded.description,
    intensity = excluded.intensity, gear = excluded.gear, safety = excluded.safety, updated_at = now();
  return null;
end $$;

create trigger bm_position_to_library after insert or update or delete on public.bm_positions
  for each row execute function bm_private.position_to_library();

insert into public.bm_library_entries(id, relationship_id, seed_key, section, category, name, description, intensity,
  for_whom, time_needed, gear, steps, safety, softer, harder, created_by, created_at, updated_at)
select p.id, p.relationship_id, case when p.relationship_id is null then 'position:' || p.id end, 'positions', p.category,
  p.name, p.summary, p.intensity, 'both', '', p.gear, '{}', p.safety, '', '', p.created_by, p.created_at, p.updated_at
from public.bm_positions p
on conflict (id) do nothing;

do $$ begin
  if (select count(*) from public.bm_library_entries where section = 'positions') <> (select count(*) from public.bm_positions) then
    raise exception 'positions copy does not reconcile';
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2) Favourites and Our Toy Box
-- ---------------------------------------------------------------------------------------------
create table public.bm_library_favourites (
  relationship_id uuid not null references public.bm_relationships(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_id uuid not null references public.bm_library_entries(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (relationship_id, user_id, entry_id)
);

comment on table public.bm_library_favourites is 'Library favourites, per person and couple; both partners can see them. Written by bm_library_favourite.';

create index on public.bm_library_favourites(user_id);

create index on public.bm_library_favourites(entry_id);

create table public.bm_toy_box (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id),
  entry_id uuid references public.bm_library_entries(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  notes text not null default '' check (length(notes) <= 500),
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bm_toy_box is 'Our Toy Box: the toys a couple owns, from the library or named by them. Written by bm_toy_box_set.';

create unique index bm_toy_box_entry_once on public.bm_toy_box(relationship_id, entry_id) where entry_id is not null;

create unique index bm_toy_box_name_once on public.bm_toy_box(relationship_id, lower(btrim(name))) where entry_id is null;

create index on public.bm_toy_box(entry_id);

create index on public.bm_toy_box(added_by);

-- ---------------------------------------------------------------------------------------------
-- 3) What a couple sees
-- ---------------------------------------------------------------------------------------------
-- Seeded entries and the couple's own; built-in positions only once won on the wheel.
create function bm_private.library_visible(e public.bm_library_entries, rid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (e.relationship_id is null or e.relationship_id = rid)
    and (e.section <> 'positions' or e.relationship_id is not null
         or exists(select 1 from public.bm_position_unlocks u where u.relationship_id = rid and u.position_id = e.id))
$$;

create function bm_private.library_card(e public.bm_library_entries, rid uuid, me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', e.id, 'section', e.section, 'category', e.category, 'name', e.name,
    'description', e.description, 'intensity', e.intensity, 'for_whom', e.for_whom, 'time_needed', e.time_needed,
    'gear', e.gear, 'custom', e.relationship_id is not null, 'mine', coalesce(e.created_by = me, false),
    'favourite', exists(select 1 from public.bm_library_favourites f where f.entry_id = e.id and f.relationship_id = rid and f.user_id = me),
    'partner_favourite', exists(select 1 from public.bm_library_favourites f where f.entry_id = e.id and f.relationship_id = rid and f.user_id <> me),
    'in_toy_box', exists(select 1 from public.bm_toy_box t where t.entry_id = e.id and t.relationship_id = rid))
$$;

create function bm_private.library_caller(out rid uuid, out me uuid, out my_role text)
language plpgsql stable security definer set search_path = '' as $$
begin
  me := auth.uid();
  select m.relationship_id, m.role into rid, my_role from public.bm_members m where m.user_id = me;
  if me is null or bm_private.role_in(rid) is null then raise exception 'Not authorized' using errcode = '42501'; end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 4) RPCs
-- ---------------------------------------------------------------------------------------------
create function public.bm_library_sections() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c record;
begin
  select * into c from bm_private.library_caller();
  return (select jsonb_agg(jsonb_build_object('key', s.key, 'label', s.label, 'blurb', s.blurb,
      'count', (select count(*) from public.bm_library_entries e where e.section = s.key and bm_private.library_visible(e, c.rid)),
      'locked', case when s.key = 'positions' then (select count(*) from public.bm_library_entries e
        where e.section = 'positions' and e.relationship_id is null and not bm_private.library_visible(e, c.rid)) end)
    order by s.ord)
  from (values
    (1, 'toys_gear', 'Toys & Gear', 'What to use, how to use it, and how to keep it safe.'),
    (2, 'positions', 'Positions', 'The positions you have won on the wheel, and your own.'),
    (3, 'dom_scenes', 'Dom Plays & Scenes', 'Scenes for him to lead, start to finish.'),
    (4, 'sub_plays', 'Sub Plays', 'Ways for her to serve, show and surrender.'),
    (5, 'acts', 'Acts', 'Single acts to try, and what the dice roll.'),
    (6, 'demand_ideas', 'Demands & Tasks', 'Ideas for his demands and her tasks for him.'),
    (7, 'reward_ideas', 'Rewards', 'Rewards for both of you.'),
    (8, 'penance_ideas', 'Penance', 'Penance that teaches, never harms.'),
    (9, 'rituals', 'Rituals & Protocol', 'Daily rituals, titles, poses and rules.'),
    (10, 'aftercare', 'Aftercare', 'Coming down together after a scene.'),
    (11, 'safety', 'Safety & Consent', 'Safewords, check-ins and negotiating limits.')
  ) as s(ord, key, label, blurb));
end $$;

-- show: null | 'favourites' | 'partner_favourites' | 'toy_box' | 'custom'. Customs first, then by category and name.
create function public.bm_library(section text default null, search text default null, category text default null,
  max_intensity integer default 5, for_whom text default null, show text default null, offset_rows integer default 0,
  max_rows integer default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c record; words text[]; lim int := least(greatest(coalesce(bm_library.max_rows, 50), 1), 200);
  skip int := greatest(coalesce(bm_library.offset_rows, 0), 0);
begin
  select * into c from bm_private.library_caller();
  if coalesce(bm_library.show, '') not in ('', 'favourites', 'partner_favourites', 'toy_box', 'custom') then
    raise exception 'Unknown filter' using errcode = '22023';
  end if;
  words := array(select w from unnest(string_to_array(lower(btrim(coalesce(bm_library.search, ''))), ' ')) w where w <> '');
  return (with hits as (
      select e.id, e.relationship_id, e.category, e.name from public.bm_library_entries e
      where bm_private.library_visible(e, c.rid)
        and (bm_library.section is null or e.section = bm_library.section)
        and (bm_library.category is null or e.category = bm_library.category)
        and e.intensity <= coalesce(bm_library.max_intensity, 5)
        and (bm_library.for_whom is null or e.for_whom in (bm_library.for_whom, 'both'))
        and not exists(select 1 from unnest(words) w
          where position(w in lower(e.name || ' ' || e.description || ' ' || e.category || ' ' || array_to_string(e.gear, ' '))) = 0)
        and case coalesce(bm_library.show, '')
          when 'favourites' then exists(select 1 from public.bm_library_favourites f where f.entry_id = e.id
            and f.relationship_id = c.rid and f.user_id = c.me)
          when 'partner_favourites' then exists(select 1 from public.bm_library_favourites f where f.entry_id = e.id
            and f.relationship_id = c.rid and f.user_id <> c.me)
          when 'toy_box' then exists(select 1 from public.bm_toy_box t where t.entry_id = e.id and t.relationship_id = c.rid)
          when 'custom' then e.relationship_id is not null
          else true end)
    select jsonb_build_object('total', (select count(*) from hits),
      'entries', coalesce((select jsonb_agg(bm_private.library_card(e, c.rid, c.me) order by (e.relationship_id is null), e.category, e.name, e.id)
        from (select x.id from hits x order by (x.relationship_id is null), x.category, x.name, x.id offset skip limit lim) p
        join public.bm_library_entries e on e.id = p.id), '[]'::jsonb)));
end $$;

create function public.bm_library_entry(entry_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c record; e public.bm_library_entries;
begin
  select * into c from bm_private.library_caller();
  select * into e from public.bm_library_entries x where x.id = bm_library_entry.entry_id;
  if not found or (e.relationship_id is not null and e.relationship_id <> c.rid) then
    raise exception 'That idea is gone.' using errcode = '22023';
  end if;
  if not bm_private.library_visible(e, c.rid) then
    raise exception 'Spin the wheel in the Circle to unlock this one.' using errcode = '22023';
  end if;
  return bm_private.library_card(e, c.rid, c.me) || jsonb_build_object('steps', e.steps, 'safety', e.safety,
    'softer', e.softer, 'harder', e.harder, 'suggested_points', e.suggested_points, 'suggested_repeat', e.suggested_repeat,
    'toy_box', (select jsonb_build_object('id', t.id, 'notes', t.notes) from public.bm_toy_box t where t.entry_id = e.id and t.relationship_id = c.rid));
end $$;

-- The couple's own entries (any section but positions, which are added in the Circle). Only the author edits.
-- Steps and gear are trimmed, blanks dropped, gear de-duplicated; up to 500 entries per couple.
create function public.bm_library_save_custom(entry_id uuid, section text, category text, name text, description text,
  intensity integer, for_whom text default 'both', time_needed text default '', gear text[] default '{}',
  steps text[] default '{}', safety text default '', softer text default '', harder text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare c record; e public.bm_library_entries; st text[]; gr text[];
begin
  select * into c from bm_private.library_caller();
  perform bm_private.lock_relationship(c.rid);
  if bm_library_save_custom.section = 'positions' then
    raise exception 'Add your own position in the Circle.' using errcode = '22023';
  end if;
  select coalesce(array_agg(q.v order by q.n), '{}') into st from (
    select btrim(u.s) v, u.n from unnest(coalesce(bm_library_save_custom.steps, '{}'::text[])) with ordinality u(s, n)
    where btrim(coalesce(u.s, '')) <> '') q;
  select coalesce(array_agg(q.v order by q.first_n), '{}') into gr from (
    select (array_agg(btrim(u.g) order by u.n))[1] v, min(u.n) first_n
    from unnest(coalesce(bm_library_save_custom.gear, '{}'::text[])) with ordinality u(g, n)
    where btrim(coalesce(u.g, '')) <> '' group by lower(btrim(u.g))) q;
  if cardinality(st) > 20 or exists(select 1 from unnest(st) v where length(v) > 500) then
    raise exception 'Up to 20 steps of 500 characters each.' using errcode = '22023';
  end if;
  if cardinality(gr) > 20 or exists(select 1 from unnest(gr) v where length(v) > 60) then
    raise exception 'Up to 20 gear items of 60 characters each.' using errcode = '22023';
  end if;
  if bm_library_save_custom.entry_id is not null then
    select * into e from public.bm_library_entries x where x.id = bm_library_save_custom.entry_id;
    if found then
      if e.relationship_id is distinct from c.rid or e.created_by is distinct from c.me then
        raise exception 'Only the one who wrote it can change it.' using errcode = '42501';
      end if;
      if e.section = 'positions' then
        raise exception 'Change your own positions in the Circle.' using errcode = '22023';
      end if;
      update public.bm_library_entries x set section = bm_library_save_custom.section, category = btrim(bm_library_save_custom.category),
        name = btrim(bm_library_save_custom.name), description = btrim(coalesce(bm_library_save_custom.description, '')),
        intensity = bm_library_save_custom.intensity, for_whom = bm_library_save_custom.for_whom,
        time_needed = btrim(coalesce(bm_library_save_custom.time_needed, '')), gear = gr, steps = st,
        safety = btrim(coalesce(bm_library_save_custom.safety, '')),
        softer = btrim(coalesce(bm_library_save_custom.softer, '')), harder = btrim(coalesce(bm_library_save_custom.harder, '')),
        updated_at = now()
      where x.id = e.id returning * into e;
      return bm_private.library_card(e, c.rid, c.me);
    end if;
  end if;
  if (select count(*) from public.bm_library_entries x where x.relationship_id = c.rid and x.section <> 'positions') >= 500 then
    raise exception 'You already have 500 of your own ideas. Remove one first.' using errcode = '22023';
  end if;
  insert into public.bm_library_entries(id, relationship_id, section, category, name, description, intensity, for_whom,
    time_needed, gear, steps, safety, softer, harder, created_by)
  values (coalesce(bm_library_save_custom.entry_id, gen_random_uuid()), c.rid, bm_library_save_custom.section,
    btrim(bm_library_save_custom.category), btrim(bm_library_save_custom.name), btrim(coalesce(bm_library_save_custom.description, '')),
    bm_library_save_custom.intensity, bm_library_save_custom.for_whom, btrim(coalesce(bm_library_save_custom.time_needed, '')),
    gr, st, btrim(coalesce(bm_library_save_custom.safety, '')),
    btrim(coalesce(bm_library_save_custom.softer, '')), btrim(coalesce(bm_library_save_custom.harder, '')), c.me)
  returning * into e;
  return bm_private.library_card(e, c.rid, c.me);
exception when check_violation or not_null_violation or string_data_right_truncation then
  raise exception 'Give it a section, a name (up to 120 characters), an intensity from 1 to 5, and keep the rest short.' using errcode = '22023';
end $$;

create function public.bm_library_delete_custom(entry_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c record; e public.bm_library_entries;
begin
  select * into c from bm_private.library_caller();
  perform bm_private.lock_relationship(c.rid);
  select * into e from public.bm_library_entries x where x.id = bm_library_delete_custom.entry_id;
  if not found or e.relationship_id is distinct from c.rid then raise exception 'That idea is gone.' using errcode = '22023'; end if;
  if e.created_by is distinct from c.me or e.section = 'positions' then
    raise exception 'Only the one who wrote it can remove it.' using errcode = '42501';
  end if;
  if exists(select 1 from public.bm_habits h where h.library_entry_id = e.id) then
    raise exception 'A task uses this idea, so it stays.' using errcode = '22023';
  end if;
  delete from public.bm_library_entries x where x.id = e.id;
  return true;
end $$;

create function public.bm_library_favourite(entry_id uuid, favourite boolean default true) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c record; e public.bm_library_entries;
begin
  select * into c from bm_private.library_caller();
  select * into e from public.bm_library_entries x where x.id = bm_library_favourite.entry_id;
  if not found or not bm_private.library_visible(e, c.rid) then raise exception 'That idea is gone.' using errcode = '22023'; end if;
  if coalesce(bm_library_favourite.favourite, true) then
    insert into public.bm_library_favourites(relationship_id, user_id, entry_id) values (c.rid, c.me, e.id) on conflict do nothing;
  else
    delete from public.bm_library_favourites f where f.relationship_id = c.rid and f.user_id = c.me and f.entry_id = e.id;
  end if;
  return coalesce(bm_library_favourite.favourite, true);
end $$;

-- Add a library toy (entry_id) or a toy by name to Our Toy Box; owned=false takes it out. Returns the box (up to 300).
create function public.bm_toy_box_set(entry_id uuid default null, name text default null, owned boolean default true, notes text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare c record; e public.bm_library_entries; nm text := btrim(coalesce(bm_toy_box_set.name, '')); full_box boolean;
begin
  select * into c from bm_private.library_caller();
  perform bm_private.lock_relationship(c.rid);
  if length(coalesce(bm_toy_box_set.notes, '')) > 500 then raise exception 'Keep the note under 500 characters.' using errcode = '22023'; end if;
  full_box := (select count(*) from public.bm_toy_box t where t.relationship_id = c.rid) >= 300;
  if bm_toy_box_set.entry_id is not null then
    select * into e from public.bm_library_entries x where x.id = bm_toy_box_set.entry_id;
    if not found or not bm_private.library_visible(e, c.rid) or e.section <> 'toys_gear' then
      raise exception 'Only toys and gear go in the toy box.' using errcode = '22023';
    end if;
    if coalesce(bm_toy_box_set.owned, true) then
      if full_box and not exists(select 1 from public.bm_toy_box t where t.relationship_id = c.rid and t.entry_id = e.id) then
        raise exception 'Your toy box is full (300). Take something out first.' using errcode = '22023';
      end if;
      insert into public.bm_toy_box(relationship_id, entry_id, name, notes, added_by)
      values (c.rid, e.id, left(e.name, 80), coalesce(bm_toy_box_set.notes, ''), c.me)
      on conflict (relationship_id, entry_id) where entry_id is not null do update set notes = excluded.notes, updated_at = now();
    else
      delete from public.bm_toy_box t where t.relationship_id = c.rid and t.entry_id = e.id;
    end if;
  else
    if length(nm) not between 1 and 80 then raise exception 'Name the toy (up to 80 characters).' using errcode = '22023'; end if;
    if coalesce(bm_toy_box_set.owned, true) then
      if full_box and not exists(select 1 from public.bm_toy_box t where t.relationship_id = c.rid and t.entry_id is null
          and lower(btrim(t.name)) = lower(nm)) then
        raise exception 'Your toy box is full (300). Take something out first.' using errcode = '22023';
      end if;
      insert into public.bm_toy_box(relationship_id, name, notes, added_by) values (c.rid, nm, coalesce(bm_toy_box_set.notes, ''), c.me)
      on conflict (relationship_id, lower(btrim(name))) where entry_id is null do update set notes = excluded.notes, updated_at = now();
    else
      delete from public.bm_toy_box t where t.relationship_id = c.rid and t.entry_id is null and lower(btrim(t.name)) = lower(nm);
    end if;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'entry_id', t.entry_id, 'name', t.name, 'notes', t.notes,
      'added_by', bm_private.member_role(c.rid, t.added_by), 'at', t.created_at) order by t.name)
    from public.bm_toy_box t where t.relationship_id = c.rid), '[]'::jsonb);
end $$;

-- The fields an editor opens with. target: demand (his, for her) | task (hers, for him) | reward | favour (hers, for
-- him) | penance (his, for her) | fantasy (the journal). Nothing is saved here. Keys are the columns the editors write
-- (bm_habits, bm_rewards; a penance's instructions go to penance_instructions or bm_punishments.description) and the
-- parameters of bm_journal_save_entry.
create function public.bm_library_prefill(entry_id uuid, target text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c record; e public.bm_library_entries; body text;
begin
  select * into c from bm_private.library_caller();
  if bm_library_prefill.target is null or bm_library_prefill.target not in ('demand','task','reward','favour','penance','fantasy') then
    raise exception 'Choose Demand, Task, Reward, Favour, Penance or Fantasy.' using errcode = '22023';
  end if;
  select * into e from public.bm_library_entries x where x.id = bm_library_prefill.entry_id;
  if not found or not bm_private.library_visible(e, c.rid) then raise exception 'That idea is gone.' using errcode = '22023'; end if;
  body := concat_ws(E'\n\n', nullif(e.description, ''),
    case when cardinality(e.steps) > 0 then (select string_agg(i || '. ' || s, E'\n' order by i) from unnest(e.steps) with ordinality as t(s, i)) end,
    case when e.safety <> '' then 'Safety: ' || e.safety end);
  return case bm_library_prefill.target
    when 'demand' then jsonb_build_object('target', 'demand', 'set_by', 'husband', 'title', e.name, 'description', left(body, 2000),
      'points', coalesce(e.suggested_points, e.intensity * 5), 'frequency', coalesce(e.suggested_repeat, 'once'), 'library_entry_id', e.id)
    when 'task' then jsonb_build_object('target', 'task', 'set_by', 'wife', 'title', e.name, 'description', left(body, 2000),
      'points', coalesce(e.suggested_points, e.intensity * 5), 'frequency', coalesce(e.suggested_repeat, 'once'), 'library_entry_id', e.id)
    when 'reward' then jsonb_build_object('target', 'reward', 'set_by', 'either', 'title', e.name, 'description', left(body, 2000),
      'cost', greatest(1, coalesce(e.suggested_points, e.intensity * 10)), 'stream', 'life')
    when 'favour' then jsonb_build_object('target', 'favour', 'set_by', 'wife', 'title', e.name, 'description', left(body, 2000),
      'cost', greatest(1, coalesce(e.suggested_points, e.intensity * 10)), 'stream', 'life')
    when 'penance' then jsonb_build_object('target', 'penance', 'set_by', 'husband', 'title', e.name, 'instructions', left(body, 2000),
      'tier', case when e.intensity <= 2 then 'light' when e.intensity = 3 then 'firm' else 'severe' end)
    when 'fantasy' then jsonb_build_object('target', 'fantasy', 'set_by', 'either', 'title', e.name, 'body', left(body, 4000),
      'location', null, 'people', '[]'::jsonb, 'words', '[]'::jsonb,
      'acts', case when e.section in ('toys_gear', 'acts', 'dom_scenes', 'sub_plays') then jsonb_build_array(left(e.name, 60)) else '[]'::jsonb end,
      'positions', case when e.section = 'positions' then jsonb_build_array(left(e.name, 60)) else '[]'::jsonb end)
    else null end
    || jsonb_build_object('source', jsonb_build_object('id', e.id, 'name', e.name, 'section', e.section));
end $$;

-- An idea from the partner is a partner message: push and the email nudge follow the "partner alerts" switch, not "tasks".
-- Same as 20261014000000 plus 'library_idea'.
create or replace function bm_private.notification_category(kind text) returns text language sql immutable set search_path='' as $$
  select case
    when kind like 'live\_%' then 'live'
    when kind like 'journal\_%' or kind like 'recap\_%' then 'journal'
    when kind like 'contraception\_%' then 'contraception'
    when kind in ('partner_alert', 'library_idea') then 'alerts'
    when kind = 'reminder' then 'reminders'
    else 'tasks' end
$$;

-- Send an idea to the partner's Inbox ("Sir sent you an idea: Blindfold"), with an optional note.
create function public.bm_library_send(entry_id uuid, note text default '') returns boolean
language plpgsql security definer set search_path = '' as $$
declare c record; e public.bm_library_entries; partner uuid;
begin
  select * into c from bm_private.library_caller();
  if length(coalesce(bm_library_send.note, '')) > 300 then raise exception 'Keep the note under 300 characters.' using errcode = '22023'; end if;
  select * into e from public.bm_library_entries x where x.id = bm_library_send.entry_id;
  if not found or not bm_private.library_visible(e, c.rid) then raise exception 'That idea is gone.' using errcode = '22023'; end if;
  partner := bm_private.partner_of(c.rid, c.me);
  if partner is null then raise exception 'Your partner has not joined yet' using errcode = '22023'; end if;
  perform bm_private.notify_upsert(c.rid, partner, 'library_idea', 'library', e.id,
    bm_private.title_of(c.rid, c.my_role) || ' sent you an idea: ' || left(e.name, 100), btrim(coalesce(bm_library_send.note, '')));
  return true;
end $$;

-- The dice: one entry per die from what the couple can see, up to max_intensity. The toys die rolls from Our Toy Box
-- when it has library toys; the positions die rolls only positions already won on the wheel (and their own).
create function public.bm_library_roll(dice text[] default array['acts','toys_gear','positions'], max_intensity integer default 3)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c record; d text; pick public.bm_library_entries; out jsonb := '[]'::jsonb; boxed boolean;
begin
  select * into c from bm_private.library_caller();
  if cardinality(coalesce(bm_library_roll.dice, '{}')) not between 1 and 5 then raise exception 'Roll one to five dice.' using errcode = '22023'; end if;
  foreach d in array bm_library_roll.dice loop
    if d not in ('acts','toys_gear','positions','dom_scenes','sub_plays','rituals','aftercare') then
      raise exception 'Unknown die' using errcode = '22023';
    end if;
    boxed := d = 'toys_gear' and exists(select 1 from public.bm_toy_box t where t.relationship_id = c.rid and t.entry_id is not null);
    select e.* into pick from public.bm_library_entries e
    where e.section = d and bm_private.library_visible(e, c.rid) and e.intensity <= coalesce(bm_library_roll.max_intensity, 3)
      and (not boxed or exists(select 1 from public.bm_toy_box t where t.relationship_id = c.rid and t.entry_id = e.id))
    order by random() limit 1;
    out := out || jsonb_build_array(jsonb_build_object('die', d, 'from_toy_box', boxed,
      'entry', case when pick.id is null then null else bm_private.library_card(pick, c.rid, c.me) end));
    pick := null;
  end loop;
  return out;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 5) Content batch 1: Toys & Gear (31) and Acts (36)
-- ---------------------------------------------------------------------------------------------
insert into public.bm_library_entries(seed_key, section, category, name, description, intensity, for_whom, time_needed,
  gear, steps, safety, softer, harder) values
  ($c$toy:wand$c$, $c$toys_gear$c$, $c$Vibrators & wands$c$, $c$Wand vibrator$c$, $c$The big, rumbly plug-in or rechargeable massager. Broad, deep vibration that works through underwear or a towel, so it suits slow builds and long teasing.$c$, 2, $c$her$c$, $c$10–30 min$c$, array[$c$wand vibrator$c$, $c$towel$c$]::text[], array[$c$Start on the lowest setting over clothing or a folded towel.$c$, $c$Circle the inner thighs and hips before going anywhere near the center.$c$, $c$Let her ask before you press harder or step the speed up.$c$, $c$Pull it away right at the edge if you're playing with denial.$c$]::text[], $c$Never use on broken skin; keep cords away from water; rest the area if it goes numb or tingly. Wipe down with toy cleaner after.$c$, $c$Keep it over fabric and on the lowest speed the whole time.$c$, $c$Hold it in place while she's restrained and count her edges out loud.$c$),
  ($c$toy:bullet$c$, $c$toys_gear$c$, $c$Vibrators & wands$c$, $c$Bullet vibrator$c$, $c$Small, quiet and easy to hide in a hand or under clothes. Perfect for teasing in bed, in the bath (if waterproof) or under the table at home.$c$, 1, $c$both$c$, $c$5–20 min$c$, array[$c$bullet vibrator$c$]::text[], array[$c$Warm it in your hand first.$c$, $c$Trace lips, nipples and the inner thigh before settling.$c$, $c$Use the patterns to keep her guessing.$c$]::text[], $c$Check it's body-safe silicone or ABS and fully charged; only waterproof models near water.$c$, $c$Use it only over clothes as a tease.$c$, $c$Make her hold it in place herself and forbid her to move it until you say.$c$),
  ($c$toy:remote_egg$c$, $c$toys_gear$c$, $c$Vibrators & wands$c$, $c$Remote-control vibrator$c$, $c$A wearable vibrator he controls by remote or app. Great for a private game during an evening at home, with him deciding when it buzzes.$c$, 3, $c$her$c$, $c$an evening$c$, array[$c$app or remote vibrator$c$, $c$lube$c$]::text[], array[$c$Agree the stop word and that she can remove it any time.$c$, $c$Test the range and the app before you start.$c$, $c$Give short, unpredictable pulses rather than constant buzzing.$c$, $c$Check in with a look or a text every so often.$c$]::text[], $c$Body-safe material, charged, and cleaned before and after. Only wear it for a few hours at most; remove it if anything feels sore.$c$, $c$Keep it to the bedroom and short pulses only.$c$, $c$She must thank him by text after every pulse he sends.$c$),
  ($c$toy:cuffs_leather$c$, $c$toys_gear$c$, $c$Restraints$c$, $c$Padded wrist and ankle cuffs$c$, $c$Soft, buckled cuffs that spread pressure across the wrist. The easiest way to start restraint: quick to put on, quick to release.$c$, 2, $c$her$c$, $c$20–60 min$c$, array[$c$padded cuffs$c$, $c$clip or strap$c$, $c$safety shears$c$]::text[], array[$c$Fasten so two fingers slide under the cuff.$c$, $c$Clip wrists together in front first, then try behind.$c$, $c$Check hands every few minutes for colour and warmth.$c$, $c$Release straight away if she asks or her hands tingle.$c$]::text[], $c$Never leave a restrained partner alone. Keep safety shears within reach. Avoid pressure on the inside of the wrist.$c$, $c$Hold her wrists in your hand instead of using cuffs.$c$, $c$Cuff wrists to ankles behind her for a longer scene, with frequent checks.$c$),
  ($c$toy:under_bed$c$, $c$toys_gear$c$, $c$Restraints$c$, $c$Under-the-bed restraint straps$c$, $c$Straps that run under the mattress with cuffs at each corner. She's spread out and held open, and it packs away in seconds.$c$, 3, $c$her$c$, $c$30–60 min$c$, array[$c$under-mattress strap kit$c$, $c$cuffs$c$, $c$safety shears$c$]::text[], array[$c$Fit the straps before the scene so nothing is rushed.$c$, $c$Leave a little slack: comfort first.$c$, $c$Agree a non-verbal signal in case she can't speak.$c$, $c$Release one limb at a time, then hold her.$c$]::text[], $c$Check circulation in hands and feet often. Don't use on a partner who is drunk or very tired.$c$, $c$Restrain only her wrists, leaving her legs free.$c$, $c$Add a blindfold and take your time deciding what to do next.$c$),
  ($c$toy:rope_soft$c$, $c$toys_gear$c$, $c$Restraints$c$, $c$Soft rope (beginner ties)$c$, $c$Soft rope for simple, decorative ties: a single-column cuff on the wrists or a simple chest harness. Slow, intimate and very visual.$c$, 3, $c$her$c$, $c$30–90 min$c$, array[$c$6–8 m soft cotton or bamboo rope$c$, $c$safety shears$c$]::text[], array[$c$Learn one safe single-column tie before the scene.$c$, $c$Keep ties away from the inside of the elbow and the armpit.$c$, $c$Check hands every few minutes: colour, warmth, tingling.$c$, $c$Untie slowly and rub the marks.$c$]::text[], $c$Never tie around the neck. Nerve damage is possible near the wrist and upper arm, so stop at numbness or pins and needles. Shears always within reach.$c$, $c$Lay the rope over her body without tying.$c$, $c$A chest harness with her wrists tied behind, with extra checks.$c$),
  ($c$toy:spreader$c$, $c$toys_gear$c$, $c$Restraints$c$, $c$Spreader bar$c$, $c$A bar that keeps ankles or wrists apart. She stays open and on display however she wriggles.$c$, 3, $c$her$c$, $c$20–45 min$c$, array[$c$spreader bar$c$, $c$padded cuffs$c$]::text[], array[$c$Set it to a comfortable width first.$c$, $c$Cuff ankles, then let her settle.$c$, $c$Avoid locking the knees straight for long.$c$]::text[], $c$Watch hips and knees; shorten the bar if anything aches. Don't walk her around while she's attached.$c$, $c$Use it for a few minutes only, as a pose for photos.$c$, $c$Combine with wrist cuffs clipped to the bar.$c$),
  ($c$toy:blindfold$c$, $c$toys_gear$c$, $c$Sensory$c$, $c$Blindfold$c$, $c$Taking sight away turns up every other sense. The simplest kink tool there is.$c$, 1, $c$both$c$, $c$any time$c$, array[$c$satin or padded blindfold$c$]::text[], array[$c$Put it on gently and check it isn't pressing on the eyes.$c$, $c$Tell her when you move away and when you come back.$c$, $c$Use touch, temperature and sound to keep her guessing.$c$]::text[], $c$No pressure on the eyeballs. Remove at once for dizziness or panic.$c$, $c$She keeps her eyes closed instead.$c$, $c$Blindfold plus earplugs and only touch to guide her.$c$),
  ($c$toy:feather$c$, $c$toys_gear$c$, $c$Sensory$c$, $c$Feather tickler$c$, $c$Light and ticklish: brushing, teasing and making the skin crave more.$c$, 1, $c$both$c$, $c$10–20 min$c$, array[$c$feather tickler$c$]::text[], array[$c$Start at the neck and shoulders.$c$, $c$Slow down over the ribs and inner thighs.$c$, $c$Alternate with your breath or lips.$c$]::text[], $c$Keep it clean and dry; stop if tickling turns to genuine distress.$c$, $c$Only the back and arms.$c$, $c$Use it while she's restrained and not allowed to laugh.$c$),
  ($c$toy:ice_wax$c$, $c$toys_gear$c$, $c$Sensory$c$, $c$Ice and low-temperature wax$c$, $c$Hot and cold contrast. Ice drips and slides, then warm massage-candle wax follows.$c$, 3, $c$her$c$, $c$20–40 min$c$, array[$c$ice cubes$c$, $c$low-temperature massage candle$c$, $c$towel$c$]::text[], array[$c$Use only low-temperature massage candles made for skin.$c$, $c$Test a drop on your own inner wrist first.$c$, $c$Drip from higher up to cool it; start on the back and thighs.$c$, $c$Follow with ice and then massage the wax in.$c$]::text[], $c$Never ordinary candles. Avoid face, hair and genitals with wax. Keep water nearby and check the skin.$c$, $c$Ice only.$c$, $c$Wax trails while she's blindfolded, telling her where the next drop will land, or not.$c$),
  ($c$toy:pinwheel$c$, $c$toys_gear$c$, $c$Sensory$c$, $c$Wartenberg pinwheel$c$, $c$A spiked wheel that rolls lightly over the skin. Sharp-feeling but harmless with a light hand.$c$, 2, $c$her$c$, $c$10–20 min$c$, array[$c$pinwheel$c$, $c$toy cleaner$c$]::text[], array[$c$Roll it over your own arm first to feel the pressure.$c$, $c$Use long, slow lines along the back and thighs.$c$, $c$Keep the pressure feather-light.$c$]::text[], $c$Never press hard enough to break skin. Clean and sterilise between uses; never share between people.$c$, $c$Roll it over a thin shirt.$c$, $c$Roll it slowly towards her most sensitive spots while she holds still.$c$),
  ($c$toy:paddle$c$, $c$toys_gear$c$, $c$Impact$c$, $c$Leather paddle$c$, $c$A broad paddle for a thuddy, satisfying spanking. Wide surface, easy to control.$c$, 3, $c$her$c$, $c$15–30 min$c$, array[$c$leather paddle$c$, $c$lotion$c$]::text[], array[$c$Warm up with your hand first.$c$, $c$Aim only for the fleshy part of the bottom and upper thighs.$c$, $c$Build slowly; check in with a number from 1 to 10.$c$, $c$Finish with lotion and cuddles.$c$]::text[], $c$Never strike the lower back, spine, kidneys or joints. Stop for numbness or sharp pain. Agree the safeword first.$c$, $c$Hand spanks only, five on each side.$c$, $c$Counted strokes she has to thank you for, in a set position.$c$),
  ($c$toy:flogger$c$, $c$toys_gear$c$, $c$Impact$c$, $c$Suede flogger$c$, $c$Many soft falls that land with a thud or a sting depending on the swing. Rhythmic and trance-like.$c$, 3, $c$her$c$, $c$20–40 min$c$, array[$c$suede flogger$c$]::text[], array[$c$Practise on a pillow until you can land it where you mean to.$c$, $c$Stick to the upper back (away from the spine) and bottom.$c$, $c$Start with slow, heavy swings, then try figure-eights.$c$]::text[], $c$Keep clear of the neck, face, spine and kidneys. Mind wrap-around onto the ribs. Check in often.$c$, $c$Drag the falls over her skin without striking.$c$, $c$Longer sessions with her standing against the wall, counting.$c$),
  ($c$toy:crop$c$, $c$toys_gear$c$, $c$Impact$c$, $c$Riding crop$c$, $c$A small, precise leather tip that stings. Good for teasing taps and sharp punctuation.$c$, 4, $c$her$c$, $c$10–20 min$c$, array[$c$riding crop$c$]::text[], array[$c$Start with light taps on the thighs and bottom.$c$, $c$Use it to guide position: a tap means move.$c$, $c$Build to firmer strikes only if she asks.$c$]::text[], $c$Very precise sting: stay on fleshy areas, never face, joints or spine. Agree levels and the safeword first.$c$, $c$Use it only to point and tap.$c$, $c$Strokes for each rule broken that week, with her counting.$c$),
  ($c$toy:plug_starter$c$, $c$toys_gear$c$, $c$Plugs & insertables$c$, $c$Beginner butt plug$c$, $c$A small plug with a flared base for a feeling of fullness during play or under clothes.$c$, 3, $c$her$c$, $c$15 min to an evening$c$, array[$c$small silicone plug with a flared base$c$, $c$water-based lube$c$]::text[], array[$c$Lots of lube and slow pressure.$c$, $c$Start with the smallest size and short wear.$c$, $c$Remove gently and wash with warm soapy water.$c$]::text[], $c$Only toys with a flared base. Silicone toys with water-based lube. Stop if anything hurts. Never move from anal to vaginal play without washing.$c$, $c$A few minutes during foreplay only.$c$, $c$Wear it for an evening at home and ask before removing it.$c$),
  ($c$toy:jewelled_plug$c$, $c$toys_gear$c$, $c$Plugs & insertables$c$, $c$Jewelled plug$c$, $c$A metal plug with a jewel at the base. It's as much a look as a feeling, and it warms to the body.$c$, 3, $c$her$c$, $c$an evening$c$, array[$c$metal jewelled plug$c$, $c$water-based lube$c$]::text[], array[$c$Warm it in water first.$c$, $c$Plenty of lube.$c$, $c$Show it off to him when he asks.$c$]::text[], $c$Body-safe steel only; check for any scratches. Flared base. Remove if sore.$c$, $c$Wear it for a photo only.$c$, $c$Wear it to dinner at home with a set phrase if she wants it out.$c$),
  ($c$toy:chastity_her$c$, $c$toys_gear$c$, $c$Chastity & denial$c$, $c$Touch-ban challenge (no device)$c$, $c$Denial without hardware: she's not allowed to touch herself until he says. A favourite with the Permission feature.$c$, 2, $c$her$c$, $c$1–7 days$c$, '{}'::text[], array[$c$Agree the length and what counts as breaking it.$c$, $c$She asks permission in the app each time she's tempted.$c$, $c$End with a planned release.$c$]::text[], $c$Denial is a game. Stop at once if it causes real distress, sleep problems or resentment.$c$, $c$One day only.$c$, $c$A week with daily edging she reports in her diary.$c$),
  ($c$toy:cage_him$c$, $c$toys_gear$c$, $c$Chastity & denial$c$, $c$Chastity cage (for him)$c$, $c$If he likes to give her control, a cage and a key she keeps. Long-term denial needs a good fit and care.$c$, 4, $c$him$c$, $c$hours to days$c$, array[$c$well-fitting chastity cage$c$, $c$key holder$c$, $c$soap$c$]::text[], array[$c$Measure and fit carefully; start with an hour.$c$, $c$She keeps the key and decides the release.$c$, $c$Clean daily; check the skin.$c$]::text[], $c$Remove for pain, swelling, numbness or colour change. Never sleep in a new device. Keep an emergency key. Agree in advance before any multi-day lock.$c$, $c$A few hours on a weekend.$c$, $c$She holds the key for a week and sets the tasks for release.$c$),
  ($c$toy:collar_day$c$, $c$toys_gear$c$, $c$Collars & leashes$c$, $c$Day collar$c$, $c$A subtle collar she can wear anywhere. Looks like jewellery; feels like his.$c$, 1, $c$her$c$, $c$all day$c$, array[$c$discreet necklace-style collar$c$]::text[], array[$c$He puts it on in the morning with a short ritual.$c$, $c$She touches it when she thinks of him.$c$, $c$He takes it off at night or she asks to keep it.$c$]::text[], $c$Nothing tight around the neck. Nothing that could catch or tighten.$c$, $c$Wear it only at home.$c$, $c$A collaring ritual with words she repeats.$c$),
  ($c$toy:collar_leash$c$, $c$toys_gear$c$, $c$Collars & leashes$c$, $c$Leather collar and leash$c$, $c$A proper collar and leash for scenes. Led from room to room, kneeling, waiting.$c$, 3, $c$her$c$, $c$20–60 min$c$, array[$c$leather collar$c$, $c$leash$c$]::text[], array[$c$Fit with two fingers of space.$c$, $c$Use the leash to guide, never to pull on the neck.$c$, $c$Clip the leash to a cuff instead if she prefers.$c$]::text[], $c$Never pull, hang or tug on the neck. No breath restriction of any kind. Remove at once if uncomfortable.$c$, $c$Collar only, no leash.$c$, $c$Led around the house on all fours, with pauses to present herself.$c$),
  ($c$toy:nipple_clamps$c$, $c$toys_gear$c$, $c$Sensation$c$, $c$Adjustable nipple clamps$c$, $c$Clamps with a screw to set the pressure. The bite builds, and taking them off is its own sensation.$c$, 3, $c$her$c$, $c$5–20 min$c$, array[$c$adjustable clamps$c$]::text[], array[$c$Start at the loosest setting.$c$, $c$Leave them on for a few minutes at first.$c$, $c$Remove one at a time and soothe with warmth.$c$]::text[], $c$Short times only; remove if the skin goes white or numb. Never use chain-pulling until you know her limits.$c$, $c$Your fingers instead of clamps.$c$, $c$Clamps with a light chain, tugged gently as a reminder.$c$),
  ($c$toy:massage_oil$c$, $c$toys_gear$c$, $c$Care & massage$c$, $c$Massage oil and candles$c$, $c$A slow massage to start or end a scene. Care is part of the dynamic.$c$, 1, $c$both$c$, $c$30 min$c$, array[$c$massage oil$c$, $c$towels$c$, $c$candles$c$]::text[], array[$c$Warm the room and the oil.$c$, $c$Long strokes from the lower back up to the shoulders.$c$, $c$Finish by holding her and talking softly.$c$]::text[], $c$Check for allergies; keep oil away from latex condoms (oil weakens latex).$c$, $c$Hands and feet only.$c$, $c$Massage while she's not allowed to move or make a sound.$c$),
  ($c$toy:lube_kit$c$, $c$toys_gear$c$, $c$Care & massage$c$, $c$Lube and cleaning kit$c$, $c$The unglamorous essentials that make everything else work.$c$, 1, $c$both$c$, $c$any time$c$, array[$c$water-based lube$c$, $c$silicone lube$c$, $c$toy cleaner$c$, $c$storage pouches$c$]::text[], array[$c$Water-based lube for silicone toys; silicone lube for long play and the bath.$c$, $c$Clean toys before and after.$c$, $c$Store toys apart so materials don't react.$c$]::text[], $c$Silicone lube can damage silicone toys. Replace any toy that's cracked or sticky.$c$, $c$Keep one bottle by the bed.$c$, $c$A full kit in a box that lives in Our Toy Box.$c$),
  ($c$toy:bench$c$, $c$toys_gear$c$, $c$Furniture & positioning$c$, $c$Wedge pillow or bench$c$, $c$A firm wedge that props hips and holds a pose comfortably. Turns many positions into easy ones.$c$, 2, $c$her$c$, $c$any time$c$, array[$c$positioning wedge$c$]::text[], array[$c$Place it under the hips for lift.$c$, $c$Use it to keep her bent over comfortably.$c$, $c$Combine with cuffs for a held pose.$c$]::text[], $c$Check the lower back and knees in long poses.$c$, $c$Use it just for comfort.$c$, $c$Cuff her to it for a long tease.$c$),
  ($c$toy:mirror$c$, $c$toys_gear$c$, $c$Furniture & positioning$c$, $c$Full-length mirror$c$, $c$Watching changes everything. Make her look at herself while he tells her what he sees.$c$, 2, $c$both$c$, $c$any time$c$, array[$c$full-length mirror$c$]::text[], array[$c$Place the mirror so she can see without turning her head.$c$, $c$Ask her to describe what she sees.$c$, $c$Use it for presenting and inspections.$c$]::text[], $c$Make sure the mirror is secured and can't fall.$c$, $c$Just get dressed in front of it for him.$c$, $c$She must keep eye contact with her reflection the whole time.$c$),
  ($c$toy:dice_kit$c$, $c$toys_gear$c$, $c$Games$c$, $c$Sex dice and card decks$c$, $c$Let chance decide: an action, a body part, a time. Also try the app's own dice in the Circle.$c$, 1, $c$both$c$, $c$15–30 min$c$, array[$c$dice or card deck$c$]::text[], array[$c$Agree what's off the table before rolling.$c$, $c$Roll, then follow it for the time shown.$c$, $c$Either of you can re-roll once.$c$]::text[], $c$Limits beat dice: anyone can veto a roll.$c$, $c$Only kissing and touching dice.$c$, $c$The loser of each round obeys the next roll.$c$),
  ($c$toy:hood_soft$c$, $c$toys_gear$c$, $c$Sensory$c$, $c$Sleep mask and noise-cancelling headphones$c$, $c$Sensory isolation without anything over the mouth or nose: she's alone with touch and music.$c$, 2, $c$her$c$, $c$20–40 min$c$, array[$c$padded mask$c$, $c$headphones$c$, $c$playlist$c$]::text[], array[$c$Pick a calm playlist together.$c$, $c$Agree a hand signal for stop.$c$, $c$Stay touching her so she knows you're there.$c$]::text[], $c$Nothing that covers the nose or mouth. Keep one hand on her; remove at once for panic.$c$, $c$Just the mask.$c$, $c$Add light restraints and only touch, never words.$c$),
  ($c$toy:restraint_tape$c$, $c$toys_gear$c$, $c$Restraints$c$, $c$Bondage tape$c$, $c$Tape that sticks only to itself. Wraps wrists, ankles or thighs without glue on the skin.$c$, 2, $c$her$c$, $c$15–30 min$c$, array[$c$bondage tape$c$, $c$safety shears$c$]::text[], array[$c$Wrap loosely, never tight like a bandage.$c$, $c$Wrap over a sleeve first to feel the grip.$c$, $c$Cut it off with shears rather than unwrapping fast.$c$]::text[], $c$Never wrap the neck or chest tightly. Check circulation. Shears always within reach.$c$, $c$Tape her wrists in front, loosely.$c$, $c$Tape her arms behind her for a short, closely watched scene.$c$),
  ($c$toy:vibe_ring$c$, $c$toys_gear$c$, $c$Vibrators & wands$c$, $c$Vibrating couple's ring$c$, $c$Worn by him during sex so you both feel the buzz.$c$, 2, $c$both$c$, $c$20–40 min$c$, array[$c$vibrating ring$c$]::text[], array[$c$Lube the inside of the ring.$c$, $c$Wear for 20 minutes at most.$c$, $c$Point the vibe where it feels best for her.$c$]::text[], $c$Remove after 20–30 minutes, or sooner for numbness, cold or colour change.$c$, $c$Use it without turning on the vibe.$c$, $c$He uses it to edge her while she isn't allowed to finish.$c$),
  ($c$toy:toy_box_case$c$, $c$toys_gear$c$, $c$Care & massage$c$, $c$Lockable toy case$c$, $c$Your Toy Box in real life: a case he keeps the key to.$c$, 1, $c$both$c$, $c$any time$c$, array[$c$lockable case$c$]::text[], array[$c$Keep toys clean and stored in pouches inside.$c$, $c$He decides what comes out tonight.$c$, $c$She asks to open it.$c$]::text[], $c$Store away from heat and sunlight; keep away from children.$c$, $c$An unlocked drawer that's just for play.$c$, $c$She has to earn each toy with a task first.$c$),
  ($c$toy:gag_soft$c$, $c$toys_gear$c$, $c$Sensory$c$, $c$Soft gag alternative: silence rule$c$, $c$The feeling of being gagged without anything in the mouth: a rule of silence, with a hand signal to stop.$c$, 2, $c$her$c$, $c$20–40 min$c$, '{}'::text[], array[$c$Set the rule: no words until he releases her.$c$, $c$Agree the hand signal that always stops everything.$c$, $c$Release her with a kiss.$c$]::text[], $c$We don't list ball gags in this library: nothing that blocks the mouth or nose. The hand signal always works.$c$, $c$Five minutes of silence.$c$, $c$Silence for a whole scene, answering only with nods.$c$),
  ($c$act:kiss_slow$c$, $c$acts$c$, $c$Kissing$c$, $c$Slow kissing$c$, $c$Kiss slowly for the time shown. No hands below the shoulders.$c$, 1, $c$both$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$Mouths only — slow, deep, and no rushing.$c$, $c$Kiss only the neck.$c$, $c$Kiss everywhere except where she's begging for it.$c$),
  ($c$act:kiss_neck$c$, $c$acts$c$, $c$Kissing$c$, $c$Neck and collarbone kisses$c$, $c$Kiss along the neck, jaw and collarbone.$c$, 1, $c$both$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$Gentle — no biting that would mark unless agreed.$c$, $c$Only the jaw and cheeks.$c$, $c$Add soft nibbles and whispers about what's next.$c$),
  ($c$act:kiss_body$c$, $c$acts$c$, $c$Kissing$c$, $c$Trail of kisses$c$, $c$A trail of kisses from the lips down the body, stopping where the die says.$c$, 2, $c$both$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Go slowly so she can say where to stop.$c$, $c$Stop at the waist.$c$, $c$Stop just short and make her ask.$c$),
  ($c$act:massage_back$c$, $c$acts$c$, $c$Touch$c$, $c$Back massage$c$, $c$A slow back massage with oil.$c$, 1, $c$both$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Avoid pressing on the spine.$c$, $c$Shoulders only.$c$, $c$Massage while she isn't allowed to move.$c$),
  ($c$act:tease_fingers$c$, $c$acts$c$, $c$Touch$c$, $c$Fingertip tease$c$, $c$Only fingertips, as lightly as possible, everywhere except the obvious places.$c$, 2, $c$both$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$Light is the point; stop if it's too ticklish.$c$, $c$Arms and back only.$c$, $c$Make her keep perfectly still.$c$),
  ($c$act:undress$c$, $c$acts$c$, $c$Touch$c$, $c$Undress me slowly$c$, $c$One piece of clothing at a time, a kiss after each.$c$, 1, $c$both$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$Ask before taking off the last piece.$c$, $c$Down to underwear only.$c$, $c$Blindfold first, then undress her.$c$),
  ($c$act:spank_hand$c$, $c$acts$c$, $c$Impact$c$, $c$Hand spanking$c$, $c$Over the knee or bent over; warm up gently and build.$c$, 3, $c$her$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$Fleshy bottom only; check in with a number.$c$, $c$Ten light spanks.$c$, $c$Counted spanks she thanks him for.$c$),
  ($c$act:spank_count$c$, $c$acts$c$, $c$Impact$c$, $c$Counted strokes$c$, $c$The number on the die, counted out loud, with the toy from your box.$c$, 3, $c$her$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$Never the spine or lower back; safeword first.$c$, $c$Half the number, hand only.$c$, $c$She restarts the count if she loses it.$c$),
  ($c$act:edge_her$c$, $c$acts$c$, $c$Tease & denial$c$, $c$Edge her$c$, $c$Bring her close, then stop. Repeat for the time shown.$c$, 3, $c$her$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Check in between edges; she can always say stop.$c$, $c$Two edges, then release.$c$, $c$No release tonight unless she begs nicely.$c$),
  ($c$act:edge_him$c$, $c$acts$c$, $c$Tease & denial$c$, $c$Edge him$c$, $c$Her turn to tease him right to the edge and stop.$c$, 3, $c$him$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Check in between edges.$c$, $c$Two edges, then release.$c$, $c$He asks permission to finish — and she can say no.$c$),
  ($c$act:oral_her$c$, $c$acts$c$, $c$Oral$c$, $c$Oral for her$c$, $c$Use your mouth on her for the time shown.$c$, 3, $c$her$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Go at her pace; ask what she likes.$c$, $c$Kisses on the inner thighs only.$c$, $c$She isn't allowed to come until the time's up.$c$),
  ($c$act:oral_him$c$, $c$acts$c$, $c$Oral$c$, $c$Oral for him$c$, $c$Use your mouth on him for the time shown.$c$, 3, $c$him$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Go at your own pace; stop any time.$c$, $c$Kisses and licks only.$c$, $c$He has to stay completely still.$c$),
  ($c$act:toy_on_her$c$, $c$acts$c$, $c$Toys$c$, $c$Toy of his choice on her$c$, $c$He picks a toy from Our Toy Box and uses it on her.$c$, 3, $c$her$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Clean toys, lube, and check-ins.$c$, $c$Over clothes only.$c$, $c$Blindfolded, she guesses the toy.$c$),
  ($c$act:toy_on_him$c$, $c$acts$c$, $c$Toys$c$, $c$Toy of her choice on him$c$, $c$She picks a toy from Our Toy Box and uses it on him.$c$, 3, $c$him$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Clean toys and check-ins.$c$, $c$Over clothes only.$c$, $c$Restrain his hands first.$c$),
  ($c$act:hold_still$c$, $c$acts$c$, $c$Control$c$, $c$Hold still$c$, $c$She mustn't move while he touches her however he likes.$c$, 2, $c$her$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$She can always say the safeword.$c$, $c$Hands on the bed only.$c$, $c$Every move resets the clock.$c$),
  ($c$act:present$c$, $c$acts$c$, $c$Control$c$, $c$Present yourself$c$, $c$She takes the agreed presenting pose and waits for his inspection.$c$, 2, $c$her$c$, $c$2 min$c$, '{}'::text[], '{}'::text[], $c$Comfortable pose; knees padded.$c$, $c$Stand with hands behind back.$c$, $c$Hold the pose until he releases her.$c$),
  ($c$act:kneel_wait$c$, $c$acts$c$, $c$Control$c$, $c$Kneel and wait$c$, $c$She kneels and waits silently for his next instruction.$c$, 2, $c$her$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$Cushion under the knees; stop if anything aches.$c$, $c$Sit instead of kneel.$c$, $c$Eyes down, hands on thighs, no words.$c$),
  ($c$act:worship$c$, $c$acts$c$, $c$Worship$c$, $c$Worship him$c$, $c$She worships him with kisses and touch, telling him why she's his.$c$, 2, $c$him$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Go at her own pace.$c$, $c$Kisses only.$c$, $c$On her knees the whole time.$c$),
  ($c$act:worship_her$c$, $c$acts$c$, $c$Worship$c$, $c$Worship her$c$, $c$He worships her body slowly, naming everything he loves.$c$, 2, $c$her$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Go at her pace.$c$, $c$Hands and kisses only.$c$, $c$She isn't allowed to touch him back.$c$),
  ($c$act:dirty_talk$c$, $c$acts$c$, $c$Words$c$, $c$Tell me what you want$c$, $c$Describe, in detail, what you want to do to each other tonight.$c$, 1, $c$both$c$, $c$3 min$c$, '{}'::text[], '{}'::text[], $c$Words only — anyone can say 'not that'.$c$, $c$Whisper three things.$c$, $c$Describe it while not touching at all.$c$),
  ($c$act:confess$c$, $c$acts$c$, $c$Words$c$, $c$Confession$c$, $c$Confess a fantasy you haven't told the other yet.$c$, 2, $c$both$c$, $c$3 min$c$, '{}'::text[], '{}'::text[], $c$No judgement; anyone can pass.$c$, $c$A small one.$c$, $c$Then save it to the Fantasy journal together.$c$),
  ($c$act:praise$c$, $c$acts$c$, $c$Words$c$, $c$Praise$c$, $c$He tells her exactly why she's been a good girl.$c$, 1, $c$her$c$, $c$3 min$c$, '{}'::text[], '{}'::text[], $c$Make it specific and true.$c$, $c$Three sentences.$c$, $c$She repeats it back to him.$c$),
  ($c$act:blindfold_guess$c$, $c$acts$c$, $c$Sensory$c$, $c$Blindfolded guessing game$c$, $c$Blindfolded, guess what's touching you: hand, lips, toy, ice.$c$, 2, $c$both$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Clean items only; nothing sharp.$c$, $c$Only hands and lips.$c$, $c$Every wrong guess earns a forfeit.$c$),
  ($c$act:ice$c$, $c$acts$c$, $c$Sensory$c$, $c$Ice trail$c$, $c$Trace an ice cube over the body, then warm the spot with your mouth.$c$, 2, $c$both$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$Keep it moving; don't hold ice on one spot.$c$, $c$Back and arms only.$c$, $c$While she's restrained.$c$),
  ($c$act:hair_pull$c$, $c$acts$c$, $c$Sensation$c$, $c$Gentle hair hold$c$, $c$He gathers her hair at the scalp and guides her head gently.$c$, 3, $c$her$c$, $c$2 min$c$, '{}'::text[], '{}'::text[], $c$Grip close to the scalp, never yank; no neck strain.$c$, $c$Just play with her hair.$c$, $c$Guide her where he wants her.$c$),
  ($c$act:bite$c$, $c$acts$c$, $c$Sensation$c$, $c$Love bites$c$, $c$Gentle bites on the shoulders and thighs.$c$, 3, $c$both$c$, $c$3 min$c$, '{}'::text[], '{}'::text[], $c$Agree whether marks are OK; never break skin.$c$, $c$Nibbles only.$c$, $c$One mark she can see tomorrow — if agreed.$c$),
  ($c$act:scratch$c$, $c$acts$c$, $c$Sensation$c$, $c$Scratching$c$, $c$Drag nails slowly down the back or thighs.$c$, 2, $c$both$c$, $c$3 min$c$, '{}'::text[], '{}'::text[], $c$Short nails; light pressure.$c$, $c$Fingertips only.$c$, $c$Harder, leaving pink lines (if agreed).$c$),
  ($c$act:position_new$c$, $c$acts$c$, $c$Positions$c$, $c$Try the position you drew$c$, $c$Try the position the position die picked, from your unlocked Circle.$c$, 3, $c$both$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Cushions ready; stop if anything strains.$c$, $c$Just get into it and kiss.$c$, $c$Hold it as long as you can.$c$),
  ($c$act:tie_wrists$c$, $c$acts$c$, $c$Restraint$c$, $c$Tie her wrists$c$, $c$Cuffs or soft rope on her wrists while he plays.$c$, 3, $c$her$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Two fingers under the cuff; shears nearby.$c$, $c$Hold her wrists with your hand.$c$, $c$Wrists behind her back.$c$),
  ($c$act:strip_tease$c$, $c$acts$c$, $c$Show$c$, $c$Strip tease$c$, $c$Undress for the other, slowly, to a song of their choice.$c$, 2, $c$both$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$Anyone can stop the song.$c$, $c$Just the top half.$c$, $c$No touching yourself until told.$c$),
  ($c$act:shower$c$, $c$acts$c$, $c$Together$c$, $c$Shower together$c$, $c$Wash each other slowly in the shower.$c$, 1, $c$both$c$, $c$15 min$c$, '{}'::text[], '{}'::text[], $c$Non-slip mat; water not too hot.$c$, $c$Hair washing only.$c$, $c$One of you isn't allowed to touch.$c$),
  ($c$act:aftercare_cuddle$c$, $c$acts$c$, $c$Aftercare$c$, $c$Cuddle and talk$c$, $c$Hold each other and say one thing you loved.$c$, 1, $c$both$c$, $c$10 min$c$, '{}'::text[], '{}'::text[], $c$Water and a blanket nearby.$c$, $c$Five minutes.$c$, $c$Talk about what to try next time.$c$),
  ($c$act:mirror_watch$c$, $c$acts$c$, $c$Show$c$, $c$Watch in the mirror$c$, $c$She watches herself in the mirror while he touches her.$c$, 2, $c$her$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$Mirror secured.$c$, $c$Clothed.$c$, $c$She must describe what she sees.$c$),
  ($c$act:countdown$c$, $c$acts$c$, $c$Tease & denial$c$, $c$Countdown release$c$, $c$He counts down from ten; she may only finish at zero.$c$, 3, $c$her$c$, $c$2 min$c$, '{}'::text[], '{}'::text[], $c$Fun, not a test — stop any time.$c$, $c$He counts slowly from five.$c$, $c$He may stop the count and restart it.$c$),
  ($c$act:tasks_note$c$, $c$acts$c$, $c$Words$c$, $c$Write it down$c$, $c$Each writes one thing they want next time and shares it in the app.$c$, 1, $c$both$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$Anything can be a 'no' without explanation.$c$, $c$One sentence.$c$, $c$Make it a Demand or Reward on the spot.$c$),
  ($c$act:roleplay_snap$c$, $c$acts$c$, $c$Roleplay$c$, $c$Five-minute roleplay$c$, $c$Play a quick scene: strangers at a bar, boss and assistant, or your own.$c$, 2, $c$both$c$, $c$5 min$c$, '{}'::text[], '{}'::text[], $c$Agree the characters first; anyone can break character.$c$, $c$Just the flirting.$c$, $c$Stay in character all evening.$c$)
on conflict (seed_key) where seed_key is not null do nothing;

do $$ begin
  if (select count(*) from public.bm_library_entries where seed_key like 'toy:%') <> 31
     or (select count(*) from public.bm_library_entries where seed_key like 'act:%') <> 36 then
    raise exception 'content batch 1 does not reconcile';
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Privileges, RLS, realtime
-- ---------------------------------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['bm_library_favourites','bm_toy_box'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy members_read on public.%I for select to authenticated using (bm_private.role_in(relationship_id) is not null)', t);
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;

revoke all on function bm_private.position_to_library(), bm_private.library_visible(public.bm_library_entries, uuid),
  bm_private.library_card(public.bm_library_entries, uuid, uuid), bm_private.library_caller(),
  bm_private.notification_category(text) from public, anon, authenticated;

revoke all on function public.bm_library_sections(), public.bm_library(text, text, text, integer, text, text, integer, integer),
  public.bm_library_entry(uuid), public.bm_library_save_custom(uuid, text, text, text, text, integer, text, text, text[], text[], text, text, text),
  public.bm_library_delete_custom(uuid), public.bm_library_favourite(uuid, boolean), public.bm_toy_box_set(uuid, text, boolean, text),
  public.bm_library_prefill(uuid, text), public.bm_library_send(uuid, text), public.bm_library_roll(text[], integer)
  from public, anon, authenticated;

grant execute on function public.bm_library_sections(), public.bm_library(text, text, text, integer, text, text, integer, integer),
  public.bm_library_entry(uuid), public.bm_library_save_custom(uuid, text, text, text, text, integer, text, text, text[], text[], text, text, text),
  public.bm_library_delete_custom(uuid), public.bm_library_favourite(uuid, boolean), public.bm_toy_box_set(uuid, text, boolean, text),
  public.bm_library_prefill(uuid, text), public.bm_library_send(uuid, text), public.bm_library_roll(text[], integer)
  to authenticated;

notify pgrst, 'reload schema';
