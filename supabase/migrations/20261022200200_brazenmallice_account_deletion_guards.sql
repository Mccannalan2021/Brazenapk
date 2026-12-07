-- Account deletion was refused for people whose data the rebuild's new guards protect. When Auth deletes an account it
-- blanks that person on the rows they wrote (ON DELETE SET NULL). Three guards treated that blanking as an edit:
--   - bm_private.favour_frozen (the old favour tables, 20261022150000) refused every update, for every couple;
--   - bm_private.reward_currency_guard (Pet Tokens rewards, 20261022160000) refused it once the couple had left;
--   - bm_private.cycle_history (cycle records, 20261022160000) logged it under the person being deleted, which the
--     history's own foreign key then refused.
-- Seen live on 2026-10-22: Auth's DELETE /admin/users answered 500 for disposable test accounts. A real person with
-- favour rows or cycle days would have hit the same wall in delete-account, after their relationship was closed.
-- Fix: one shared test, "this update only blanks people who no longer exist", lets the deletion through; the blanking is
-- not a change worth logging. Every other rule of these guards is unchanged.
-- Also: the Pet Tokens check now runs after the assignee is filled in (see bm_reward_guard_currency below).
-- Rollback (new migration, not recommended because account deletion breaks again): re-create favour_frozen from
-- 20261022150000 and reward_currency_guard and cycle_history from 20261022160000, and rename the trigger
-- bm_reward_guard_currency back to bm_reward_currency_guard.

-- True when every changed column (updated_at aside) went from the id of a person who no longer exists to null:
-- the cleanup Auth's account deletion makes. record_guard and note_fence already allow the same case for author_id.
create function bm_private.account_cleanup(o jsonb, n jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select o is not null and n is not null and (o - 'updated_at') <> (n - 'updated_at') and not exists (
    select 1 from jsonb_each(o - 'updated_at') e
    where e.value is distinct from n->e.key
      and not (jsonb_typeof(n->e.key) = 'null' and jsonb_typeof(e.value) = 'string'
        and (e.value #>> '{}') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        and not exists(select 1 from auth.users u where u.id = (e.value #>> '{}')::uuid)))
$$;

-- After the switch the favour tables are history: new his-tasks and favours are engine tasks and rewards.
create or replace function bm_private.favour_frozen() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('bm.syncing', true) = 'on' then return new; end if;
  -- Auth's account deletion only blanks the person who left; that is not a new favour.
  if tg_op = 'UPDATE' and bm_private.account_cleanup(to_jsonb(old), to_jsonb(new)) then return new; end if;
  raise exception 'His tasks and favours now live with the rest of your tasks and rewards. Reload the app.' using errcode = '22023';
end $$;

-- Switched couples: pet things cost tokens, tokens buy only pet things, and only she spends tokens.
create or replace function bm_private.reward_currency_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('bm.syncing', true) = 'on' or bm_private.engine_of(new.relationship_id) <> 2 then return new; end if;
  if tg_op = 'UPDATE' and bm_private.account_cleanup(to_jsonb(old), to_jsonb(new)) then return new; end if;
  if (new.stream = 'pet') <> (new.currency = 'tokens') then
    raise exception 'Pet care is paid in Pet Tokens, everything else in points.' using errcode = '22023';
  end if;
  if new.currency = 'tokens' and new.assigned_to is distinct from bm_private.member_with_role(new.relationship_id, 'wife') then
    raise exception 'Pet Tokens are hers.' using errcode = '22023';
  end if;
  return new;
end $$;

-- Same guard, now after bm_reward_guard (triggers run in name order), so it sees the assignee bm_reward_guard fills in
-- when the app leaves it out. Before, a Pet Tokens reward set without an explicit assigned_to was refused as "not hers".
drop trigger bm_reward_currency_guard on public.bm_rewards;

create trigger bm_reward_guard_currency before insert or update on public.bm_rewards
  for each row execute function bm_private.reward_currency_guard();

-- Every change to a cycle day is kept. Auth's account deletion blanking the person is not a change to the record, and
-- the history never names someone who no longer exists.
create or replace function bm_private.cycle_history() returns trigger language plpgsql security definer set search_path = '' as $$
declare who uuid := coalesce(auth.uid(), new.updated_by);
begin
  if tg_op = 'UPDATE' and bm_private.account_cleanup(to_jsonb(old), to_jsonb(new)) then return null; end if;
  if who is not null and not exists(select 1 from auth.users u where u.id = who) then who := null; end if;
  insert into public.bm_cycle_day_history(cycle_day_id, relationship_id, changed_by, before, after)
  values (new.id, new.relationship_id, who, case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
  return null;
end $$;

revoke all on function bm_private.account_cleanup(jsonb, jsonb), bm_private.favour_frozen(), bm_private.reward_currency_guard(),
  bm_private.cycle_history() from public, anon, authenticated;
