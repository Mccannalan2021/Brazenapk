-- Run through a reviewed Supabase migration before shipping the client.
-- No existing table, data, or policy is changed.
begin;
create table if not exists public.bm_gui_copy (
  user_id uuid not null references auth.users(id) on delete cascade,
  relationship_id uuid not null references public.bm_relationships(id) on delete cascade,
  overrides jsonb not null default '{}'::jsonb,
  primary key (user_id, relationship_id),
  constraint bm_gui_copy_valid_object check (
    jsonb_typeof(overrides) = 'object' and octet_length(overrides::text) <= 300000
  )
);
alter table public.bm_gui_copy enable row level security;
revoke all on public.bm_gui_copy from public, anon, authenticated;
grant select, insert, update on public.bm_gui_copy to authenticated;
-- The established relationship context RPC returns the authenticated member's role and active relationship.
create policy bm_gui_copy_husband_select on public.bm_gui_copy for select to authenticated
using (user_id = (select auth.uid())
  and relationship_id::text = ((select public.bm_relationship_context()) ->> 'relationship_id')
  and ((select public.bm_relationship_context()) ->> 'role') = 'husband');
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
