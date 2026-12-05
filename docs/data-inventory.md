# Brazen.Scott Data Inventory and Verification Record

**Repository:** `Mccannalan2021/Brazenapk`  
**Inspected branch:** `App`  
**Prepared:** 2026-12-05  
**Status:** Engineering review; not a legal compliance certification.

## Confirmed from inspected source/configuration

| Data/process | Evidence in inspected code | Purpose / handling |
|---|---|---|
| Email and account identity | Supabase Auth integration | Account creation and authentication |
| Profile and relationship data | Supabase app data access and feature modules | Profile, partner linking, shared features |
| Journals, notes, messages, tasks, intimate and family-planning records | App feature modules and backend data access | User-requested app features; some records are shared |
| Media | Media feature and private Supabase storage buckets | User-uploaded photos/videos and related media |
| Push registration | `getExpoPushTokenAsync`, `bm_register_push_token`, `bm_unregister_push_token` | Registers Expo push token and platform in Supabase |
| Push preferences | `bm_profiles.push_notifications` | Account-level push preference |
| Push delivery | `send-push` Edge Function | Routes notifications |
| AI requests | `bm-host` Edge Function | Sends prompt and assembled couple context to Anthropic |
| AI memory | App memory functions and Supabase-backed context | Retains selected context across AI interactions |
| External AI connections | AI Connections and OAuth consent UI | User-authorized external access; exact provider scopes need verification |
| Email integration | `notify-partner` Edge Function | Email notification delivery via Resend integration |
| OTA updates | Expo Updates configured with EAS project ID and ON_LOAD checking | Checks for and applies compatible app updates |
| Diagnostic reporting | Diagnostic/bug-reporting code | Troubleshooting; source includes redaction safeguards |

## Verified environment observations

- The current App backend is **BrazenMalice BE** in US East (`us-east-1`); a separate `Brazen malice` Supabase project was not changed.
- 103 of 103 public tables have row-level security enabled.
- All 9 storage buckets are private, including the new voice-sample and voice-greeting buckets.
- 13 Edge Functions are active; the six new voice functions have JWT verification enabled.
- The seven position/deadline RPCs plus the preference-merge RPC deny anonymous EXECUTE. The merge RPC only permits a client-side allowlist of settings; voice profile IDs, approval state and saved voice IDs remain server-managed. The deadline-code table has RLS enabled with no client policies or table privileges, intentionally server-only.
- The `bm_gui_copy` table has RLS enabled and three husband/ownership policies; anonymous access is denied.
- Supabase security advisor currently reports no anonymous-callable SECURITY DEFINER warning, 186 authenticated-callable SECURITY DEFINER warnings, 17 informational RLS-enabled/no-policy tables (16 internal tables and the server-only deadline-code table), and the existing leaked-password-protection warning.
- Performance advisor reports no unindexed foreign keys after seven new FK indexes were added; it still reports 140 unused-index notices and one no-primary-key notice for internal `bm_backup.snapshot_rows`.
- The `ELEVENLABS_API_KEY` Edge Function secret is required by voice generation; secret presence could not be verified from the connected Supabase tools.
- The repository README states development, staging, and production configurations point to the persistent development Supabase project.
- The Expo configuration enables OTA updates and checks on app load.
- Android configuration declares Bluetooth and location permissions. The actual runtime use and necessity of location access have not been established.
- `posthog-js` is a dependency, but dependency presence alone does not establish that analytics events are collected or sent.

## Important unknowns

These items must be verified before the public policy is finalized:

1. Production Supabase project identity, active status, region, and environment isolation. The current App backend is BrazenMalice BE in US East, but production isolation is not established.
2. Whether production uses separate Supabase URL and publishable key.
3. Actual Expo push credential and downstream FCM/APNs routing configuration.
4. Whether push payloads ever contain anything beyond generic/discreet notification text.
5. Cleanup of tokens after OS-level permission revocation, token rotation, account deletion, and failed unregister calls.
6. Anthropic service terms, data retention, training settings, region, and contractual processing terms for this account.
7. Exact AI context fields sent for every assistant mode and which partner records are included.
8. External AI providers, scopes, stored credentials, revocation behavior, and data-transfer paths.
9. Whether Resend is active in production, which notification types use it, and exact message contents.
10. Whether analytics, crash reporting, or other telemetry are active at runtime.
11. Why location permissions are declared and whether precise or approximate location is accessed, stored, or transmitted.
12. Exact account deletion effects on shared records, media, tokens, AI memories, external providers, logs, and backups.
13. Retention periods for active accounts, closed relationships, logs, backups, and provider-side records.
14. Whether there is a working privacy request workflow and a monitored contact address.
15. Legal operator identity and applicable privacy-law obligations.

## Release blockers / recommended actions

### P0 — before production users
- Separate development, staging, and production Supabase projects and credentials. Confirm the production OTA workflow cannot accidentally publish an app bundle pointed at development.
- Verify the production backend's RLS policies, private storage access, exposed schemas, and SECURITY DEFINER function grants.
- Enable leaked-password protection after checking the impact on the sign-up/login flow.
- Test account deletion and document exactly what remains.
- Verify Anthropic data processing and ensure both partners receive clear notice before their data is sent to the AI provider.
- Confirm third-party AI authorization scopes and revocation.
- Complete legal operator/contact fields and obtain legal review.

### P1 — before policy is described as complete
- Test push token lifecycle and notification payloads.
- Confirm Resend usage and message content.
- Determine whether PostHog, crash reporting, or other telemetry is active.
- Determine whether location is actually used; remove unused permissions only after confirming no feature depends on them.
- Define retention schedules and backup deletion expectations.
- Publish a user-facing privacy policy and data deletion instructions.

## GitHub Actions OTA secret requirements

The OTA workflow in this branch now selects channel-specific Supabase settings and fails closed if a production URL matches the preview URL.

Configure these GitHub Actions repository secrets before running the workflow:

- `EXPO_TOKEN` — existing Expo access token.
- `PREVIEW_SUPABASE_URL` — preview Supabase project URL (optional if the existing `EXPO_PUBLIC_SUPABASE_URL` secret is retained).
- `PREVIEW_SUPABASE_PUBLISHABLE_KEY` — preview publishable key (optional if the existing `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` secret is retained).
- `PRODUCTION_SUPABASE_URL` — production Supabase project URL.
- `PRODUCTION_SUPABASE_PUBLISHABLE_KEY` — production publishable key.

The existing unprefixed `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` secrets remain supported as a preview-only fallback for compatibility. They are never used as a fallback for production. Do not copy the development project's credentials into the production secrets. Production publishing should remain blocked until a separate production project is active and independently verified.

## Safety boundary for this change

This inventory and draft are documentation only. They do not change app screens, backend data, production secrets, provider settings, user permissions, or notification behavior.
