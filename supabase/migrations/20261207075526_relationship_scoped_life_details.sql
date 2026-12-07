set local lock_timeout = '5s';
lock table public.bm_intimacy_profiles in share row exclusive mode;
do $$
begin
  if exists (
    select 1 from public.bm_intimacy_profiles p
    cross join lateral jsonb_object_keys(case when jsonb_typeof(p.desire_map->'answers')='object' then p.desire_map->'answers' else '{}'::jsonb end) k
    where k like 'life_profile:%' or k like 'life_family:%'
  ) then raise exception 'Legacy life entries exist; migrate without data loss before enabling new storage'; end if;
end $$;
create table public.bm_life_details (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('profile','family')),
  category text not null check (char_length(btrim(category)) between 1 and 48),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  detail text not null default '' check (char_length(detail) <= 300),
  done boolean not null default false,
  check (mode = 'family' or not done)
);
create index bm_life_details_relationship_mode_idx on public.bm_life_details(relationship_id,mode);
create index bm_life_details_user_id_idx on public.bm_life_details(user_id);
alter table public.bm_life_details enable row level security;
revoke all on public.bm_life_details from public, anon, authenticated;
grant select, insert, delete on public.bm_life_details to authenticated;
grant update(category,title,detail,done) on public.bm_life_details to authenticated;
create policy life_details_read on public.bm_life_details for select to authenticated using (
 exists (select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id where m.relationship_id=bm_life_details.relationship_id and m.user_id=(select auth.uid()) and r.closed_at is null)
);
create policy life_details_insert on public.bm_life_details for insert to authenticated with check (
 user_id=(select auth.uid()) and exists (select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id where m.relationship_id=bm_life_details.relationship_id and m.user_id=(select auth.uid()) and r.closed_at is null)
);
create policy life_details_update on public.bm_life_details for update to authenticated using (
 user_id=(select auth.uid()) and exists (select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id where m.relationship_id=bm_life_details.relationship_id and m.user_id=(select auth.uid()) and r.closed_at is null)
) with check (
 user_id=(select auth.uid()) and exists (select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id where m.relationship_id=bm_life_details.relationship_id and m.user_id=(select auth.uid()) and r.closed_at is null)
);
create policy life_details_delete on public.bm_life_details for delete to authenticated using (
 user_id=(select auth.uid()) and exists (select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id where m.relationship_id=bm_life_details.relationship_id and m.user_id=(select auth.uid()) and r.closed_at is null)
);
create function bm_private.reject_legacy_life_details() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists (select 1 from jsonb_object_keys(case when jsonb_typeof(new.desire_map->'answers')='object' then new.desire_map->'answers' else '{}'::jsonb end) k where k like 'life_profile:%' or k like 'life_family:%') then
   raise exception 'Update the app before saving personal or family details';
 end if;
 return new;
end $$;
revoke all on function bm_private.reject_legacy_life_details() from public, anon, authenticated;
create trigger reject_legacy_life_details before insert or update of desire_map on public.bm_intimacy_profiles for each row execute function bm_private.reject_legacy_life_details();
