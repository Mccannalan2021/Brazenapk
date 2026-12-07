-- Email alerts for every inbox notification, not just the journal. Any unread notification now queues the
-- recipient in the existing journal email queue (bm_private.journal_email_state), so the same rules apply:
-- one discreet email (no names, titles or content), then at most one follow-up per 15 minutes and 12 a day.
-- Exception: partner_alert (partner alerts and permission notes). The sender already chooses whether those
-- are emailed (notify-partner with email:true), so queueing them too would send a duplicate.
-- Opt-out is unchanged: bm_profiles.email_notifications (default on). Push already covers every
-- notification; new profiles now have push_notifications on by default (existing profiles keep their
-- current setting, and a phone still has to register a device before anything is pushed).
-- The cron sender now runs every minute; it only calls notify-partner when someone is due.
-- Additive. Rollback (new migration): recreate bm_journal_email_enqueue with the five journal kinds,
-- restore bm_email_journal_claim to use bm_private.journal_email_kinds(), set the push_notifications
-- default back to false and reschedule 'bm-journal-email' at '*/5 * * * *'.

create function bm_private.email_alert_kind(kind text) returns boolean language sql immutable set search_path='' as $$
  select kind is not null and kind <> 'partner_alert'
$$;

revoke all on function bm_private.email_alert_kind(text) from public, anon, authenticated;

drop trigger bm_journal_email_enqueue on public.bm_notifications;

create trigger bm_journal_email_enqueue after insert or update of created_at, read_at on public.bm_notifications
  for each row when (new.read_at is null and new.kind is distinct from 'partner_alert')
  execute function bm_private.journal_email_enqueue();

-- Same as before, except any unread email-able notification (not only journal ones) keeps the recipient due.
create or replace function public.bm_email_journal_claim(configured boolean, max_count integer default 10)
returns table(recipient_id uuid, email text) language plpgsql security definer set search_path='' as $$
declare s bm_private.journal_email_state; addr text;
begin
  insert into bm_private.settings(key,value) values('email',jsonb_build_object('enabled',coalesce(configured,false)))
    on conflict(key) do update set value=excluded.value,updated_at=now()
    where bm_private.settings.value is distinct from excluded.value;
  if not coalesce(configured,false) then return; end if;
  for s in
    select * from bm_private.journal_email_state q
    where q.pending_since is not null
      and (q.sending_since is null or q.sending_since<now()-interval '10 minutes')
      and (q.last_sent_at is null or q.last_sent_at<now()-interval '15 minutes')
    order by q.pending_since
    limit greatest(1,least(coalesce(max_count,10),25))
    for update skip locked
  loop
    if not bm_private.email_recipient_ok(s.recipient_id)
      or not exists(select 1 from public.bm_members m join public.bm_relationships r on r.id=m.relationship_id
                    where m.user_id=s.recipient_id and r.closed_at is null)
      or not exists(select 1 from public.bm_notifications n where n.user_id=s.recipient_id and n.read_at is null
                    and bm_private.email_alert_kind(n.kind)) then
      update bm_private.journal_email_state set pending_since=null, attempts=0 where journal_email_state.recipient_id=s.recipient_id;
      continue;
    end if;
    -- Never more than 12 alert emails a day per person; the rest wait for the window to roll.
    if (select count(*) from bm_private.journal_email_log l where l.recipient_id=s.recipient_id and l.sent_at>now()-interval '1 day')>=12 then
      continue;
    end if;
    select u.email into addr from auth.users u where u.id=s.recipient_id;
    update bm_private.journal_email_state set sending_since=now() where journal_email_state.recipient_id=s.recipient_id;
    recipient_id:=s.recipient_id; email:=addr;
    return next;
  end loop;
end $$;

revoke all on function public.bm_email_journal_claim(boolean,integer) from public, anon, authenticated;

grant execute on function public.bm_email_journal_claim(boolean,integer) to service_role;

alter table public.bm_profiles alter column push_notifications set default true;

select cron.schedule('bm-journal-email','* * * * *','select bm_private.journal_email_kick()');

notify pgrst, 'reload schema';
