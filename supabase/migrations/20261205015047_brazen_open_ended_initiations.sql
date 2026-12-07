alter table public.bm_initiations
  drop constraint if exists bm_initiations_item_type_check;
alter table public.bm_initiations
  add constraint bm_initiations_item_type_check
  check (item_type = any (array['task','demand','penance','reward','claim','custom']::text[]));
alter table public.bm_initiations
  add column if not exists item_details text not null default '',
  add column if not exists planned_at timestamptz;
alter table public.bm_initiations
  add constraint bm_initiations_item_details_length
  check (char_length(item_details) <= 2000);

create or replace function bm_private.initiate_label(item_type text)
returns text language sql immutable set search_path to ''
as $function$
  select case item_type
    when 'task' then 'Task'
    when 'demand' then 'Good Girl'
    when 'penance' then 'Penance'
    when 'reward' then 'Reward'
    when 'claim' then 'Claimed reward'
    when 'custom' then 'Personal invitation'
    else 'Invitation'
  end
$function$;

create or replace function public.bm_initiate_custom(details text, planned_at timestamptz default null)
returns public.bm_initiations
language plpgsql
security definer
set search_path to ''
as $function$
declare
  me uuid := auth.uid();
  rid uuid;
  my_role text;
  partner uuid;
  body_text text := btrim(coalesce(bm_initiate_custom.details, ''));
  planned timestamptz := bm_initiate_custom.planned_at;
  new_id uuid := gen_random_uuid();
  n public.bm_initiations;
begin
  if me is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  if char_length(body_text) < 1 or char_length(body_text) > 2000 then
    raise exception 'Write what you would like to suggest (up to 2,000 characters).' using errcode = '22023';
  end if;
  if planned is not null and planned < now() - interval '2 minutes' then
    raise exception 'Choose a time in the future.' using errcode = '22023';
  end if;
  if planned is not null and planned > now() + interval '90 days' then
    raise exception 'Choose a time within the next 90 days.' using errcode = '22023';
  end if;
  select m.relationship_id, m.role into rid, my_role
    from public.bm_members m where m.user_id = me;
  if rid is null or bm_private.role_in(rid) is null then
    raise exception 'Join your partner first' using errcode = '42501';
  end if;
  perform bm_private.lock_relationship(rid);
  partner := bm_private.partner_of(rid, me);
  if partner is null then raise exception 'Your partner has not joined yet' using errcode = '22023'; end if;
  if (select count(*) from public.bm_initiations x
      where x.author_id = me and x.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'That is a lot of invitations for one hour. Give it a little while.' using errcode = '22023';
  end if;
  insert into public.bm_initiations(
    id, relationship_id, author_id, author_role, item_type, item_id,
    item_title, item_details, planned_at
  ) values (
    new_id, rid, me, my_role, 'custom', new_id,
    left(body_text, 160), body_text, planned
  ) returning * into n;
  perform bm_private.notify_upsert(
    rid, partner, 'initiate', 'initiate', n.id,
    bm_private.title_of(rid, my_role) || ' sent you an invitation',
    left(body_text, 1200) || case when planned is null then '' else E'\n\nSuggested time: ' || to_char(planned at time zone 'UTC', 'Dy, DD Mon YYYY HH24:MI') || ' UTC' end
  );
  return n;
end
$function$;

revoke all on function public.bm_initiate_custom(text,timestamptz) from public, anon;
grant execute on function public.bm_initiate_custom(text,timestamptz) to authenticated;
