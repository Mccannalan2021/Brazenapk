# Brazen performance testing
Local Performance Lab: App centre > Health. Run the short JS callback probe and inspect existing action/network/startup timings. It is not native FPS or touch-to-photon latency. No background polling or automatic uploads.

## Device tests (no new APK build initiated)
Use a dedicated Android device/emulator with the existing dev APK and synthetic data only. Install Maestro CLI and Android SDK tools, then run:
```sh
BRAZEN_SYNTHETIC_QA=1 bash scripts/android-perf-audit.sh
```
The smoke flow clears the isolated dev APK's local state, checks the signed-out screen and relaunches. Do not use on a real account/device. Inspect the XML result, frame statistics and memory report locally; a failure blocks acceptance. No automatic screenshots or uploads are configured. Expand coverage with stable testIDs and synthetic accounts: login, account switching, cached navigation, task saves, family isolation, offline recovery, reminders, and timer lifecycle. Do not automate irreversible actions on real data.

For Flashlight, install its CLI from https://github.com/bamlab/flashlight and use its Maestro integration https://docs.flashlight.dev/test/maestro with the same synthetic device. Compare at least five iterations per build on identical hardware; keep evidence local. Perfetto offers deeper native profiling. Expo Atlas: run `EXPO_ATLAS=true yarn expo export --platform android` and inspect the resulting Atlas file using the official guide https://docs.expo.dev/guides/analyzing-bundles/.

## Pending optional SDK setup (not installed)
Expo Observe SDK 57 recommends ~57.0.29. The SDK can automatically dispatch release metrics, so install only on an isolated synthetic native QA branch after reviewing native startup collection, data ingestion, retention, budget and consent. Use `yarn expo install expo-observe`, configure dispatchingEnabled and sampleRate before any telemetry, wrap root with ObserveRoot and markInteractive at real readiness. Verify no personal data, no capture on unapproved builds, and new runtime isolation before merging. See https://docs.expo.dev/versions/v57.0.0/sdk/observe/.
Reassure/Jest/Testing Library: use SDK-compatible Jest Expo and RNTL versions after lockfile resolution; establish baseline against App branch and compare only identical runners. https://github.com/callstack/reassure
Firebase Performance/Crashlytics and Sentry overlap with Observe; do not ship redundant SDKs or enable recording by default. k6 must target a dedicated synthetic backend with bounded rate and read-only paths; never stress production.
All native builds remain manually initiated. No OTA or releases from this branch. 
