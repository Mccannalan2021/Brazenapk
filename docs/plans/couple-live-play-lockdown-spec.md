# Couple Experience, Live Play & Deadline Lockdown
Status: proposed product specification
Target: Expo app, current application source branch `App`
Audience: the two linked adult partners only

This document describes proposed behavior. It is not a claim that these features are implemented or deployed.

## Product principles

- Adults-only, private, partner-scoped experience. The existing stranger-chat screen remains a role-play game between the two linked partners, not an introduction to public or random third-party users.
- Every intimate activity is optional. Either partner may say no, skip, pause or stop, without penalty, loss of progress or pressure to continue.
- A saved preference or a previous “agree” is not permanent consent to an activity. Consent is checked again in the moment.
- Keep private notifications discreet. Do not put intimate messages, stage names, voice samples or unlock details in notification previews.
- All partner-shared actions must be enforced by Supabase authorization and server-side state transitions, not only by hiding buttons in the client.

## Live Play

### Session structure

Offer a four-part journey, with the eight selectable stages below:

1. **Build-up:** Romantic build-up and flirting; Kissing and affection.
2. **Play:** Touch and intimacy; Position discovery; Intimate activity suggestions.
3. **Climax / peak (optional):** Pacing and speed changes; Edging and anticipation. This phase is optional, partner-led and never a requirement to orgasm.
4. **Wind-down / aftercare:** Relaxation and aftercare.

The user may include or exclude any stage, arrange the chosen stages manually or let the app randomize their order, and set a total session length or an individual duration for each stage. A session can repeat a selected stage. The app should never assume that a particular stage, activity or climax is required.

### Stage controls

- Show a clear stage title, optional timer and a short, non-graphic voice/text cue.
- Provide visible Pause, Skip and Stop controls throughout the session.
- Add private check-ins such as “Continue?”, “Slow down?”, “Change direction?” and “Stop for now”.
- A check-in is a real choice, not an acknowledgement hidden behind a timer. Silence or timeout must not count as agreement.
- Allow either partner to change the plan. Changing or stopping the session must not reduce points, rewards, progress or relationship standing.
- Use adult, playful, warm language. Prompts may suggest affection, communication, pacing and mutually chosen activities, but must remain non-graphic rather than giving explicit step-by-step sexual instructions.

### Position discovery and mutual agreement gate

The existing Circle wheel currently writes a permanent unlock when one partner draws a position. Change this to a mutual proposal flow:

1. Draw or select exactly one not-yet-approved position.
2. Show its name, a non-graphic summary and safety notes to both partners.
3. Each partner independently chooses **Interested in trying**, **Not now** or **Not for me**.
4. Do not show a Next / Draw another control while the current proposal is awaiting either response.
5. Only after both partners independently choose **Interested in trying** may the server mark that one position as mutually unlocked and allow the next draw.
6. If either partner chooses Not now or Not for me, close the proposal without unlocking it. Do not expose one partner's private rejection to the other; show a neutral “not a mutual match this time” result.
7. Mutual interest unlocks the idea for discussion; it is not consent to perform it. Reconfirm consent during the actual session, and keep Pause / Skip / Stop available.

Enforce this with a relationship-scoped proposal record and atomic Supabase RPCs/RLS. Do not reuse the current client-only `saveUnlock` write as the authority. Prevent duplicate proposals, stale-client approvals, cross-relationship reads, race conditions and replayed approvals. Existing already-unlocked positions need a migration decision and must not be silently re-locked or newly exposed.

### Voice profiles and partner greetings

- Add Voice Setup with both **Record a sample** and **Upload an audio file**.
- A person may create and control only their own voice profile. The voice owner must hear a preview and explicitly approve voice cloning and each intended use before activation.
- Store source samples and generated voice assets in private storage; use short-lived signed access, never public buckets or client-visible provider secrets.
- Provide a clear revoke/delete action that disables future generation and removes stored samples/voice references where the provider permits.
- When enabled, the wife may hear the husband's approved voice say “Hello, wife” on app open; the husband may hear the wife's approved voice say “Hello, husband”. Preview first, then per-device enable/disable, volume and quiet-hour settings.
- Optional additional voice moments: a new shared invitation, a mutually approved position reveal, the start of a Live Play session, a stage transition and a gentle aftercare close. No unexpected spoken intimate content on the lock screen or through a public speaker unless the device owner has opted in.
- If a voice profile is missing, revoked or unavailable, fall back gracefully to system speech or silent text. Never imitate a partner from an unapproved recording.

## Chat with a Stranger

Enhance the existing private `/stranger-chat` couple role-play:
- Keep it strictly between the linked husband and wife. “Stranger” means each partner plays a new character with a nickname; it must not connect either person to random public users.
- Add playful character styles, meeting settings, icebreakers, optional conversation cards, a flirtiness/intensity control and round timers.
- Let each person pass on a prompt, leave the role-play, or return to normal partner chat immediately.
- Preserve the existing discreet inbox behavior and scheduled message deletion. Notifications may say only that a private message arrived, never quote it.
- Keep reporting, deletion and privacy controls. Do not feed private messages or role-play content into AI training or analytics.

## Notifications and reminders

Expand Preferences into granular controls:
- Global phone, email and in-app switches.
- Per-topic controls for deadlines, tasks, reminders, partner updates, stranger-chat notices, Live Play invitations, Live Play session cues, journal/activity and family planning.
- Per-category sound, vibration, priority and preview privacy where the operating system supports it.
- Quiet hours, days of week, delivery window, optional digest, snooze, repeat interval, and whether acknowledged notices remain in the inbox.
- Keep a discreet default preview. Sensitive message text and stage details never appear on the lock screen.
- Android may use separate notification channels for ordinary private updates and deadline alarms. iOS and Android still retain their own permission and system-level limits; never claim the app can override those limits.

## Deadline Lockdown

### Deadline warnings

- For an opted-in deadline, schedule alerts at 3 hours, 2 hours and 1 hour before due time, plus an optional at-deadline alert.
- Let the account owner configure warning times, sound/vibration, quiet hours, snooze and which deadlines use lockdown.
- Make the deadline and timezone clear in the app. Recalculate safely if the deadline or timezone changes.

### App-only keypad lock

- At the configured deadline, show a full-screen, high-tech keypad gate instead of normal app content.
- This is an **in-app screen lock only**. It must not attempt to lock the phone, disable Android navigation, block emergency calling, prevent access to device settings, or interfere with operating-system accessibility or safety features.
- Both partners must explicitly opt in before this mode can be activated for the affected account. Either partner can disable future lockdowns from their own account.
- The husband's app may request a server-generated, one-time unlock code for the current lock. Show the code only inside his authenticated app; do not send it in email or lock-screen notification.
- Use a cryptographically random code, store only a secure hash server-side, make it relationship- and lock-specific, expire it after a short window (suggested 5 minutes), allow one successful use, rate-limit attempts, and invalidate it on unlock, expiry or a newer code.
- The affected partner must retain an emergency bypass or their own recovery route at all times. That route cannot depend on the husband's phone, connectivity or availability. Clearly label it as an emergency safety exit.
- The locked screen should say why it is locked and show a countdown/status, a numeric keypad, clear error feedback and the safety exit. Avoid deceptive system UI or claiming the device itself is locked.
- Record security events (lock, code generated, successful unlock, emergency exit, failed attempts) without recording the secret code.

## Completed work archive

- Move a workflow out of active task views only when every required task and subtask is complete.
- Preserve the original workflow, subtasks, notes, attachments, owner, due dates and completion timestamps.
- Provide a searchable Completed Archive and a restore action. Partial workflows remain active.
- Archiving is a view/status change, not deletion. Permanent deletion requires a separate explicit confirmation and appropriate authorization.

## Privacy, security and acceptance tests

- Verify wife and husband accounts independently on separate devices; confirm proposals, voice profiles, preferences and lock codes are isolated to the correct relationship and user.
- Verify no next position is available until both partners agree to the current proposal; verify either rejection closes it without disclosing who rejected.
- Verify a timeout, disconnected partner or missing response never counts as consent.
- Verify Pause, Skip, Stop and emergency exit work from every stage and from the keypad screen.
- Verify codes expire, cannot be replayed, are rate-limited and cannot be used by another relationship.
- Verify no voice sample, generated voice asset, intimate chat body or activity detail leaks into public storage, logs, analytics or push previews.
- Verify notification controls work per device and respect OS permissions/quiet hours.
- Run typecheck, lint, Expo Doctor, Android/iOS build checks and two-account end-to-end tests before release. A draft PR is not a release or deployment.

## Brand logo

Use the supplied heart-with-check artwork as the single brand mark:
- App icon: square 1024 × 1024 PNG.
- Android adaptive foreground: a separately padded square PNG so the heart/check remains inside the launcher safe zone.
- Web favicon: a small square crop of the same artwork.
- Keep the near-black background and the existing wine/crimson and warm-ivory mark. Do not change the app's bundle identifiers, Expo project ID, URL schemes or product name as part of this branding change.
- After the PNG assets are added to `assets/images/`, point Expo's top-level `icon`, `android.adaptiveIcon.foregroundImage` and `web.favicon` at those files, then run a new native build. OTA updates alone do not replace already-installed native launcher icons.
