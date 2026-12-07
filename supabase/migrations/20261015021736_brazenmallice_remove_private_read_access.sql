drop view if exists public.bm_my_push_tokens, public.bm_my_push_tickets, public.bm_my_push_outbox, public.bm_my_push_log, public.bm_my_email_deliveries, public.bm_my_journal_email_state, public.bm_my_journal_email_log, public.bm_my_settings;

drop policy if exists "own rows" on bm_private.push_tokens;

drop policy if exists "own rows" on bm_private.push_tickets;

drop policy if exists "own rows" on bm_private.push_outbox;

drop policy if exists "own rows" on bm_private.push_log;

drop policy if exists "own rows" on bm_private.email_deliveries;

drop policy if exists "own rows" on bm_private.journal_email_state;

drop policy if exists "own rows" on bm_private.journal_email_log;

drop policy if exists "public keys" on bm_private.settings;

revoke select on bm_private.push_tokens, bm_private.push_tickets, bm_private.push_outbox, bm_private.push_log, bm_private.email_deliveries, bm_private.journal_email_state, bm_private.journal_email_log, bm_private.settings from authenticated;
