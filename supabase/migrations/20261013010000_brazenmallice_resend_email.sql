-- Partner email over Resend (task 5124b9e9ec). notify-partner now sends through Resend's HTTPS API instead of
-- SMTP; everything else (opt-out, one email per note, three attempts, rate limits, journal batching) is
-- unchanged. This only records Resend's email id with each delivered email so it can be traced in the
-- Resend dashboard.
-- Additive: two nullable columns. The two service-only finish RPCs gain an optional message_id argument
-- (default null), so the previous notify-partner build keeps working until the new one is deployed.
-- Rollback (new migration): recreate both finish functions with their previous three/two arguments and
-- drop the message_id columns (they only hold Resend ids).

alter table bm_private.email_deliveries add column message_id text check (char_length(message_id) <= 200);

alter table bm_private.journal_email_log add column message_id text check (char_length(message_id) <= 200);

drop function public.bm_email_finish(uuid, uuid, boolean);

-- Service role only. Completes the reservation made by bm_email_prepare.
create function public.bm_email_finish(note_id uuid, recipient_id uuid, sent boolean, message_id text default null)
returns void language sql security definer set search_path='' as $$
  update bm_private.email_deliveries e set status=case when sent then 'sent' else 'failed' end,
    sent_at=case when sent then now() end, updated_at=now(),
    message_id=case when sent then left(bm_email_finish.message_id, 200) end
  where e.note_id=bm_email_finish.note_id and e.recipient_id=bm_email_finish.recipient_id and e.status='sending'
$$;

drop function public.bm_email_journal_finish(uuid, boolean);

-- Service role only. Completes a reservation. Events that arrived while sending stay queued.
create function public.bm_email_journal_finish(recipient_id uuid, sent boolean, message_id text default null) returns void
language plpgsql security definer set search_path='' as $$
begin
  if sent then
    insert into bm_private.journal_email_log(recipient_id, message_id)
      values(bm_email_journal_finish.recipient_id, left(bm_email_journal_finish.message_id, 200));
    update bm_private.journal_email_state q set last_sent_at=now(), attempts=0,
      pending_since=case when q.last_event_at>q.sending_since then q.last_event_at end, sending_since=null
    where q.recipient_id=bm_email_journal_finish.recipient_id and q.sending_since is not null;
  else
    -- Three failed tries in a row: give up on this batch rather than retrying forever.
    update bm_private.journal_email_state q set sending_since=null, attempts=q.attempts+1,
      pending_since=case when q.attempts+1>=3 then null else q.pending_since end
    where q.recipient_id=bm_email_journal_finish.recipient_id and q.sending_since is not null;
    update bm_private.journal_email_state q set attempts=0
    where q.recipient_id=bm_email_journal_finish.recipient_id and q.pending_since is null;
  end if;
end $$;

revoke all on function public.bm_email_finish(uuid,uuid,boolean,text), public.bm_email_journal_finish(uuid,boolean,text)
  from public, anon, authenticated;

grant execute on function public.bm_email_finish(uuid,uuid,boolean,text), public.bm_email_journal_finish(uuid,boolean,text)
  to service_role;

notify pgrst, 'reload schema';
