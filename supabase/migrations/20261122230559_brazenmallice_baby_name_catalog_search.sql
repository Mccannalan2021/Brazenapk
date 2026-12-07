-- Baby-name discovery catalog, imported from Onomaverse Names Datasets v2026.10.
-- Attribution: Names data from Onomaverse (https://onomaverse.com/datasets), licensed CC BY 4.0.
-- The source contains country-level name frequency and gender records; counts are intentionally not imported.
-- The original CSV SHA-256 is 0cfcc75add9651bd33cb1894feb2e06277bd138f5b06cde79f1a251b180eb5bf; 53,699 source rows; 21492 unique names; 70047 origin/country tags.
-- Global catalog rows are discoverable only through the paged RPCs. Personal hearts, passes and crowns stay private.

-- Hide the large catalogue from direct table reads. RPCs below expose only paged facts, never votes.
drop policy if exists members_read on public.bm_baby_names;
create policy members_read on public.bm_baby_names for select to authenticated
  using ((relationship_id is null and seed_key not like 'catalog:%') or bm_private.role_in(relationship_id) is not null);

-- Discovery is paged and returns catalog facts only; it never returns either partner's votes or private notes.
create or replace function public.bm_baby_names_discover(
  gender_filter text default null,
  search_text text default null,
  origin_filter text default null,
  page_size integer default 30,
  page_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_variable
declare m record; g text; q text; origin_q text; lim integer; off integer;
begin
  select * into m from bm_private.baby_member();
  g := nullif(lower(btrim(coalesce(gender_filter, ''))), '');
  if g is not null and g not in ('girl','boy') then raise exception 'Pick Girl or Boy.' using errcode = '22023'; end if;
  q := nullif(left(btrim(coalesce(search_text, '')), 80), '');
  origin_q := nullif(left(btrim(coalesce(origin_filter, '')), 160), '');
  lim := greatest(1, least(coalesce(page_size, 30), 80));
  off := greatest(0, least(coalesce(page_offset, 0), 100000));
  return (
    with filtered as (
      select n.id, n.name, n.gender, n.origin, n.meaning
      from public.bm_baby_names n
      where n.relationship_id is null and exists (select 1 from public.bm_baby_name_catalog_origins tag where tag.name_id = n.id)
        and (g is null or n.gender = g)
        and (q is null or strpos(lower(n.name), lower(q)) > 0 or strpos(lower(n.origin), lower(q)) > 0
          or exists (select 1 from public.bm_baby_name_catalog_origins x where x.name_id = n.id and strpos(lower(x.label), lower(q)) > 0))
        and (origin_q is null or exists (select 1 from public.bm_baby_name_catalog_origins x
          where x.name_id = n.id and lower(x.label) = lower(origin_q)))
    ), page as (
      select * from filtered order by lower(name), gender, id offset off limit lim
    )
    select jsonb_build_object(
      'results', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'gender', p.gender, 'origin', p.origin, 'meaning', p.meaning,
        'origins', coalesce((select jsonb_agg(x.label order by x.kind, x.label) from public.bm_baby_name_catalog_origins x where x.name_id = p.id), '[]'::jsonb)
      ) order by lower(p.name), p.gender, p.id) from page p), '[]'::jsonb),
      'total', (select count(*) from filtered),
      'has_more', (select count(*) from filtered) > off + lim,
      'page_size', lim, 'page_offset', off
    )
  );
end $$;

create or replace function public.bm_baby_name_origin_filters(gender_filter text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_variable
declare m record; g text;
begin
  select * into m from bm_private.baby_member();
  g := nullif(lower(btrim(coalesce(gender_filter, ''))), '');
  if g is not null and g not in ('girl','boy') then raise exception 'Pick Girl or Boy.' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('label', f.label, 'kind', f.kind, 'count', f.name_count) order by lower(f.label), f.kind)
    from (
      select x.label, x.kind, count(distinct x.name_id) as name_count
      from public.bm_baby_name_catalog_origins x
      join public.bm_baby_names n on n.id = x.name_id
      where n.relationship_id is null and exists (select 1 from public.bm_baby_name_catalog_origins tag where tag.name_id = n.id) and (g is null or n.gender = g)
      group by x.label, x.kind
    ) f
  ), '[]'::jsonb);
end $$;

-- Keep catalog ideas out of the default board. Voted names and mutual matches still flow through its existing private-vote contract.
create or replace function public.bm_baby_names_board() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m record; me uuid := auth.uid(); sg boolean := false; sb boolean := false; items jsonb; d date;
begin
  select * into m from bm_private.baby_member();
  select p.suggest_girls, p.suggest_boys into sg, sb from public.bm_baby_name_prefs p where p.relationship_id = m.rid and p.user_id = me;
  sg := coalesce(sg, false); sb := coalesce(sb, false);
  select coalesce(jsonb_agg(bm_private.baby_name_json(n, v, mt, nt.cnt, nt.partner_note, false) order by
      (v.vote is not null),
      case when v.vote is null then (n.relationship_id is null) end,
      case when v.vote is null and n.relationship_id is not null then n.created_at end desc nulls last,
      case when v.vote is not null then v.updated_at end desc nulls last,
      md5(me::text || n.id::text)), '[]'::jsonb)
    into items
  from public.bm_baby_names n
  left join public.bm_baby_name_votes v on v.relationship_id = m.rid and v.name_id = n.id and v.user_id = me
  left join public.bm_baby_name_matches mt on mt.relationship_id = m.rid and mt.name_id = n.id and mt.matched_at is not null
  left join (select x.name_id, count(*) filter (where x.author_id = me or not x.is_private) cnt,
                    bool_or(x.author_id is distinct from me and not x.is_private) partner_note
               from public.bm_baby_name_notes x where x.relationship_id = m.rid group by x.name_id) nt on nt.name_id = n.id
  where n.relationship_id = m.rid
     or (n.relationship_id is null
         and not exists(select 1 from public.bm_baby_names c where c.relationship_id = m.rid and c.gender = n.gender and lower(c.name) = lower(n.name))
         and ((n.seed_key not like 'catalog:%' and ((n.gender = 'girl' and sg) or (n.gender = 'boy' and sb)))
              or v.name_id is not null or mt.name_id is not null or coalesce(nt.cnt, 0) > 0));
  d := bm_private.baby_due(m.rid);
  return jsonb_build_object(
    'my_role', m.my_role,
    'suggestions', jsonb_build_object('girls', sg, 'boys', sb),
    'due', bm_private.baby_due_facts(d),
    'counts', (select jsonb_build_object(
        'to_vote', count(*) filter (where i->>'mine' is null),
        'hearted', count(*) filter (where i->>'mine' = 'heart'),
        'passed', count(*) filter (where i->>'mine' = 'pass'),
        'matches', count(*) filter (where jsonb_typeof(i->'match') = 'object'),
        'girl_matches', count(*) filter (where jsonb_typeof(i->'match') = 'object' and i->>'gender' = 'girl'),
        'boy_matches', count(*) filter (where jsonb_typeof(i->'match') = 'object' and i->>'gender' = 'boy'),
        'added_by_me', count(*) filter (where i->>'added_by' = 'me'))
      from jsonb_array_elements(items) i),
    'decided', jsonb_build_object(
      'girl', (select jsonb_build_object('id', n.id, 'name', n.name) from public.bm_baby_name_matches x join public.bm_baby_names n on n.id = x.name_id
               where x.relationship_id = m.rid and x.matched_at is not null and x.decided_at is not null and n.gender = 'girl' limit 1),
      'boy', (select jsonb_build_object('id', n.id, 'name', n.name) from public.bm_baby_name_matches x join public.bm_baby_names n on n.id = x.name_id
              where x.relationship_id = m.rid and x.matched_at is not null and x.decided_at is not null and n.gender = 'boy' limit 1)),
    'names', items);
end $$;

revoke all on function public.bm_baby_names_discover(text,text,text,integer,integer), public.bm_baby_name_origin_filters(text) from public, anon;
grant execute on function public.bm_baby_names_discover(text,text,text,integer,integer), public.bm_baby_name_origin_filters(text) to authenticated;
notify pgrst, 'reload schema';
