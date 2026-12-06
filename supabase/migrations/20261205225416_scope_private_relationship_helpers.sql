create or replace function bm_private.member_of(rid uuid, target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.bm_members caller_membership
      where caller_membership.relationship_id = rid
        and caller_membership.user_id = auth.uid()
    )
    and exists (
      select 1
      from public.bm_members target_membership
      where target_membership.relationship_id = rid
        and target_membership.user_id = target
    )
$function$;

create or replace function bm_private.engine_of(rid uuid)
returns smallint
language sql
stable
security definer
set search_path = ''
as $function$
  select r.engine_version
  from public.bm_relationships r
  where r.id = rid
    and auth.uid() is not null
    and exists (
      select 1
      from public.bm_members m
      where m.relationship_id = r.id
        and m.user_id = auth.uid()
    )
$function$;
