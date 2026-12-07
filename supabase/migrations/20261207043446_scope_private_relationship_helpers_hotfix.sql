-- Production hotfix: prevent authenticated callers from probing arbitrary
-- relationship membership or engine version through exposed SECURITY DEFINER
-- helpers. Keep search_path empty and scope both helpers to auth.uid().
CREATE OR REPLACE FUNCTION bm_private.member_of(rid uuid, target uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.bm_members caller_membership
      WHERE caller_membership.relationship_id = rid
        AND caller_membership.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1
      FROM public.bm_members target_membership
      WHERE target_membership.relationship_id = rid
        AND target_membership.user_id = target
    )
$function$;

CREATE OR REPLACE FUNCTION bm_private.engine_of(rid uuid)
RETURNS smallint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT r.engine_version
  FROM public.bm_relationships r
  WHERE r.id = rid
    AND auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.bm_members m
      WHERE m.relationship_id = r.id
        AND m.user_id = auth.uid()
    )
$function$;
