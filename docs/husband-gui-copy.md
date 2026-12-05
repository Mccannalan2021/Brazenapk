# Shared Home and Preferences wording

The husband opens Preferences → Editor menu → Edit mode. The edit bar lists exactly five headings: Preferences, Interface, In the moment, Set the mood, and After dark. Apply text keeps a draft on that device; Save shares the current snapshot with the active partner when their app next loads it. Discard unsaved changes restores the saved snapshot, and a failed save or discard keeps the local draft. Sign-in, actions, navigation labels, safety controls, and account settings are not editable.

Setup: validate `supabase/gui-copy-setup.sql` against an isolated preview Supabase project first. It creates a new table with both partners able to read only the active relationship’s husband-owned row, only the husband able to write it, and no anonymous reads. Do not publish the client before the table is installed in preview. This SQL is not applied by the PR.

Release checks: verify a husband can edit, save, and discard; verify that the partner sees saved, not draft, wording after reloading. Verify that a wife, an unrelated account, and a closed relationship cannot write the snapshot, and that sign-out or changing accounts clears the active wording. Test both layouts on Android and verify that setup and safety screens are unchanged.
