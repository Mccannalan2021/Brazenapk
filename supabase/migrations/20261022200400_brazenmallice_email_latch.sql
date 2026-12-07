-- Email could switch itself off for good. bm_private.settings 'email' ("email works") is set only when notify-partner
-- runs: by the cron's journal flush, or by an alert relay that asks for an email. While it is off, the cron never calls
-- notify-partner (journal_email_kick returned early) and the app hides the email option (so relays never ask), so one
-- run without RESEND_API_KEY switched email off until someone intervened. Seen 2026-10-22: off since 2026-10-21 00:01.
-- Now, while it is off and people are waiting, the cron asks notify-partner to check again every 15 minutes. The first
-- check with the secret present switches email back on and sends what is waiting (15-minute batching and the daily cap
-- still apply). With email on, nothing changes.
-- Rollback (new migration): re-create bm_private.journal_email_kick from 20261017130000.

create or replace function bm_private.journal_email_kick() returns void
language plpgsql security definer set search_path = '' as $$
declare url text := (select value->>'url' from bm_private.settings where key = 'journal_email_endpoint');
begin
  if url is null then return; end if;
  -- Off: re-check at most every 15 minutes (the cron runs every minute), so a restored secret is noticed.
  if not bm_private.email_enabled() and extract(minute from now())::int % 15 <> 0 then return; end if;
  if not exists(select 1 from bm_private.journal_email_state q where q.pending_since is not null
                and (q.sending_since is null or q.sending_since < now() - interval '10 minutes')
                and (q.last_sent_at is null or q.last_sent_at < now() - interval '15 minutes')
                and (select count(*) from bm_private.journal_email_log l
                     where l.recipient_id = q.recipient_id and l.sent_at > now() - interval '1 day') < 12) then return; end if;
  perform net.http_post(url := url,
    body := jsonb_build_object('flush', 'journal', 'token', (select value->>'token' from bm_private.settings where key = 'journal_email_token')),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 60000);
end $$;

revoke all on function bm_private.journal_email_kick() from public, anon, authenticated;
