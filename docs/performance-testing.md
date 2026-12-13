# Performance 3.0: Android evidence and smoke checks

The existing App Centre > Health frame probe and troubleshooting export are the in-app diagnostics. Do not add the old duplicate Performance Lab from #47. JavaScript callback timing is not native frame rate or physical tap latency.

## Read-only Android capture

Use an explicitly selected Android development device. Reproduce a slow interaction, then run:

```sh
adb devices
bash scripts/android-perf-audit.sh DEVICE_SERIAL /tmp/brazen-perf
```

The script checks the development package and saves frame statistics and memory reports locally without resetting counters, clearing data, installing an APK or uploading anything. Frame statistics include the existing collection window; record the workload and approximate time. Reports may include private operational metadata, so review and redact before sharing. Keep evidence out of Git.

## Optional launch smoke

On a dedicated synthetic device that is already signed out, use Maestro with explicit device selection:

```sh
maestro --device DEVICE_SERIAL test .maestro/auth-smoke.yaml
```

The flow launches and relaunches the app without clearing state. It is a narrow smoke check, not evidence of partner workflow correctness. Do not run on a personal account. If the expected signed-out label has changed, update the test against the actual current screen rather than treating a failed selector as a crash.

## Remaining acceptance

Record the exact APK commit, runtime, device/OS, cold/warm conditions, before/after measurements and outcome. Extend tests for both roles, account switching, notification routing, reconnect, private media, and timers. Expo Observe, Reassure, Flashlight and Jest still require compatibility and dependency review. No new SDK, paid service, build or remote load test is introduced. No physical test has been executed by this change.

## Optional preview connectivity baseline

The remaining preview-only k6 harness from #47 is available at `tests/performance/preview-health.k6.js`. It is deliberately limited to ten sequential read-only requests to development auth settings, with no redirects, personal data, production target or response body capture. Install k6 locally, supply the development publishable key via the environment (never commit it), and explicitly opt in with `BRAZEN_SYNTHETIC_QA=1` before running `k6 run tests/performance/preview-health.k6.js`. No legacy JWT or secret keys are accepted. The one-second p95 threshold is an investigation target, not a measured result or app-wide performance claim. No remote test has been executed.

## Compare exported troubleshooting reports

Use two App Centre troubleshooting JSON exports from comparable devices and workloads, ideally at least five runs per version. Run `yarn compare:performance BEFORE.json AFTER.json` locally. The comparator checks version-2 report shape, reports matching metrics with at least five recent samples on both sides, and flags p95 changes of at least 20% and 10 ms for investigation. Cold startup metrics often have only one sample; they remain visible as insufficient evidence, not pass/fail. Different device/OS or app runtime values are flagged; comparisons are descriptive, not proof of causality. Only fixed metric names and numeric timing aggregates are printed. No network or SDK required. Do not commit personal report files. Optional LogRocket/Observe/Reassure/Flashlight SDK acceptance remains separate.

## On-device comparison (no network)
In App centre > Health > Compare performance reports, choose a baseline and a later version-2 export. Imports are limited to 2 MiB each. Only known timing aggregates and boolean device/runtime comparability checks are retained; no raw diagnostic strings, filenames, paths, account identifiers or upload. A validated foreground frame-probe p95 can be compared separately. Results are descriptive only. The CLI and mobile UI use the same comparator. Clear the comparison when finished; imports are session-memory only.

## Monitoring SDK release decisions (SDK 57)
- Expo Observe: https://docs.expo.dev/versions/v57.0.0/sdk/observe/ lists ~57.0.29 and automatic release telemetry on install, including startup events. SDK 57 also collects errors; do not assume SDK 58 error disabling controls exist in 57. Require explicit privacy/cost approval, an isolated synthetic QA build, a verified compatible lockfile, redaction/retention and network inspection before adoption. Not installed.
- LogRocket: https://docs.logrocket.com/reference/expo and https://docs.logrocket.com/reference/react-native-redaction-tags document native integration and capture controls. Old #46 is not safe to merge wholesale: no lockfile, and capture paused after initialization can expose an initial frame. Retain its synthetic-only proposal; validate separately before enabling, not on personal accounts. Not installed.
- Reassure: https://oss.callstack.com/reassure/docs/installation/ requires Jest and a testing library. Establish compatible React 19/RN 0.86 dependency versions and a locked dev-only harness first. Use synthetic inputs; no production SDK needed. Not installed.
- Flashlight: https://docs.flashlight.dev/test/api/ and https://docs.flashlight.dev/test/maestro/ document local CLI tests. Use the new opt-in script on one dedicated signed-out development device, with verified preinstalled Flashlight and Maestro. No cloud mode, recording, resets or installs. Script does not run without explicit environment opt-in:
  `BRAZEN_SYNTHETIC_QA=1 bash scripts/flashlight-local-smoke.sh DEVICE_SERIAL /tmp/brazen-flashlight.json`
  This runs three 10-second launch measurements. The existing signed-out smoke is narrow; tool startup time is not pure TTI. Results stay local, and are not evidence until collected on a device. Review outputs before sharing. No Flashlight run has been performed.

Keep all optional telemetry SDKs out of standard APKs until approved. Local checks and the report comparator do not add dependencies or trigger a build.
