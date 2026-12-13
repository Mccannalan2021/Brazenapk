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
