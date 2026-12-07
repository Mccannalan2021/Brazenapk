# Archived migration drafts

These files are preserved for traceability but intentionally kept outside
`supabase/migrations` so Supabase CLI does not treat them as pending deploys.

- `20261204150000_brazen_open_ended_initiations.sql` duplicates the active
  database-ledger migration `20261205015047_brazen_open_ended_initiations.sql`.
- `20261204160000_brazen_initiation_deadline_alarms.sql` duplicates the
  active `20261205015353_brazen_initiation_deadline_alarms.sql`.
- `20261205120000_add_per_user_interface_mode.sql` duplicates the active
  `20261205021607_add_per_user_interface_mode.sql`.
- `20261205100000_brazen_user_supplied_penance_ideas.sql` is explicitly
  labelled development-only and must never be deployed to production.

The canonical migration versions recovered from the development ledger stay
in `supabase/migrations`. Do not move these archived files back into the
active migration folder without reviewing the migration ledger and target.
