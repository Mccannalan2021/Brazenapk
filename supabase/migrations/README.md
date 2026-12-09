# Database migration history

The `App` branch is the application source of truth. Migration version numbers are immutable identifiers; do not rename, collapse, or reorder files even when two versions have similar names.

## Recovery status (2026-12-07)

- 106 historical SQL migration sources were restored from the development database's `supabase_migrations.schema_migrations.statements` records. Together with the files already tracked, the active directory now contains all 125 versions in the development migration ledger.
- Five historical versions had empty `statements` arrays in the database. Their original SQL was not recoverable from the available repository branches. The matching files are documented placeholders so existing development/production migration ledgers can be reconciled without inventing SQL.
- These five placeholders are not a complete bootstrap path for a new database. A reviewed schema baseline is still required before using this repository to provision a fresh Supabase project.
- Four additional production hardening migrations were applied directly to production and their source is tracked in this directory. They are not yet recorded in the development migration ledger; the active directory therefore has 129 files total (125 development versions plus four production-only hotfixes).
- Four duplicate or development-only drafts were moved to `supabase/migration_archive/` so they cannot be accidentally treated as pending migrations.
- Production is still missing 38 migration versions that exist in development. The exact version inventory is recorded in `manifest.json`. The recovered SQL makes a controlled reconciliation possible, but does not authorize a blind production push.

## Production-specific blockers

The manifest records four migrations requiring special handling before production catch-up:

- `20261201073544_allow_authenticated_read_all_public_tables` and `20261201073652_allow_authenticated_read_bm_private` create broad authenticated read policies. Do not execute them unreviewed; preserve the final relationship-scoped policies and least-privilege grants instead.
- `20261205212407_couple_experience_voice_and_deadline_controls` explicitly says it was applied to the confirmed BrazenMalice BE App backend and must not be applied to other Supabase projects without project-specific review.
- `20261206210231_bm_partner_attention_ring` requires the compatible `send-push` Edge Function first. The inspected production worker does not yet support `attention_alert_id`.
- `20261207051110_harden_public_security_definer_search_paths` must run only after the preceding migrations create its nine target functions; it has been applied to development but not production.

Production Android builds and production OTA are gated by `PRODUCTION_BACKEND_RELEASE_READY=true`. Keep that secret unset until the project target, migration plan, Edge Function dependencies, and release acceptance tests are verified.

The manifest lists newly authored migrations under `pending_development_migrations` until they appear in the hosted development ledger.

## Safe migration procedure

1. Compare exact version IDs in the repository, development ledger, and production ledger.
2. Rehearse the complete pending sequence on an isolated database before production.
3. Review grants, RLS, SECURITY DEFINER functions, storage policies, and data transformations in each migration.
4. Apply in version order, capture results, then re-run security advisors and cross-account tests.
5. Never use `FORCE ROW LEVEL SECURITY` or blanket function revokes without testing privileged RPCs and triggers.

Do not edit the five placeholder files to imply the missing original SQL has been recovered. Replace them only when authoritative source is found.
