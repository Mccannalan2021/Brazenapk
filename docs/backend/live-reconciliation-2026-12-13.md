# Backend reconciliation checkpoint: 2026-12-13

Read-only live Management API and PostgreSQL catalog checks. No personal rows, service keys, migrations, function deployments, auth settings or grants modified.

| Evidence | Development BrazenMalice BE | Production Brazen malice |
| --- | ---: | ---: |
| Project health | ACTIVE_HEALTHY | ACTIVE_HEALTHY |
| Applied migrations | 136 | 91 |
| Active Edge Functions | 14 | 6 |
| Authenticated callable SECURITY DEFINER advisory findings | 193 | 154 |
| RLS-enabled tables without policies (informational) | 19 | 16 |
| Leaked-password protection advisor | 1 | 1 |
| Unindexed foreign keys | 2 | 0 reported |
| Tables without primary key | 1 | 1 |
| Unused-index observations | 140 | 217 |

The advisor numbers are review findings, not proven exploitable vulnerabilities. Private and service-only RLS tables intentionally may have no policies. Do not grant public access to silence those notices. Do not indiscriminately revoke signed-in RPC grants or drop unused indexes; inventory intended call sites, RLS and ownership predicates and verify workload/statistics before changing them.

## Verified development catalog grants
- bm_sentry_dispatch: SECURITY INVOKER, service_role execute allowed, anon and authenticated execute denied.
- bm_mark_notification_read: SECURITY DEFINER, authenticated and service_role execute allowed, anon execute denied.
- bm_mark_notifications_read: SECURITY INVOKER, authenticated and service_role execute allowed, anon execute denied.
- These are catalog checks, not end-to-end authorization or device acceptance evidence.

## Remaining backend release gates
1. Review development foreign keys bm_deadline_lock_sessions_punishment_id_fkey and bm_sentry_devices_user_id_fkey for suitable covering indexes, with migration history and query-plan verification.
2. Review bm_backup.snapshot_rows identity and duplicate semantics before proposing a primary key; do not delete backup records.
3. Audit authenticated SECURITY DEFINER routines by signature, exposure, intended caller, ownership checks, search_path and negative test. Review storage and account-deletion paths independently.
4. Confirm leaked-password protection eligibility and obtain approval before changing auth settings or plan.
5. Recover the current active Edge Function sources and reconcile against repository versions. Development has active bm-sentry v1 and six voice-related/greeting functions; active status is not proof of working provider credentials. Review gateway-JWT-disabled functions' internal authorization. Production's additional function with a key-like slug must be investigated privately; do not infer a credential leak from the name.
6. Confirm exact migration version sets, not merely their counts. Review development-only migrations in dependency order and preserve production-specific hotfixes. Do not apply bulk production migrations.
7. Confirm normal push delivery and synthetic partner pairing, expiry, revoke, account changes, private media and cross-relationship denial. Native Sentry and paid voice generation remain gated.
8. Native build, production publication, consequential auth/grant changes and paid provider calls require the existing approval process.

Advisor references:
- https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys
- https://supabase.com/docs/guides/database/database-linter?lint=0004_no_primary_key
- https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index
- https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable
- https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

## Follow-up live catalog review
Development: 108 public tables, zero without RLS; 191 public definer routines, 175 authenticated-callable, zero anonymous-callable. Production: 96 public tables, zero without RLS; 169 public definer routines, 154 authenticated-callable, zero anonymous-callable. Counts are catalog results, not exploit counts, and may differ from advisor totals including private schemas.
- Development's single-column FK checks find three missing full covering indexes: deadline_lock_sessions.punishment_id, deadline_lock_sessions.relationship_id (the existing relationship index is partial, covering active sessions only), sentry_devices.user_id (the PK starts with relationship_id). See proposed SQL outside the migrations directory. Production lacks these development tables; do not apply it to production.
- Backup snapshot_rows has non-null snapshot_id, table_name and row_data, with a nonunique (snapshot_id,table_name) index. Multiple rows per snapshot/table are expected. A surrogate identity may be suitable after restore compatibility review; do not manufacture uniqueness by deleting duplicate rows.
- All examined development authenticated-callable public SECURITY DEFINER routines have an explicit search_path; selected preference, relationship, and inbox routines have fixed paths. The preference merge source enforces own-user active membership and an allowlist of client keys; server-managed voice keys are excluded. Direct table grants and negative authorization tests still need review.
- Development voice sample/greeting buckets are private; configured file-size caps are 25 MiB and 5 MiB. This is not proof of per-object authorization.
- Sentry request-body byte limit now applies during stream reads, strict bearer parsing and unexpected RPC-response rejection are implemented in source. No deployment or real device tests.
- Leaked-password protection is still flagged in both projects. See the password security advisor link above; confirm plan eligibility and approval before enabling.
