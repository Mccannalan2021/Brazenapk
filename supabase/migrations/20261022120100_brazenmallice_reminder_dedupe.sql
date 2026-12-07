-- Rebuild Part A Phase 3: one reminder per couple + person + title + day-part.
-- Live data had the same reminder twice for one person ("Clear my inbox" at 09:00 and untimed, both locked), so a
-- tick on each paid twice and the 6 PM / 11 PM nudges counted it twice. This migration:
--   1) defines the day-part of a reminder from its time: '' = any time, <12:00 morning, <17:00 afternoon,
--      <21:00 evening, otherwise night. "Any time" clashes with every part.
--   2) refuses (22023, readable message) to save a NEW reminder, or to change a reminder's title/time/repeat/date or
--      re-activate it, when the same person already has an active reminder with the same title (case and spacing
--      ignored), a clashing day-part and at least one day in common. Ticking, archiving and her lock are unaffected,
--      so existing duplicates keep working until the app merges them.
--   3) pays a tick only when no clashing twin of that reminder has already been paid for the same day (the ledger
--      key stays 'reminder:<id>:<day>', so earlier payouts and idempotency are unchanged).
--   4) counts a clashing pair once in the evening nudges, and not at all when either twin was ticked today.
-- Existing rows are not modified and no payout is removed. Rollback (new migration): drop trigger
-- bm_reminder_dedupe and restore bm_private.reminder_award / bm_private.reminders_open from 20261015034246.

create function bm_private.reminder_day_part(t text) returns text language sql immutable set search_path = '' as $$
  select case
    when t is null or t !~ '^([01]\d|2[0-3]):[0-5]\d$' then 'any'
    when left(t, 2)::int < 12 then 'morning'
    when left(t, 2)::int < 17 then 'afternoon'
    when left(t, 2)::int < 21 then 'evening'
    else 'night' end
$$;

create function bm_private.reminder_title_key(t text) returns text language sql immutable set search_path = '' as $$
  select lower(regexp_replace(btrim(coalesce(t, '')), '\s+', ' ', 'g'))
$$;

-- True when two reminders of one person are the same thing: same title, clashing day-part.
create function bm_private.reminder_same(a jsonb, b jsonb) returns boolean language sql immutable set search_path = '' as $$
  select bm_private.reminder_title_key(a->>'title') = bm_private.reminder_title_key(b->>'title')
    and bm_private.reminder_title_key(a->>'title') <> ''
    and (bm_private.reminder_day_part(a->>'time') = 'any' or bm_private.reminder_day_part(b->>'time') = 'any'
         or bm_private.reminder_day_part(a->>'time') = bm_private.reminder_day_part(b->>'time'))
$$;

-- True when both are active and scheduled on at least one common day (checked over a week from the later start,
-- plus each one-off date, which covers every repeat rule).
create function bm_private.reminder_overlap(a jsonb, b jsonb) returns boolean language sql stable set search_path = '' as $$
  with starts as (
    select greatest(coalesce(bm_private.valid_day(a->>'date'), current_date), coalesce(bm_private.valid_day(b->>'date'), current_date),
                    current_date - 1) as s
  ), days as (
    select (s + n)::date as d from starts, generate_series(0, 7) n
    union select bm_private.valid_day(a->>'date') union select bm_private.valid_day(b->>'date')
  )
  select exists(select 1 from days where d is not null and d >= current_date - 1
    and bm_private.reminder_on(a, d) and bm_private.reminder_on(b, d))
$$;

-- 2) The guard.
create function bm_private.reminder_dedupe() returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := bm_private.note_json(new.body); o jsonb; twin text;
begin
  if j is null or j->>'type' <> 'daily-reminder' or new.author_id is null then return new; end if;
  if coalesce(j->>'status', 'active') <> 'active' then return new; end if;
  if tg_op = 'UPDATE' then
    o := bm_private.note_json(old.body);
    if o is not null and o->>'type' = 'daily-reminder' and coalesce(o->>'status', 'active') = 'active'
       and (o->'title', o->'time', o->'repeat', o->'date') is not distinct from (j->'title', j->'time', j->'repeat', j->'date') then
      return new;
    end if;
  end if;
  select x.data->>'title' into twin from (
    select n.id, bm_private.note_json(n.body) as data from public.bm_notes n
    where n.relationship_id = new.relationship_id and n.author_id = new.author_id and n.id <> new.id
      and n.body like '{%"daily-reminder"%'
  ) x
  where x.data->>'type' = 'daily-reminder' and coalesce(x.data->>'status', 'active') = 'active'
    and bm_private.reminder_same(x.data, j) and bm_private.reminder_overlap(x.data, j)
  limit 1;
  if twin is not null then
    raise exception 'You already have “%” for that time of day. Change that one instead.', left(twin, 80)
      using errcode = '22023';
  end if;
  return new;
end $$;

create trigger bm_reminder_dedupe before insert or update on public.bm_notes
  for each row when (new.body like '{%"daily-reminder"%') execute function bm_private.reminder_dedupe();

-- 3) Pay once per day across clashing twins (otherwise unchanged from 20261015034246).
create or replace function bm_private.reminder_award() returns trigger language plpgsql security definer set search_path='' as $$
declare j jsonb := bm_private.note_json(new.body); o jsonb := bm_private.note_json(old.body); a jsonb;
  wife uuid; husband uuid; d text; pts integer; today date; from_day date;
begin
  if j is null or j->>'type' <> 'daily-reminder' then return null; end if;
  wife := bm_private.member_with_role(new.relationship_id,'wife');
  if wife is null or new.author_id is distinct from wife then return null; end if;
  a := bm_private.reminder_approval(new.relationship_id, new.id);
  if not bm_private.reminder_locked(j, a) then return null; end if;
  pts := case when jsonb_typeof(a->'points')='number' then least(500, greatest(0, floor((a->>'points')::numeric)::integer)) else 0 end;
  if pts <= 0 then return null; end if;
  husband := bm_private.member_with_role(new.relationship_id,'husband');
  today := (now() at time zone bm_private.member_tz(new.relationship_id, wife))::date;
  from_day := greatest(coalesce(bm_private.valid_day(a->>'approved_on'), today - 7), today - 7);
  for d in
    select jsonb_array_elements_text(case when jsonb_typeof(j->'done')='array' then j->'done' else '[]'::jsonb end)
    except
    select jsonb_array_elements_text(case when jsonb_typeof(o->'done')='array' then o->'done' else '[]'::jsonb end)
  loop
    continue when bm_private.valid_day(d) is null or d::date < from_day or d::date > today + 1;
    -- A clashing twin already paid this day: the same reminder never pays twice.
    continue when exists(
      select 1 from public.bm_notes n join public.bm_points_ledger l
        on l.relationship_id = n.relationship_id and l.idempotency_key = 'reminder:' || n.id || ':' || d
      where n.relationship_id = new.relationship_id and n.author_id = wife and n.id <> new.id
        and n.body like '{%"daily-reminder"%' and bm_private.reminder_same(bm_private.note_json(n.body), j));
    insert into public.bm_points_ledger(relationship_id,user_id,amount,reason,note,idempotency_key,authorized_by,source_ref)
    values (new.relationship_id, wife, pts, 'bonus', left('Daily reminder: ' || coalesce(j->>'title',''),300),
            'reminder:' || new.id || ':' || d, husband, new.id)
    on conflict (relationship_id, idempotency_key) where idempotency_key is not null do nothing;
  end loop;
  return null;
end $$;

-- 4) Nudges count a clashing pair once, and not at all once either twin is ticked today.
create or replace function bm_private.reminders_open(rid uuid, wife uuid, d date) returns integer language sql stable security definer set search_path='' as $$
  with mine as (
    select n.id, n.created_at, bm_private.note_json(n.body) j from public.bm_notes n
    where n.relationship_id=rid and n.author_id=wife and n.body like '{%"daily-reminder"%'
  ), due as (
    select * from mine x where x.j->>'type'='daily-reminder' and bm_private.reminder_on(x.j,d)
      and bm_private.reminder_locked(x.j, bm_private.reminder_approval(rid, x.id))
  )
  select count(*)::integer from due x
  where not coalesce(x.j->'done' ? d::text, false)
    and not exists(select 1 from due y where y.id <> x.id and bm_private.reminder_same(x.j, y.j)
                   and (coalesce(y.j->'done' ? d::text, false) or (y.created_at, y.id) < (x.created_at, x.id)))
$$;

revoke all on function bm_private.reminder_day_part(text), bm_private.reminder_title_key(text),
  bm_private.reminder_same(jsonb, jsonb), bm_private.reminder_overlap(jsonb, jsonb), bm_private.reminder_dedupe(),
  bm_private.reminder_award(), bm_private.reminders_open(uuid, uuid, date) from public, anon, authenticated;
