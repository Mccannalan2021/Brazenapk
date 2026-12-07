-- Opens the bm_private tables to signed-in users for reading their own rows, through read-only
-- public.bm_my_* views (bm_private is not an API schema). Views are security_invoker, so the RLS
-- policies below decide what each caller sees. anon gets nothing. Writes stay with the backend
-- functions: no insert/update/delete is granted. settings exposes only the non-secret keys; the
-- push_flush_token and journal_email_token shared secrets stay hidden from every client.
-- Additive, no data changes. Rollback (new migration): drop the public.bm_my_* views, drop the
-- "own rows" policies, and revoke select on the bm_private tables from authenticated.

grant select on bm_private.push_tokens, bm_private.push_tickets, bm_private.push_outbox, bm_private.push_log,
  bm_private.email_deliveries, bm_private.journal_email_state, bm_private.journal_email_log, bm_private.settings
  to authenticated;

create policy "own rows" on bm_private.push_tokens for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own rows" on bm_private.push_tickets for select to authenticated
  using (token in (select t.token from bm_private.push_tokens t where t.user_id = (select auth.uid())));
create policy "own rows" on bm_private.push_outbox for select to authenticated
  using (recipient_id = (select auth.uid()));
create policy "own rows" on bm_private.push_log for select to authenticated
  using (recipient_id = (select auth.uid()));
create policy "own rows" on bm_private.email_deliveries for select to authenticated
  using (recipient_id = (select auth.uid()));
create policy "own rows" on bm_private.journal_email_state for select to authenticated
  using (recipient_id = (select auth.uid()));
create policy "own rows" on bm_private.journal_email_log for select to authenticated
  using (recipient_id = (select auth.uid()));
create policy "public keys" on bm_private.settings for select to authenticated
  using (key in ('email', 'push_endpoint', 'journal_email_endpoint'));

create view public.bm_my_push_tokens with (security_invoker = true) as select * from bm_private.push_tokens;
create view public.bm_my_push_tickets with (security_invoker = true) as select * from bm_private.push_tickets;
create view public.bm_my_push_outbox with (security_invoker = true) as select * from bm_private.push_outbox;
create view public.bm_my_push_log with (security_invoker = true) as select * from bm_private.push_log;
create view public.bm_my_email_deliveries with (security_invoker = true) as select * from bm_private.email_deliveries;
create view public.bm_my_journal_email_state with (security_invoker = true) as select * from bm_private.journal_email_state;
create view public.bm_my_journal_email_log with (security_invoker = true) as select * from bm_private.journal_email_log;
create view public.bm_my_settings with (security_invoker = true) as select * from bm_private.settings;

revoke all on public.bm_my_push_tokens, public.bm_my_push_tickets, public.bm_my_push_outbox, public.bm_my_push_log,
  public.bm_my_email_deliveries, public.bm_my_journal_email_state, public.bm_my_journal_email_log, public.bm_my_settings
  from public, anon, authenticated;
grant select on public.bm_my_push_tokens, public.bm_my_push_tickets, public.bm_my_push_outbox, public.bm_my_push_log,
  public.bm_my_email_deliveries, public.bm_my_journal_email_state, public.bm_my_journal_email_log, public.bm_my_settings
  to authenticated;
