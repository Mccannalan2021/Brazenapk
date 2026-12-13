-- Catalog metadata only; no personal records, secrets, grants or changes.
BEGIN TRANSACTION READ ONLY;
SELECT count(*) AS public_tables,
       count(*) FILTER (WHERE NOT c.relrowsecurity) AS without_rls
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p');
SELECT n.nspname, p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid) AS signature,
       pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig,ARRAY[]::text[])) cfg WHERE cfg LIKE 'search_path=%') AS explicit_search_path
FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname IN ('public','bm_private') AND p.prosecdef
ORDER BY n.nspname,p.proname,signature;
SELECT c.relname AS table_name,k.conname,
       pg_catalog.pg_get_constraintdef(k.oid) AS definition,
       EXISTS(SELECT 1 FROM pg_catalog.pg_index i WHERE i.indrelid=c.oid AND i.indisvalid AND i.indpred IS NULL AND i.indkey[0]=k.conkey[1]) AS covering_first_column
FROM pg_catalog.pg_constraint k JOIN pg_catalog.pg_class c ON c.oid=k.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND k.contype='f' AND array_length(k.conkey,1)=1
ORDER BY c.relname,k.conname;
SELECT table_schema,table_name,column_name,is_nullable,data_type
FROM information_schema.columns WHERE table_schema='bm_backup' AND table_name='snapshot_rows'
ORDER BY ordinal_position;
COMMIT;
