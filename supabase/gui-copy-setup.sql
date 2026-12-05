-- Run through a reviewed Supabase migration before shipping the client.
-- No existing table, data, or policy is changed.
begin;
create table public.bm_gui_copy (
  user_id uuid not null references auth.users(id) on delete cascade,
  relationship_id uuid not null references public.bm_relationships(id) on delete cascade,
  overrides jsonb not null default '{}'::jsonb,
  primary key (user_id, relationship_id),
  constraint bm_gui_copy_valid_object check (
    jsonb_typeof(overrides) = 'object'
    and octet_length(overrides::text) <= 10000
    and (overrides - array['Preferences','Interface','In the moment','Set the mood','After dark']) = '{}'::jsonb
    and not jsonb_path_exists(overrides, '$.* ? (@.type() != "string")')
  )
);
alter table public.bm_gui_copy enable row level security;
revoke all on public.bm_gui_copy from public, anon, authenticated;
grant select, insert, update on public.bm_gui_copy to authenticated;
-- The established relationship context RPC returns the authenticated member's role and active relationship.
create policy bm_gui_copy_member_select on public.bm_gui_copy for select to authenticated
using (
  relationship_id::text = ((select public.bm_relationship_context()) ->> 'relationship_id')
  and exists (
    select 1
    from jsonb_array_elements((select public.bm_relationship_context()) -> 'members') as member(info)
    where member.info ->> 'user_id' = user_id::text and member.info ->> 'role' = 'husband'
  )
);
create policy bm_gui_copy_husband_insert on public.bm_gui_copy for insert to authenticated
with check (user_id = (select auth.uid())
  and relationship_id::text = ((select public.bm_relationship_context()) ->> 'relationship_id')
  and ((select public.bm_relationship_context()) ->> 'role') = 'husband');
create policy bm_gui_copy_husband_update on public.bm_gui_copy for update to authenticated
using (user_id = (select auth.uid())
  and relationship_id::text = ((select public.bm_relationship_context()) ->> 'relationship_id')
  and ((select public.bm_relationship_context()) ->> 'role') = 'husband')
with check (user_id = (select auth.uid())
  and relationship_id::text = ((select public.bm_relationship_context()) ->> 'relationship_id')
  and ((select public.bm_relationship_context()) ->> 'role') = 'husband');
commit;
