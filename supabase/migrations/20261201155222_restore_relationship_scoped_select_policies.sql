do $$
declare
  p record;
begin
  for p in
    select schemaname, tablename
    from pg_policies
    where policyname = 'authenticated_read_all'
      and schemaname in ('public', 'bm_private')
  loop
    execute format('drop policy if exists %I on %I.%I', 'authenticated_read_all', p.schemaname, p.tablename);
  end loop;
end
$$;

create policy signed_in_read
  on public.bm_baby_name_catalog_origins
  for select
  to authenticated
  using (true);
