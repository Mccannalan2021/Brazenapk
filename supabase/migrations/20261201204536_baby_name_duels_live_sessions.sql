create table public.bm_baby_name_duels (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references public.bm_relationships(id) on delete cascade,
  created_by uuid not null default auth.uid(),
  source_type text not null check (source_type in ('personal', 'shared')),
  gender text not null check (gender in ('girl', 'boy')),
  status text not null default 'active' check (status in ('active', 'completed', 'abandoned')),
  round_number integer not null default 1 check (round_number >= 1),
  candidate_count integer not null check (candidate_count between 2 and 64),
  candidate_ids uuid[] not null,
  pool jsonb not null check (jsonb_typeof(pool) = 'array'),
  champion jsonb,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index bm_baby_name_duels_relationship_recent_idx
  on public.bm_baby_name_duels (relationship_id, created_at desc);
create unique index bm_baby_name_duels_one_active_per_relationship_idx
  on public.bm_baby_name_duels (relationship_id)
  where status = 'active';

alter table public.bm_baby_name_duels enable row level security;
create policy bm_baby_name_duels_members_read
  on public.bm_baby_name_duels for select to authenticated
  using (bm_private.role_in(relationship_id) is not null);
revoke all on public.bm_baby_name_duels from public, anon, authenticated;
grant select on public.bm_baby_name_duels to authenticated;

create or replace function public.bm_baby_name_duel_start(
  p_source_type text,
  p_gender text,
  p_candidate_ids uuid[]
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  m record;
  active public.bm_baby_name_duels;
  duel public.bm_baby_name_duels;
  selected_count integer;
  selected_pool jsonb;
begin
  select * into m from bm_private.baby_member();
  if p_source_type is null or p_source_type not in ('personal', 'shared') then
    raise exception 'Choose your own list or your shared matches.' using errcode = '22023';
  end if;
  if p_gender is null or p_gender not in ('girl', 'boy') then
    raise exception 'Choose girl or boy names.' using errcode = '22023';
  end if;
  if p_candidate_ids is null or cardinality(p_candidate_ids) < 2 or cardinality(p_candidate_ids) > 64 then
    raise exception 'A duel needs between two and 64 names.' using errcode = '22023';
  end if;
  if cardinality(p_candidate_ids) <> (select count(distinct x) from unnest(p_candidate_ids) x) then
    raise exception 'Each name can only enter once.' using errcode = '22023';
  end if;

  perform bm_private.lock_relationship(m.rid);
  update public.bm_baby_name_duels
    set status = 'abandoned', updated_at = now(), version = version + 1
    where relationship_id = m.rid and status = 'active'
      and updated_at < now() - interval '7 days';

  select * into active from public.bm_baby_name_duels
    where relationship_id = m.rid and status = 'active'
    for update;
  if found then
    return to_jsonb(active);
  end if;

  select count(*),
         coalesce(jsonb_agg(c.snapshot order by random()), '[]'::jsonb)
    into selected_count, selected_pool
  from (
    select jsonb_build_object(
      'id', n.id::text,
      'name', n.name,
      'gender', n.gender,
      'origin', n.origin,
      'meaning', n.meaning
    ) as snapshot
    from public.bm_baby_names n
    where n.id = any(p_candidate_ids)
      and n.gender = p_gender
      and (
        (p_source_type = 'shared' and exists (
          select 1 from public.bm_baby_name_matches x
          where x.relationship_id = m.rid and x.name_id = n.id and x.matched_at is not null
        ))
        or
        (p_source_type = 'personal' and exists (
          select 1 from public.bm_baby_name_votes v
          where v.relationship_id = m.rid and v.name_id = n.id
            and v.user_id = auth.uid() and v.vote = 'heart'
        ))
      )
  ) c;

  if selected_count <> cardinality(p_candidate_ids) then
    raise exception 'Some names left this list. Refresh it and choose again.' using errcode = '22023';
  end if;

  insert into public.bm_baby_name_duels (
    relationship_id, created_by, source_type, gender, candidate_count, candidate_ids, pool
  ) values (
    m.rid, auth.uid(), p_source_type, p_gender, selected_count, p_candidate_ids, selected_pool
  ) returning * into duel;

  return to_jsonb(duel);
end
$function$;

create or replace function public.bm_baby_name_duel_choose(
  p_duel_id uuid,
  p_round_number integer,
  p_name_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  m record;
  duel public.bm_baby_name_duels;
  winner jsonb;
  remaining jsonb;
  next_pool jsonb;
begin
  select * into m from bm_private.baby_member();
  perform bm_private.lock_relationship(m.rid);
  select * into duel from public.bm_baby_name_duels
    where id = p_duel_id and relationship_id = m.rid
    for update;
  if not found then
    raise exception 'That duel is no longer here.' using errcode = 'P0002';
  end if;
  if duel.status <> 'active' or p_round_number <> duel.round_number then
    return to_jsonb(duel);
  end if;
  if p_name_id is null or (
    duel.pool -> 0 ->> 'id' is distinct from p_name_id::text
    and duel.pool -> 1 ->> 'id' is distinct from p_name_id::text
  ) then
    raise exception 'Pick one of the two names in this round.' using errcode = '22023';
  end if;

  if duel.pool -> 0 ->> 'id' = p_name_id::text then
    winner := duel.pool -> 0;
  else
    winner := duel.pool -> 1;
  end if;
  select coalesce(jsonb_agg(x.value order by x.ordinality), '[]'::jsonb)
    into remaining
  from jsonb_array_elements(duel.pool) with ordinality as x(value, ordinality)
  where x.ordinality > 2;
  next_pool := remaining || jsonb_build_array(winner);

  if jsonb_array_length(next_pool) = 1 then
    update public.bm_baby_name_duels
      set status = 'completed', pool = '[]'::jsonb, champion = winner,
          updated_at = now(), version = version + 1
      where id = duel.id
      returning * into duel;
  else
    update public.bm_baby_name_duels
      set pool = next_pool, round_number = round_number + 1,
          updated_at = now(), version = version + 1
      where id = duel.id
      returning * into duel;
  end if;

  return to_jsonb(duel);
end
$function$;

create or replace function public.bm_baby_name_duel_abandon(p_duel_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  m record;
  duel public.bm_baby_name_duels;
begin
  select * into m from bm_private.baby_member();
  perform bm_private.lock_relationship(m.rid);
  update public.bm_baby_name_duels
    set status = 'abandoned', updated_at = now(), version = version + 1
    where id = p_duel_id and relationship_id = m.rid and status = 'active'
    returning * into duel;
  if not found then
    select * into duel from public.bm_baby_name_duels
      where id = p_duel_id and relationship_id = m.rid;
  end if;
  if not found then
    raise exception 'That duel is no longer here.' using errcode = 'P0002';
  end if;
  return to_jsonb(duel);
end
$function$;

revoke all on function public.bm_baby_name_duel_start(text, text, uuid[]) from public, anon, authenticated;
revoke all on function public.bm_baby_name_duel_choose(uuid, integer, uuid) from public, anon, authenticated;
revoke all on function public.bm_baby_name_duel_abandon(uuid) from public, anon, authenticated;
grant execute on function public.bm_baby_name_duel_start(text, text, uuid[]) to authenticated;
grant execute on function public.bm_baby_name_duel_choose(uuid, integer, uuid) to authenticated;
grant execute on function public.bm_baby_name_duel_abandon(uuid) to authenticated;

do $publication$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'bm_baby_name_duels'
  ) then
    alter publication supabase_realtime add table public.bm_baby_name_duels;
  end if;
end
$publication$;
