-- Same access rules; wrap auth.uid() in a subselect so Postgres evaluates it once per query, not per row.
do $$ declare t text; begin
  foreach t in array array['bm_habits','bm_rewards','bm_punishments'] loop
    execute format('alter policy husband_insert on public.%I with check (bm_private.role_in(relationship_id)=''husband'' and created_by=(select auth.uid()))',t);
  end loop;
end $$;
alter policy own_notifications on public.bm_notifications
  using (user_id=(select auth.uid()) and bm_private.role_in(relationship_id) is not null);
alter policy own_profile on public.bm_profiles using (user_id=(select auth.uid()));
alter policy own_profile_insert on public.bm_profiles with check (user_id=(select auth.uid()));
alter policy own_profile_update on public.bm_profiles using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
alter policy members_insert on public.bm_notes
  with check (author_id=(select auth.uid()) and bm_private.role_in(relationship_id) is not null);
alter policy author_update on public.bm_notes
  using (author_id=(select auth.uid()) and bm_private.role_in(relationship_id) is not null)
  with check (author_id=(select auth.uid()) and bm_private.role_in(relationship_id) is not null);
alter policy own_or_partner_read on public.bm_intimacy_profiles
  using (user_id=(select auth.uid()) or bm_private.is_partner(user_id::text));
alter policy own_insert on public.bm_intimacy_profiles with check (user_id=(select auth.uid()));
alter policy own_update on public.bm_intimacy_profiles using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
