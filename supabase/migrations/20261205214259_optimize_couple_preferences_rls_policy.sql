drop policy if exists "couple preferences own member" on public.bm_couple_preferences;
create policy "couple preferences own member"
  on public.bm_couple_preferences
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.bm_members m
      join public.bm_relationships r on r.id = m.relationship_id
      where m.relationship_id = bm_couple_preferences.relationship_id
        and m.user_id = (select auth.uid())
        and r.closed_at is null
    )
  );
