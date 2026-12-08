# LogRocket mobile: Brazen

App ID: `y4pvdt/brazen`. Expo 57 / React Native 0.86.3; this integration is intentionally Android QA-only and inactive by default. Never enable the test flag for an account containing personal information.

## Complete and validate before merge

1. From this branch, run `corepack enable`, `yarn install --no-immutable`, then commit the generated `yarn.lock` change. Check the package resolved to the pinned SDK version. The lockfile could not be generated in the authoring environment.
2. Run `yarn typecheck`, `yarn lint`, `yarn test:regression`, and `yarn install --immutable` in a clean checkout. Validate Expo prebuild and compile Android. iOS native SDK linking requires separate verification (SDK 3.19.2 uses Swift Package Manager); do not release iOS until verified.
3. Manually build Android on the isolated dev APK configuration with `APP_VARIANT=devapk`, `BRAZEN_LOGROCKET_TEST=1` and `EXPO_PUBLIC_BRAZEN_LOGROCKET_TEST_UID` set to a synthetic QA account's user ID. Use a synthetic dataset only. Do not publish an OTA or initiate a native build automatically. The test runtime is separate from older native binaries.
4. Sign in as the synthetic account and confirm one session in LogRocket, the synthetic alias and three fixed lifecycle events. Background and foreground the app. Sign out and verify recording stops; repeat with a different account, web, Expo Go, and a build without the test flag and verify no capture.
5. Check that no screenshots, text, network data, console messages, or other sensitive details are collected. Visual capture is paused after initialization, but an in-flight frame may still complete. Verify error metadata and automatic instrumentation too. Review performance overhead using device traces. Never enable actual accounts before redaction, consent, retention and access controls are verified.
6. Verify Firebase, notification taps, Cast, Bluetooth, and prior native/OTA runtime contracts. Keep ordinary recording disabled until an approved privacy release.

Official docs: https://docs.logrocket.com/reference/expo and https://docs.logrocket.com/reference/react-native-redaction-tags.

## Consolidated development APK
This branch includes the native SDK with recording explicitly disabled in the devapk build profile. Runtime 6.0.59 is reserved for this native binary. EAS_NO_FROZEN_LOCKFILE=1 temporarily permits the development build to resolve the pinned dependency; commit a regenerated lockfile before promoting this integration. Do not use real accounts for replay QA.
