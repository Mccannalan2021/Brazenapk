-- Diary filters (backend task 20933cd87b; mobile 2026-10-24: Good Girl / Tasks / Points filters over bm_activity).
-- Until now the app told a demand from a little task, and named a points row, by looking up the item's CURRENT row, so a
-- deleted item showed untitled and a habit whose penance changed later moved between filters.
--   1) Every new bm_activity row about a habit (item_type 'habit': habit_* and demand_* events) gets
--      "kind": "demand" | "task" as the habit is when the row is written. Demand = penance_title set and not blank, the
--      app's own rule (mobile lib/bm/demands.ts isDemand). The app can filter on it: item_type=eq.habit&payload->>kind=eq.demand.
--   2) New points_earned rows get the habit's "title", new points_spent rows the reward's "title". points_adjusted
--      already carries its reason as "note" (and "kind": bonus / correction / penance_deduction), so it's left alone.
--   3) Existing rows are backfilled the same way from the current habits and rewards (all 889 habit rows and 110
--      points_earned rows still have their habit on development; 54 of 60 points_spent have a reward, the other 6 are
--      pet-shop spends without one). That's the same answer the app shows today, now kept if the item is deleted.
-- One BEFORE INSERT trigger, so bm_private.emit and its ~40 callers are unchanged. It only adds keys that are missing,
-- reads only the row's own couple, and steps aside while the engine copies rows as they were (bm.syncing).
-- Additive: no schema, grants or policy change. bm_activity stays read-only for members (members_read).
-- Rollback (new migration): drop trigger bm_activity_enrich on public.bm_activity; drop function
-- bm_private.activity_enrich(); the backfilled keys can stay (or remove them with payload - 'kind' / - 'title' on
-- the rows above).

create function bm_private.activity_enrich() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if current_setting('bm.syncing', true) = 'on' or jsonb_typeof(new.payload) is distinct from 'object' then return new; end if;
  if new.item_type = 'habit' and not new.payload ? 'kind' and new.item_id is not null then
    new.payload := new.payload || coalesce((
      select jsonb_build_object('kind', case when nullif(btrim(h.penance_title), '') is not null then 'demand' else 'task' end)
      from public.bm_habits h where h.id = new.item_id and h.relationship_id = new.relationship_id), '{}');
  elsif new.event_type = 'points_earned' and not new.payload ? 'title' then
    new.payload := new.payload || coalesce((
      select jsonb_build_object('title', h.title)
      from public.bm_habits h where h.id::text = new.payload->>'habit_id' and h.relationship_id = new.relationship_id), '{}');
  elsif new.event_type = 'points_spent' and not new.payload ? 'title' then
    new.payload := new.payload || coalesce((
      select jsonb_build_object('title', r.title)
      from public.bm_rewards r where r.id::text = new.payload->>'reward_id' and r.relationship_id = new.relationship_id), '{}');
  end if;
  return new;
end $$;

revoke all on function bm_private.activity_enrich() from public, anon, authenticated;

create trigger bm_activity_enrich before insert on public.bm_activity
  for each row execute function bm_private.activity_enrich();

-- 3) Backfill from the current habits and rewards.
update public.bm_activity a set payload = a.payload || jsonb_build_object('kind',
    case when nullif(btrim(h.penance_title), '') is not null then 'demand' else 'task' end)
  from public.bm_habits h
  where a.item_type = 'habit' and h.id = a.item_id and h.relationship_id = a.relationship_id
    and jsonb_typeof(a.payload) = 'object' and not a.payload ? 'kind';

update public.bm_activity a set payload = a.payload || jsonb_build_object('title', h.title)
  from public.bm_habits h
  where a.event_type = 'points_earned' and h.id::text = a.payload->>'habit_id' and h.relationship_id = a.relationship_id
    and jsonb_typeof(a.payload) = 'object' and not a.payload ? 'title';

update public.bm_activity a set payload = a.payload || jsonb_build_object('title', r.title)
  from public.bm_rewards r
  where a.event_type = 'points_spent' and r.id::text = a.payload->>'reward_id' and r.relationship_id = a.relationship_id
    and jsonb_typeof(a.payload) = 'object' and not a.payload ? 'title';
