# Android Sentry Mode

The Android app requires the local `brazen-sentry` Expo module. The Sentry Android runtime is distinct from previous Android builds. The generated MainActivity forwards input while the Sentry route is visible, and the generated manifest routes FCM messages through a subclass that delegates ordinary app notifications to Expo.

## Partner relay

The identical migration is already tracked as `20261209031018_add_android_sentry.sql` in App and recorded as applied in development. Do not replay the older draft migration. Verify the existing development relay version before deploying `bm-sentry` with gateway JWT verification disabled for this function only. The function validates a Supabase user access token for enrollment. Android service requests use an independent, random 256-bit device credential. Android stores it under a Keystore-backed key, and the server stores its hash. Registration is limited to one enabled Android phone per partner per active relationship. Re-enrollment from a replacement phone rotates the credential. PINs are verified on each phone and stay outside the relay.

Configure Firebase push for the same Android application and Expo project. If the project requires authenticated Expo push requests, put `EXPO_ACCESS_TOKEN` in the Edge Function environment. The server sends a data-only, short-lived wake signal. The receiving service fetches the authorized incident before sounding. An armed service also checks for updates periodically. A late incident can appear as missed instead of sounding. The sender only shows that the partner alarm started once the receiver acknowledges. Shared stop requires both opt-ins and the same incident.

RPC execution and table access are restricted to `service_role`. Every request verifies current relationship membership. Incident cleanup removes entries older than seven days on subsequent activity. Deploy the relay to the same backend the test APK uses. To disable the relay, leave pairing off and revoke the test devices through the screen. Offline local Sentry does not depend on the backend.

## Device acceptance

| Exercise | Expected result |
|---|---|
| Arm, immediately lock the screen, leave it untouched for at least 30 seconds, then pick it up | Placement ends after 15 seconds even if the CPU would otherwise sleep. Alarm begins three seconds after qualifying motion. |
| Send a paired readiness test to a phone already armed or counting down | The test is reported as missed; the existing local protection remains active. |
| Lock and leave each phone unplugged overnight, then pick it up slowly | Qualifying movement starts a three-second countdown. Measure from physical motion to first sound. |
| Arm on a wired charger and pull the plug without moving the phone | Alarm starts after three seconds even if the screen stays off. Reconnecting power leaves the countdown active. |
| Arm on a wireless charger, lift the phone and try briefly reseating it | Exactly one countdown and one local alarm. |
| Try side, volume and navigation keys on the Sentry screen and on the Android lock screen | A wake or an event delivered to Sentry triggers once. Document keys that Android handles itself. |
| Deny full-screen access and repeat with the phone locked | Alert audio and notification appear as allowed by Android. Use the notification to open offline PIN entry. |
| Arm in airplane mode, trigger twice, enter a wrong PIN repeatedly, then the correct PIN | One local alarm and normal offline disarm. Incorrect attempts are throttled. |
| Pair both phones, lock the second phone and trigger the first | Second phone starts promptly when the incident is delivered. The source shows confirmation only after the receiver acknowledges. |
| Reconnect the second phone after the incident expires, then try simultaneous alarms and shared dismissal | Missed-alert status without a late alarm. Shared dismissal affects only the matching incident and requires both opt-ins. |
| Open the camera, try Do Not Disturb, turn off Bluetooth and repeat while connected to Bluetooth | Record flashlight availability, alarm audibility and routing. Sound and vibration continue when the torch is unavailable. |
| Reboot, force-stop or stop from Android's active apps panel | The next app launch shows interruption and requires re-arming. Android emergency calling remains accessible. |

Record phone model and Android version, alarm volume, normal versus Sentry overnight battery drain, repeat counts, and elapsed pickup-to-alarm and phone-to-phone times for release review.

## Consolidated release candidate

No backend deployment, native APK build or OTA publication is requested. The consolidated native build uses distinct Android runtimes 6.0.58-sentry-dev and 6.0.58-sentry-standard. OTA-only BRAZEN_PRE_SENTRY_OTA preserves standard 6.0.55 and Firebase-enabled development 6.0.56 bundles; BRAZEN_LEGACY_DEV_OTA retains older 6.0.55 development compatibility. Ordinary production and preview OTA remains on the prior standard runtime; the new development Sentry runtime has its own update path. Standalone 6.0.57-sentry users need a compatible new APK to receive the consolidated native defaults. Flashlight defaults off. Confirm account transitions, ordinary Firebase notification delivery, physical alarm reliability and credential recovery before release.

Release reconciliation: native ownership is account plus active relationship, with a local-only scope for verified unpaired accounts. Existing standalone UID-only settings are cleared during transition; set a new PIN and opt in again. Cold start preserves same-account scoped settings until relationship lookup succeeds, while other accounts and sign-out clear them. A late registration response is rejected and its credential revoked best effort if scope changed. Existing APK OTA steps run before the new Sentry runtime step. Physical alarm, FCM delegation and Android compatibility tests remain required before claiming readiness.

## Recovery hardening

PIN save/verify/reset operations are bound to the current native scope; stale PIN activities cannot disarm a replacement account. Verified PIN disarm clears the persisted interrupted flag and unsent local relay outbox even when no service exists. In-flight requests may already have been sent; the receiver checks existing server expiry. Both notification channels must be enabled and alarm volume must be nonzero. Sensor registration retries with the non-wakeup accelerometer; wake/charger protection remains if motion registration fails. The arm window is 12 hours (CPU scheduling can delay expiry callback), after which re-arming is required. PINs need not match between phones; shared stop is a bilateral opt-in. Test interrupted-state recovery, scope switching during PIN verification, channel denial, missing wake sensor, stale offline outbox and overnight expiry on dedicated devices. Source checks are not native device evidence.
