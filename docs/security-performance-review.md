# Brazen security and performance hardening

Branch: `hardening/security-performance-review` (based on `App`)

## Applied database hardening

- `bm_private.initiation_deadline_nudges()` was created without an explicit ACL, so PostgreSQL's default PUBLIC execute grant made it callable by `anon` and `authenticated`.
- The worker is invoked by the active `bm-initiation-deadlines` pg_cron job, owned by `postgres`.
- Migration `20261205045035_restrict_initiation_deadline_worker.sql` revokes EXECUTE from PUBLIC, anon, and authenticated, and explicitly retains postgres execution.
- The migration checks that the expected active cron job is owned by postgres before changing grants.

## Security review conclusions

- 98 public tables were previously verified to have RLS enabled; seven storage buckets were private.
- The latest advisor result reported one anonymous-callable SECURITY DEFINER function. The worker above was the only SECURITY DEFINER function with effective anon execution in the checked public and bm_private schemas.
- The advisor reported 179 authenticated-callable SECURITY DEFINER functions. The inventory found 161 in public (app RPC endpoints) and 18 in `bm_private`. Those 18 private helpers have explicit authenticated grants because they are referenced by relationship-scoped RLS policies and private-storage policies. Revoking them wholesale would break data isolation checks. The public RPCs still need a full per-function authorization test; the sampled email/push worker RPCs were already restricted to `service_role`.
- No critical findings were returned.
- Leaked-password protection remains disabled. It is an Auth project setting, not a database grant; enable it in Supabase Dashboard > Authentication > Security and then test signup, password reset, and password change. This connected toolset did not expose an Auth security-setting mutation action.

## Performance baseline

Database statistics at review time:

| RPC / workload | Calls | Mean | Maximum |
|---|---:|---:|---:|
| `bm_baby_names_board()` | 15 | 263 ms | 647 ms |
| `bm_baby_names_discover()` | 4 | 155 ms | 402 ms |
| `bm_baby_names_suggest()` | 10 | 27 ms | 257 ms |
| `bm_obedience_record()` | sampled separately | 144 ms | n/a |
| `bm_task_list()` | sampled separately | 133 ms | n/a |

- Baby-name catalog size was about 21.5k rows.
- Existing indexes cover built-in name lookup by (gender, lower(name)), custom names by (relationship_id, gender, lower(name)), votes by (relationship_id, name_id, user_id), matches by (relationship_id, name_id), and notes by (relationship_id, name_id, created_at).
- The 146 unused-index notices are not a safe drop list. Many support low-frequency foreign-key, delete, moderation, and future features. No indexes were dropped.
- `bm_members` has about 34 rows despite a high sequential-scan count; sequential scans on a tiny relation are not automatically a problem.
- The baby-name board is the leading query optimization target. A safe rewrite needs an EXPLAIN plan for its inner query and response-size measurement before changing its contract.
- The anonymous initiation-worker grant has now been revoked in the live database. Verification confirmed anonymous and authenticated EXECUTE are false, postgres EXECUTE is true, and the scheduled cron job remains active.

## App-side findings

- Root layout now hides the splash screen after color-scheme initialization rather than waiting for bundled font loading. Custom fonts load in parallel and may swap in just after the first frame. Physical-device timing still needs to be measured.
- The provider's 10-second relationship membership check is a deliberate mutual-logout safety mechanism. Do not remove it until the private broadcast path is verified on both partner devices.
- React Query caching and realtime invalidation already exist. Avoid replacing them with broad polling or disabling synchronization.

## Remaining release gates

1. Enable leaked-password protection in the Auth dashboard and test the full password lifecycle.
2. Test two distinct partner accounts against private-media/storage policies and relationship-scoped RPCs.
3. Capture EXPLAIN (ANALYZE, BUFFERS) for the baby-name board's internal SELECT and measure JSON payload size before optimizing.
4. Benchmark startup and screen transitions on physical Android/iOS devices.
5. Re-run typecheck and lint on the latest branch head, then run Expo Doctor and a fresh Android build.

## Validation status

- The first GitHub Actions quality run installed dependencies successfully, then found a pre-existing TypeScript error in the Arcade task progress bar (`width` inferred as a generic string instead of a percentage dimension). The progress width is now typed as a percentage template literal in `components/bm/home.tsx`.
- The original run tested the earlier commit, so the corrected latest commit still needs a fresh CI run before merge.
- Live cron verification after the permission migration showed repeated successful runs of `bm-initiation-deadlines`; the regular `bm-reminders` job also continued succeeding.
