CREATE FUNCTION public.bm_baby_names_discover(
  gender_filter text,
  search_text text,
  origin_filter text,
  country_filter text,
  page_size integer,
  page_offset integer
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
#variable_conflict use_variable
DECLARE
  member_context record;
  selected_gender text;
  search_query text;
  selected_origin text;
  selected_country text;
  result_limit integer;
  result_offset integer;
BEGIN
  SELECT * INTO member_context FROM bm_private.baby_member();

  selected_gender := nullif(lower(btrim(coalesce(gender_filter, ''))), '');
  IF selected_gender IS NOT NULL AND selected_gender NOT IN ('girl', 'boy') THEN
    RAISE EXCEPTION 'Pick Girl or Boy.' USING errcode = '22023';
  END IF;

  search_query := nullif(left(btrim(coalesce(search_text, '')), 80), '');
  selected_origin := nullif(left(btrim(coalesce(origin_filter, '')), 160), '');
  selected_country := nullif(left(btrim(coalesce(country_filter, '')), 160), '');
  result_limit := greatest(1, least(coalesce(page_size, 30), 80));
  result_offset := greatest(0, least(coalesce(page_offset, 0), 100000));

  RETURN (
    WITH filtered AS (
      SELECT name_row.id, name_row.name, name_row.gender, name_row.origin, name_row.meaning
      FROM public.bm_baby_names AS name_row
      WHERE name_row.relationship_id IS NULL
        AND EXISTS (
          SELECT 1
          FROM public.bm_baby_name_catalog_origins AS catalog_tag
          WHERE catalog_tag.name_id = name_row.id
        )
        AND (selected_gender IS NULL OR name_row.gender = selected_gender)
        AND (
          search_query IS NULL
          OR strpos(lower(name_row.name), lower(search_query)) > 0
          OR strpos(lower(name_row.origin), lower(search_query)) > 0
          OR EXISTS (
            SELECT 1
            FROM public.bm_baby_name_catalog_origins AS search_tag
            WHERE search_tag.name_id = name_row.id
              AND strpos(lower(search_tag.label), lower(search_query)) > 0
          )
        )
        AND (
          selected_origin IS NULL
          OR EXISTS (
            SELECT 1
            FROM public.bm_baby_name_catalog_origins AS origin_tag
            WHERE origin_tag.name_id = name_row.id
              AND origin_tag.kind = 'origin'
              AND lower(origin_tag.label) = lower(selected_origin)
          )
        )
        AND (
          selected_country IS NULL
          OR EXISTS (
            SELECT 1
            FROM public.bm_baby_name_catalog_origins AS country_tag
            WHERE country_tag.name_id = name_row.id
              AND country_tag.kind = 'country'
              AND lower(country_tag.label) = lower(selected_country)
          )
        )
    ),
    page AS (
      SELECT *
      FROM filtered
      ORDER BY lower(name), gender, id
      OFFSET result_offset
      LIMIT result_limit
    )
    SELECT jsonb_build_object(
      'results',
      coalesce(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', page_row.id,
              'name', page_row.name,
              'gender', page_row.gender,
              'origin', page_row.origin,
              'meaning', page_row.meaning,
              'origins',
              coalesce(
                (
                  SELECT jsonb_agg(origin_row.label ORDER BY origin_row.kind, origin_row.label)
                  FROM public.bm_baby_name_catalog_origins AS origin_row
                  WHERE origin_row.name_id = page_row.id
                ),
                '[]'::jsonb
              )
            )
            ORDER BY lower(page_row.name), page_row.gender, page_row.id
          )
          FROM page AS page_row
        ),
        '[]'::jsonb
      ),
      'total', (SELECT count(*) FROM filtered),
      'has_more', (SELECT count(*) FROM filtered) > result_offset + result_limit,
      'page_size', result_limit,
      'page_offset', result_offset
    )
  );
END
$function$;

ALTER FUNCTION public.bm_baby_names_discover(text, text, text, text, integer, integer)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.bm_baby_names_discover(text, text, text, text, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bm_baby_names_discover(text, text, text, text, integer, integer)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
