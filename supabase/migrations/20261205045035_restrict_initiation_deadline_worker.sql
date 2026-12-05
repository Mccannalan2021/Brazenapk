-- Keep the initiation deadline worker private to the database scheduler.
-- The function is owned by postgres and the pg_cron job runs as postgres.
-- Guard the expected active job/owner before changing privileges so a future
-- scheduler configuration change fails closed instead of silently breaking reminders.
do $$
declare
  worker_owner name;
begin
  select j.username into worker_owner
  from cron.job j
  where j.jobname = 'bm-initiation-deadlines'
    and j.active
    and j.command ilike '%bm_private.initiation_deadline_nudges%';

  if worker_owner is distinct from 'postgres' then
    raise exception 'Expected active bm-initiation-deadlines cron job owned by postgres; found %', worker_owner;
  end if;
end
$$;

revoke execute on function bm_private.initiation_deadline_nudges()
  from public, anon, authenticated;

grant execute on function bm_private.initiation_deadline_nudges()
  to postgres;
