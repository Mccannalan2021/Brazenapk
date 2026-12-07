-- Separate the loop variable from the habit table alias.
create or replace function bm_private.tick() returns void language plpgsql security definer set search_path='' as $$
declare relationship_row record;
begin
  for relationship_row in select r.id from public.bm_relationships r where r.closed_at is null loop
    perform bm_private.lock_relationship(relationship_row.id);
    perform bm_private.materialize(b.id) from public.bm_habits b where b.relationship_id=relationship_row.id and b.active;
  end loop;
  insert into public.bm_notifications(relationship_id,user_id,kind,item_type,item_id,title)
  select o.relationship_id,o.assigned_to,'reminder','habit',o.id,h.title
  from public.bm_habit_occurrences o join public.bm_habits h on h.id=o.habit_id
  join public.bm_relationships r on r.id=o.relationship_id and r.closed_at is null
  left join public.bm_profiles p on p.user_id=o.assigned_to
  where h.active and h.reminder_minutes is not null and o.completed_at is null and o.assigned_to is not null
    and o.due_at-h.reminder_minutes*interval '1 minute'<=now() and o.due_at>now()-interval '1 day'
    and coalesce(p.in_app_notifications,true) and coalesce(p.reminder_notifications,true)
  on conflict(user_id,kind,item_type,item_id) do nothing;
  insert into public.bm_notifications(relationship_id,user_id,kind,item_type,item_id,title)
  select a.relationship_id,a.assigned_to,'reminder','punishment',a.id,a.title
  from public.bm_punishments a join public.bm_relationships r on r.id=a.relationship_id and r.closed_at is null
  left join public.bm_profiles p on p.user_id=a.assigned_to
  where a.active and a.reminder_minutes is not null and a.assigned_to is not null
    and not exists(select 1 from public.bm_punishment_completions c where c.punishment_id=a.id)
    and a.due_at-a.reminder_minutes*interval '1 minute'<=now() and a.due_at>now()-interval '1 day'
    and coalesce(p.in_app_notifications,true) and coalesce(p.reminder_notifications,true)
  on conflict(user_id,kind,item_type,item_id) do nothing;
end $$;
revoke all on function bm_private.tick() from public,anon,authenticated;
