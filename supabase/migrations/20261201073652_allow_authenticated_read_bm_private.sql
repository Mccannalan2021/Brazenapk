grant usage on schema bm_private to authenticated;
grant select on all tables in schema bm_private to authenticated;

do $$
declare r record;
begin
  for r in
    select schemaname, tablename
    from pg_tables
    where schemaname = 'bm_private'
  loop
    execute format('alter table %I.%I enable row level security', r.schemaname, r.tablename);
    execute format('drop policy if exists authenticated_read_all on %I.%I', r.schemaname, r.tablename);
    execute format('create policy authenticated_read_all on %I.%I for select to authenticated using (true)', r.schemaname, r.tablename);
  end loop;
end
$$;

alter default privileges in schema bm_private grant select on tables to authenticated;
