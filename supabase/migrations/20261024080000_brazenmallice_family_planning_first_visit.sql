-- A Diary entry the first time each partner opens Family planning (owner's request, 2026-10-24).
-- The app calls bm_family_planning_opened() whenever the Family planning screen opens. The first call per person and
-- couple writes one "Your Words" entry (bm_entries, category Reflection, title "Family planning") as that person, so it
-- shows in the Diary's Raw Entries under Calendar Days and All. Every later call returns first = false and writes nothing.
-- The entry goes through the normal bm_entries guard (author, couple, engine 2, category and length rules); couples
-- still on engine 1 are skipped. Who has been in is kept in a backend-only table; nothing is backfilled, so each partner
-- gets the entry on their next visit.
-- Additive. Rollback (new migration): drop the function and bm_private.family_planning_firsts. Entries already written
-- stay as normal Diary entries (the author can delete them).

create table bm_private.family_planning_firsts (
  relationship_id uuid not null references public.bm_relationships(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  first_at timestamptz not null default now(),
  entry_id uuid,
  primary key (relationship_id, user_id)
);

revoke all on bm_private.family_planning_firsts from public, anon, authenticated;

create function public.bm_family_planning_opened() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); rid uuid; eid uuid := gen_random_uuid(); fresh boolean;
begin
  select m.relationship_id into rid from public.bm_members m where m.user_id = me;
  if me is null or bm_private.role_in(rid) is null then raise exception 'Please set up a relationship' using errcode = '42501'; end if;
  if bm_private.engine_of(rid) <> 2 then return jsonb_build_object('first', false, 'skipped', 'engine_1'); end if;
  insert into bm_private.family_planning_firsts(relationship_id, user_id) values (rid, me)
  on conflict (relationship_id, user_id) do nothing
  returning true into fresh;
  if not coalesce(fresh, false) then
    return jsonb_build_object('first', false,
      'entry_id', (select f.entry_id from bm_private.family_planning_firsts f where f.relationship_id = rid and f.user_id = me));
  end if;
  insert into public.bm_entries(id, relationship_id, note_title, category, text)
  values (eid, rid, 'Family planning', 'Reflection', 'Opened Family planning for the first time.');
  update bm_private.family_planning_firsts f set entry_id = eid where f.relationship_id = rid and f.user_id = me;
  return jsonb_build_object('first', true, 'entry_id', eid);
end $$;

revoke all on function public.bm_family_planning_opened() from public, anon;

grant execute on function public.bm_family_planning_opened() to authenticated;

notify pgrst, 'reload schema';
