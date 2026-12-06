## Current backend update — 2026-12-05

The current App backend was rechecked after the Live Play, Voice Labs and GUI editor upgrades.

- **Project:** `BrazenMalice BE` (`ponctxvihhgtkxeyczcu`), region `us-east-1`, status healthy. The separate `Brazen malice` project was not changed.
- **Database:** 103 public tables, all 103 have RLS enabled. The earlier 98-table baseline increased through the two feature migrations and no existing table was dropped.
- **Storage:** all 9 buckets are private, including the new `bm-voice-samples` and `bm-voice-greetings` buckets.
- **Edge Functions:** 13 active functions. The six new voice endpoints are deployed with JWT verification enabled: `create-voice-profile`, `delete-voice-profile`, `design-character-voice`, `save-character-voice`, `preview-character-voice`, and `partner-greeting`.
- **Native runtime:** Expo SDK 57.0.34, React Native 0.86.3, Reanimated 4.5.1 and Worklets 0.10.1. Expo Doctor passes 21/21 checks. App version is 6.0.54 and `runtimeVersion` follows `appVersion`, preventing SDK 56 binaries from receiving incompatible Hermes/React Native OTA updates.
- **Position/deadline RPCs:** seven new RPCs are present. Anonymous EXECUTE is denied; authenticated EXECUTE is granted. The deadline-code table has RLS enabled, no client policies, and no anon/authenticated table privileges by design; only the SECURITY DEFINER RPCs can access it. The preferences table is read-only to authenticated clients; a key-whitelisted merge RPC prevents clients from writing server-owned voice profile fields.
- **GUI copy:** `bm_gui_copy` has RLS enabled and three role/ownership policies. Anonymous SELECT is denied; authenticated table access is still filtered by the husband-only policies.
- **Performance:** seven missing FK indexes were added for the new feature tables. The current advisor reports no unindexed foreign-key findings. It still reports 140 unused-index notices and one no-primary-key notice on internal `bm_backup.snapshot_rows`; these are not a safe drop list.
- **Security advisor:** no anonymous-callable SECURITY DEFINER warning is currently reported. It reports 187 authenticated-callable SECURITY DEFINER functions (179 in the previous baseline plus eight new, deliberately authenticated RPCs), 17 informational RLS-enabled/no-policy tables (16 internal-schema tables plus the server-only deadline-code table), and the existing leaked-password-protection warning.
- **Secret dependency:** the deployed voice functions require the server-side Edge Function secret `ELEVENLABS_API_KEY`. Secret presence was not inspectable through the available Supabase connection; verify it in the Supabase Dashboard before expecting voice generation to work.

The migrations were additive. No existing relationship records were rewritten or deleted. The other linked Supabase project was left untouched.

# Brazen security and performance hardening

Branch reviewed: `App` (the hardening work was originally developed on `hardening/security-performance-review`)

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
- **Leaked-password protection is an accepted plan limitation, not a completed control.** The Supabase organization is on the Free plan, which does not include the built-in leaked-password screening feature; Supabase Pro and above is required. Do not list enabling it as a current Free-plan release gate or describe it as enabled. Revisit the decision if the organization upgrades. This does not replace strong password requirements or the other authentication safeguards.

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

1. Test two distinct partner accounts against private-media/storage policies and relationship-scoped RPCs.
2. Capture EXPLAIN (ANALYZE, BUFFERS) for the baby-name board's internal SELECT and measure JSON payload size before optimizing.
3. Benchmark startup and screen transitions on physical Android/iOS devices.
4. Run Expo Doctor and produce a fresh Android APK from the latest `App` branch head.
5. Revisit leaked-password screening if the Supabase organization upgrades to Pro or above.

## Validation status

- The first GitHub Actions quality run installed dependencies successfully, then found a pre-existing TypeScript error in the Arcade task progress bar (`width` inferred as a generic string instead of a percentage dimension). The progress width is now typed as a percentage template literal in `components/bm/home.tsx`.
- The `App` branch's latest quality-gate run for commit `3b0171037df2be777abdd57fdee57659bf83567e` passed TypeScript and ESLint. This does not replace Expo Doctor, device testing, or a fresh APK build.
- Live cron verification after the permission migration showed repeated successful runs of `bm-initiation-deadlines`; the regular `bm-reminders` job also continued succeeding.
