-- Read both task datasets in one RLS-protected request, without dropping history.
create or replace function public.bm_tasks_snapshot_v1(scope_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare result jsonb;
begin
  if auth.uid() is null or not exists (
    select 1 from public.bm_members m where m.user_id = auth.uid() and m.relationship_id = scope_id
  ) then return null; end if;
  select jsonb_build_object(
    'habits', (select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from (select * from public.bm_habits where relationship_id=scope_id order by id limit 2001) r),
    'occurrences', (select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from (select * from public.bm_habit_occurrences where relationship_id=scope_id order by id limit 2001) r)
  ) into result;
  if octet_length(result::text)>2097152 or jsonb_array_length(result->'habits')>2000 or jsonb_array_length(result->'occurrences')>2000 then return null; end if;
  return result;
end;
$function$;
revoke all on function public.bm_tasks_snapshot_v1(uuid) from public, anon;
grant execute on function public.bm_tasks_snapshot_v1(uuid) to authenticated;
