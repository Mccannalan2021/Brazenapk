-- A failed account deletion dissolved the couple (Backend task 482f51c776, second half).
-- delete-account closes the relationship first, as the person, which revokes both partners' access and sessions; then
-- Auth deletes the account. When Auth refused (for example a guard refusing the cleanup of the person's rows, fixed in
-- 20261022200200), the couple was already dissolved and the account stayed.
-- delete-account now asks bm_account_deletable(target) first. It rehearses exactly what delete-account and Auth do
-- (leave the relationship as the person, then delete the account with no user claim) inside a block that always ends
-- by raising, so every change is rolled back, and it reports whether the rehearsal worked. If not, delete-account stops
-- before touching anything.
--   - Authorization boundary: service_role only. delete-account calls it with the service key, for the caller it has
--     already verified. It can't delete or change anything: even a successful rehearsal is rolled back.
--   - The request's own JWT settings are changed only inside the rolled-back block, so they come back afterwards.
--   - Storage objects have no foreign key to auth.users, so they don't affect the rehearsal; delete-account still
--     removes them before the real deletion.
-- Rollback (new migration): redeploy delete-account v4, then drop function public.bm_account_deletable(uuid).

create function public.bm_account_deletable(target uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare code text; msg text;
begin
  if target is null or not exists(select 1 from auth.users u where u.id = target) then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', target, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', target::text, true);
    perform public.bm_leave_relationship();
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    delete from auth.users u where u.id = target;
    raise exception 'rehearsal complete' using errcode = 'BMOK1';
  exception when others then
    get stacked diagnostics code = returned_sqlstate, msg = message_text;
  end;
  if code = 'BMOK1' then return jsonb_build_object('ok', true); end if;
  return jsonb_build_object('ok', false, 'code', code, 'reason', left(msg, 300));
end $$;

revoke all on function public.bm_account_deletable(uuid) from public, anon, authenticated;

grant execute on function public.bm_account_deletable(uuid) to service_role;

comment on function public.bm_account_deletable(uuid) is
  'Service only. Rehearses delete-account for one person (leave, then delete the account) and always rolls back. Returns {ok} or {ok:false, code, reason}.';

notify pgrst, 'reload schema';
