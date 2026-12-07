-- Performance only. No access rule changes: every test below is the same test,
-- just evaluated once per statement instead of once per row.
--
-- 1) The hot read RPCs resolved the caller's membership twice -- once in their
--    own FROM clause, and again through bm_private.role_in(), which runs its
--    own lookup for each candidate row. bm_points_balance() called it once per
--    ledger row. Together these are the main source of the seq-scan volume on
--    bm_members: 3.27M scans and 59.6M tuples read from a 30-row table.
-- 2) bm_habits and bm_rewards each carried two permissive policies for the same
--    role and action, so both ran on every insert and update. Merging each pair
--    into one OR'd policy is equivalent -- permissive policies combine as the OR
--    of their USING clauses and, independently, the OR of their WITH CHECK
--    clauses -- and halves the policy evaluations.
--
-- Rollback: `create or replace` the four functions from the previous migration
-- that defined them, and recreate giver_/husband_ policies as they stand in
-- 20261008064956_brazenmallice.sql (husband_*, as amended by
-- 20261008105019_brazenmallice_rls_initplan.sql) and
-- 20261022150000_brazenmallice_one_engine.sql (giver_*). No data is touched.

-- 1) Hot read RPCs ----------------------------------------------------------

-- For a row already joined on m.user_id = auth.uid(), `role_in(r.id) is not null`
-- reduces exactly to "this relationship is still open" (bm_members is unique on
-- user_id, so a caller has at most one membership).
create or replace function public.bm_engine_status()
returns jsonb language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object('engine_version', r.engine_version,
    'can_upgrade', r.engine_version = 1 and bm_private.engine_upgrade_allowed(r.id),
    'upgraded_at', (select u.upgraded_at from bm_private.engine_upgrades u where u.relationship_id = r.id))
  from public.bm_members m join public.bm_relationships r on r.id = m.relationship_id
  where m.user_id = (select auth.uid()) and r.closed_at is null
$function$;

-- Same reduction; `p.user_id <> auth.uid()` becomes `p.user_id <> m.user_id`,
-- which is the same row set and needs no further auth lookup.
create or replace function public.bm_relationship_context()
returns jsonb language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object('relationship_id',m.relationship_id,'role',m.role,'partner_joined',
    exists(select 1 from public.bm_members p where p.relationship_id=m.relationship_id and p.user_id<>m.user_id),
    'members',(select jsonb_agg(jsonb_build_object('user_id',p.user_id,'role',p.role,'display_name',coalesce(pr.display_name,'')))
    from public.bm_members p left join public.bm_profiles pr on pr.user_id=p.user_id where p.relationship_id=m.relationship_id))
  from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id and r.closed_at is null
  where m.user_id=(select auth.uid())
$function$;

-- The per-ledger-row role_in() becomes one uncorrelated subquery, which Postgres
-- evaluates once and hashes instead of calling per row.
create or replace function public.bm_points_balance()
returns bigint language sql stable security definer set search_path to ''
as $function$
  select coalesce(sum(l.amount),0)
  from public.bm_points_ledger l
  join public.bm_members m
    on m.relationship_id=l.relationship_id and m.role='wife' and m.user_id=l.user_id
  where l.relationship_id in (
    select me.relationship_id from public.bm_members me
    join public.bm_relationships r on r.id=me.relationship_id and r.closed_at is null
    where me.user_id=(select auth.uid()))
$function$;

-- 2) Merge the duplicate permissive policies --------------------------------

do $$ declare t text; begin
  foreach t in array array['bm_habits','bm_rewards'] loop
    execute format('drop policy giver_insert on public.%I', t);
    execute format('drop policy husband_insert on public.%I', t);
    execute format($f$create policy giver_or_husband_insert on public.%I for insert to authenticated
      with check (created_by = (select auth.uid()) and (
        (bm_private.role_in(relationship_id) is not null and bm_private.engine_of(relationship_id) = 2)
        or bm_private.role_in(relationship_id) = 'husband'))$f$, t);

    execute format('drop policy giver_update on public.%I', t);
    execute format('drop policy husband_update on public.%I', t);
    execute format($f$create policy giver_or_husband_update on public.%I for update to authenticated
      using ((created_by = (select auth.uid()) and bm_private.engine_of(relationship_id) = 2)
        or bm_private.role_in(relationship_id) = 'husband')
      with check ((created_by = (select auth.uid()) and bm_private.role_in(relationship_id) is not null)
        or bm_private.role_in(relationship_id) = 'husband')$f$, t);
  end loop;
end $$;
