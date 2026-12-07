alter table public.bm_initiations
  add column if not exists alarm_requested boolean not null default false,
  add column if not exists deadline_notified_at timestamptz;

drop function if exists public.bm_initiate_custom(text,timestamptz);
create function public.bm_initiate_custom(
  details text,
  planned_at timestamptz default null,
  alarm_requested boolean default true
)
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
  wants_alarm boolean := coalesce(bm_initiate_custom.alarm_requested, false);
  new_id uuid := gen_random_uuid();
  n public.bm_initiations;
begin
  if me is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  if char_length(body_text) < 1 or char_length(body_text) > 2000 then
    raise exception 'Write what you would like to suggest (up to 2,000 characters).' using errcode = '22023';
  end if;
  if wants_alarm and planned is null then
    raise exception 'Add a suggested date and time before requesting an alarm.' using errcode = '22023';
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
    item_title, item_details, planned_at, alarm_requested
  ) values (
    new_id, rid, me, my_role, 'custom', new_id,
    left(body_text, 160), body_text, planned, wants_alarm
  ) returning * into n;
  perform bm_private.notify_upsert(
    rid, partner, 'initiate', 'initiate', n.id,
    bm_private.title_of(rid, my_role) || ' sent you an invitation',
    left(body_text, 1200) || case when planned is null then '' else E'\n\nSuggested time: ' || to_char(planned, 'Dy, DD Mon YYYY HH24:MI TZ') end
  );
  return n;
end
$function$;
revoke all on function public.bm_initiate_custom(text,timestamptz,boolean) from public, anon;
grant execute on function public.bm_initiate_custom(text,timestamptz,boolean) to authenticated;

create or replace function bm_private.initiation_deadline_nudges()
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  n public.bm_initiations;
  partner uuid;
begin
  for n in
    select * from public.bm_initiations x
    where x.item_type = 'custom'
      and x.alarm_requested
      and x.answer = 'yes'
      and x.deadline_notified_at is null
      and x.planned_at <= now()
      and x.planned_at > now() - interval '5 minutes'
    order by x.planned_at
    for update skip locked
  loop
    update public.bm_initiations set deadline_notified_at = now() where id = n.id;
    partner := bm_private.partner_of(n.relationship_id, n.author_id);
    perform bm_private.notify_upsert(
      n.relationship_id, n.author_id, 'initiate_deadline', 'initiate', n.id,
      'Your shared plan is due',
      left(n.item_details, 1000)
    );
    perform bm_private.notify_upsert(
      n.relationship_id, partner, 'initiate_deadline', 'initiate', n.id,
      'Your shared plan is due',
      left(n.item_details, 1000)
    );
  end loop;
end
$function$;

select cron.unschedule(jobid) from cron.job where jobname = 'bm-initiation-deadlines';
select cron.schedule('bm-initiation-deadlines', '* * * * *', 'select bm_private.initiation_deadline_nudges()');
