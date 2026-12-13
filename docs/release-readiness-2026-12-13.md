# December 13 release readiness
Source checkpoint: ca260936a38d028b0106dbc79d12f80ec1936777 (App, interface #83 merged, 24 consolidation packages). Backend #84 reconciled after its original CI passed; fresh gates required. This is a source and release routing checkpoint, not native or production acceptance.

| Installed Android runtime | Channel | Compatibility |
|---|---|---|
| 6.0.55 | preview / production / legacy devapk | Bundle-only compatibility |
| 6.0.56 | devapk | Performance 3.0 APK, no Sentry/guidance |
| 6.0.57-sentry | devapk | Standalone historical APK; no new compatible bundle asserted |
| 6.0.59-sentry-voice-dev | devapk | New unified native runtime, build not yet produced |
| 6.0.59-sentry-voice-standard | preview / production | Standard native runtime, separate bundle; production gate remains |

Expo list verified the latest available Performance 3.0 APK is 4abb1150-589a-429d-94f9-42a755322dbc (runtime 6.0.56, source 9b8383934bf5df6f80ae4eb5abc3e5cd386a6c44) and the standalone Sentry APK is 8e4e12ab-51b7-4983-bf10-0d5eaedafa7b. No new unified build was found. The standard native OTA publishing step is added here; it does not change the existing preview-only automatic push behavior or production dispatch authorization. Successful CI or publication does not prove a phone applied an update.

## Older PR reconciliation
- #52: superseded native Sentry feature by #63 and #79; historical separate APK retains its old runtime. Current source contains the corresponding native modules, plugin and updated migration. Do not merge the old configuration wholesale.
- #48: substantial improvements ported in focused packages; confirmed-cache behavior, remaining indexes and media/performance proposals require a separate targeted review. Do not overwrite newer scoped authorization or offline recovery.
- #47: local frame probe, adb/Maestro, bounded k6, report comparison and optional Flashlight harness ported. Reassure/Jest dependency work remains; no device measurements claimed.
- #46: LogRocket remains an isolated QA proposal, not installed. Native compatibility, lockfile, synthetic capture validation and privacy/cost approval outstanding.
- #32: preserve its historical audit in this PR, with an explicit stale-source banner. Current route-level runtime acceptance remains incomplete.

## Before the unified devapk
1. Merge all current changes with exact-head CI; check source regression, backend routing, typecheck, lint and Expo Doctor.
2. Verify backend development environment and migration/Edge Function readiness; production readiness must remain blocked until independently verified. See docs/backend/live-reconciliation-2026-12-13.md.
3. Review native Sentry and offline timer guidance modules in a single development APK. Obtain explicit approval before initiating the manually dispatched build; record commit, profile, runtime and artifact.
4. On a dedicated synthetic device, verify cold launch, navigation, notification permissions, local PIN recovery, alarm cleanup, pairing and cue playback. Two-phone synchronization and real FCM delivery are unverified. Physical device testing may be deferred by the owner, but must not be reported as passed.
5. For existing APKs, check each latest successful OTA publish group and runtime. No claim of handset receipt without device evidence.
6. Realistic bundled voices, paid voice generation, automatic recording transfer, broader offline screen coverage, universal widget coverage, remote monitoring SDKs, live database indexes and auth/grant remediation remain outstanding. No production deployment or paid provider calls are approved by this checkpoint.

## Final residual source review
The remaining low-risk portions of #48 include deterministic reminder pagination and the smaller mobile photo-picker quality, now incorporated. Existing App already includes indexed penance status, memoized converted notes, bounded keyset collection reads, scoped refresh and authoritative editor revision checks. The old speculative confirmed-cache merge is deliberately not ported because a late response could overwrite a newer server snapshot or resurrect data. Existing safe invalidation remains. Draft restore now checks mount/scope and the current text before applying a delayed local read. Native and live security gates remain unverified.
