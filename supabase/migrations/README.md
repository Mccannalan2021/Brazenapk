# Database migration history

The `App` branch is the application source of truth. Migration version numbers are immutable identifiers; do not rename, collapse, or reorder files even when two versions have similar names.

## Recovery status (2026-12-07)

- 106 historical SQL migration sources were restored from the development database's `supabase_migrations.schema_migrations.statements` records.
- Five historical versions had empty `statements` arrays in the database. Their original SQL was not recoverable from the available repository branches. The matching files are documented placeholders so existing development/production migration ledgers can be reconciled without inventing SQL.
- These five placeholders are not a complete bootstrap path for a new database. A reviewed schema baseline is still required before using this repository to provision a fresh Supabase project.
- Three additional production hardening migrations were applied directly to production and their source is tracked in this directory. They are not yet recorded in the development migration ledger; review them before applying to development.
- Production is still missing 37 migration versions that exist in development. The recovered SQL makes a controlled reconciliation possible, but does not authorize a blind production push.

## Safe migration procedure

1. Compare exact version IDs in the repository, development ledger, and production ledger.
2. Rehearse the complete pending sequence on an isolated database before production.
3. Review grants, RLS, SECURITY DEFINER functions, storage policies, and data transformations in each migration.
4. Apply in version order, capture results, then re-run security advisors and cross-account tests.
5. Never use `FORCE ROW LEVEL SECURITY` or blanket function revokes without testing privileged RPCs and triggers.

Do not edit the five placeholder files to imply the missing original SQL has been recovered. Replace them only when authoritative source is found.
