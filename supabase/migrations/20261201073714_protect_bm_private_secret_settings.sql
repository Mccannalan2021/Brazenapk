drop policy if exists authenticated_read_all on bm_private.settings;
revoke select on table bm_private.settings from authenticated;
