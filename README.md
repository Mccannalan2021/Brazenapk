# Scott.AI

Private relationship app for exactly one Husband and one Wife per relationship. Expo / React Native / TypeScript / NativeWind; Android-first, with web and iOS.

## What it does

- **Reward timers** on both pending reward screens use server timestamps and the claimant-only start and done actions. See [the backend handoff](docs/backend/contract-reward-timers.md) for activation, refunds and penance.

- **Accounts and pairing:** Supabase email accounts, 18+ attestation, single-use partner codes (Husband creates, Wife joins), fixed roles, titles the Wife chooses for both of you. Either partner can leave, which closes the shared space and logs both out.
- **Tasks, rewards, penance:** Good Girl tasks with His review and points, rewards that are requested, approved by the giver, marked done by the claimer and completed with the giver's feedback, penance with His verdict, a points history, archive/delete that keeps history, and a "Needs you" queue.
- **Daily life:** daily reminders He approves and locks, linked tasks that tick themselves, His rewards (tasks She sets Him and rewards She offers; for couples moved over, She approves his tasks and his points live in the same ledger), her pet with a wardrobe, Check in, free use, the Good Girl level and partner last active.
- **Story and intimacy:** The diary (activity, experiences, fantasy journal, calendar days), love notes, one Inbox with partner alerts, permission asks, desire and body profiles, private body media, Get Pregnant, and Family planning for cycle, contraception, pregnancy and the Baby name picker. Baby names has a searchable ranking of 10,000 names from U.S. birth records for 1976–2025, sourced histories for selected names, private hearts, shared matches, notes, crowns, and a live two-phone duel for personal picks or shared matches. The Circle hosts positions and questions support long-press quotes.
- **The BDSM library:** toys, positions won in the Circle, scenes, acts, rituals, aftercare and safety, plus every task, reward and penance idea, each with steps, safety notes and softer or harder variants; favourites, a shared toy box, dice, kink terms, their own ideas, and one tap to turn an idea into a task, reward, penance or fantasy or send it to the partner.
- **Scott:** an AI host (Claude through the `bm-host` Edge Function) who builds each partner's profile with confirm-before-save edits, and a synthesis report for the Husband.
- **AI connections:** Preferences shows the copyable `bm-mcp` server address and Supabase project ID, three setup steps, an optional copyable prompt, provider setup guides, and OAuth grant controls for compatible external AI apps. The approval page opens during connection; each partner connects with their own account and can revoke an assistant's grant. ChatGPT and Claude support compatible remote MCP setup; Gemini API and Meta Muse Code require their developer tools.
- **Live Play:** eight guided stages with manual or random order and a shared timer; position proposals require two independent yeses. The app-only deadline keypad uses a short-lived one-time code, local warnings and an always-available emergency exit. It never locks the phone or operating system.
- **Voice Labs:** design fictional character voices, listen to private previews, and manage a private saved-character library. Personal voice profiles require the voice owner's own approval; provider verification may still be required.
- **Personal interface:** the Husband can edit a curated set of interface labels. Safety, consent, account and security wording is protected, and the saved wording syncs per account.
- **Live:** live sessions and guided Live Play with chat, heat, commands, photos/videos, STOP, Intiface Bluetooth toys and Android-only Love Spouse control.
- **Support:** Log a Bug with device diagnostics, phone push (native) and discreet email through Resend.

There is no demo data, subscription, advertising or payment.

## Backend and environments

- Data, auth, storage and Edge Functions belong to the project's **Supabase Backend** app. App features use relationship-scoped tables with row-level security and backend functions; the live name-duel contract is in `docs/backend/contract-name-duels.md`.
- Structured records (diary days, alerts, reminders and more) live in their own tables. Each couple has an engine version: couples on the current app still save them as notes (the backend copies them), and couples moved over with "Move us over" save straight to the tables and use one task/reward engine in both directions. The move is offered only to test couples until the owner opens it after the rebuild review.
- Each screen loads only the data it shows (React Query) and shows a loading state until it arrives; balances always come from the server's ledger sums.
- `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` point DEVELOPMENT, STAGING and PRODUCTION at the persistent development project. Never put a service-role key in the app.
- Web production: https://brazenmalice.quest. Staging: https://7e696bdd7e.draftbit.dev. Store builds and web publishes come from Draftbit **Publishing**; a new Publish is needed to ship changes. The GitHub Actions workflow can also build an installable Android debug APK and keep it as a downloadable artifact.

## Security notes

- **Leaked-password protection: accepted limitation.** Supabase's built-in leaked-password screening (Have I Been Pwned / Pwned Passwords) is available on the Pro plan and above, but this project currently uses the Free plan. This is a documented, accepted plan limitation, not a completed security control. Revisit if the Supabase organization is upgraded. Continue using the available password-strength requirements and other authentication safeguards; do not describe this feature as enabled.

## Standalone dependency foundation

The GitHub app manifest and Yarn lockfile no longer require Draftbit editor packages. The existing build preparation entry point checks the files without rewriting them. Expo Router, NativeWind, Supabase and TanStack Query remain in place. Native connectivity informs query retry and polling backoff. Performance 3.0 also introduces account-scoped encrypted offline summaries, studio drafts and a queue for eligible mutations; not every feature or mutation is available offline. Draftbit-hosted web URLs and publishing ownership remain separate migration work.

## Build an Android APK on GitHub

The **Android APK** workflow is manual only. In GitHub Actions, dispatch the workflow with `confirm_build` enabled; it checks out `App` and verifies the development backend before building. Do not start native builds without explicit approval. Before the first build, add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` under the repository's **Settings → Secrets and variables → Actions**. The workflow uploads an artifact named `brazenmalice-android-apk` and also creates a GitHub prerelease containing the debug APK. Download it from the successful workflow run's **Artifacts** section or the matching prerelease. It is a debug APK for testing, not a Play Store release.

For the separate `devapk` EAS profile, set the EAS Preview file variable `BRAZEN_DEV_GOOGLE_SERVICES_FILE` to a Firebase `google-services.json` registered for `brazen.scott.dev`. The app config validates the Android package name. Without that file the dev APK still builds, but Android remote push is disabled. The older `BRAZEN_DEV_GOOGLE_SERVICES` variable remains accepted as a validated fallback.

## Test as a couple

1. Create the Husband account, then create the relationship and copy the code.
2. In a separate browser or device, create the Wife account and enter the code.
3. As Husband, set a Good Girl task, a reward and a penance. As Wife, complete the task, then claim the reward once you have the points and mark it done.
4. As Husband, approve the task with feedback, then leave feedback on the reward and mark it complete (until backend task 3fb9429e33 lands: mark it delivered); check Points history on both sides.
5. Write a love note and a diary day from each account, and check both partners see them.
6. Use disposable accounts only. Leaving closes the space for both partners.

## More documentation

- `CLAUDE.md` / `AGENTS.md`: stack, conventions, data rules.
- `docs/features.md`: how each feature works.
- `docs/backend/`: backend contracts and Scott's function.
- `docs/HISTORY.md`: product decisions.

## Native runtime compatibility

- The current branch upgrades to Expo SDK 57, React Native 0.86.3, Reanimated 4.5.1 and Worklets 0.10.1. Expo Doctor passes all 21 checks.
- The dev APK uses version/runtime 6.0.56; the legacy dev OTA and standard configuration use 6.0.55. Native capabilities require a compatible installed binary. Do not send native-dependent updates to older runtimes. See `app.config.js` for the authoritative mapping.

## OTA release safety

- Pushes to the `App` branch publish compatible Android updates to **preview only**.
- Production OTA publishing is an explicit manual workflow dispatch. It requires separate `PRODUCTION_SUPABASE_URL` and `PRODUCTION_SUPABASE_PUBLISHABLE_KEY` GitHub Actions secrets, plus preview credentials, and fails closed if the production URL matches preview.
- Do not configure production secrets with the development project's credentials. Keep production publishing blocked until the separate production Supabase project is active, migrated, and independently verified.


## Privacy and data safety

- [Privacy policy draft (not approved for publication)](docs/privacy-policy.md)
- [Data inventory and release verification checklist](docs/data-inventory.md)

These are engineering review documents, not a legal compliance certification. Complete the publication checklist and obtain legal review before publishing the policy.

### Stability & Performance 2.0
App centre on Home includes pending approvals, local authorized title search and aggregate diagnostic measurements. Dashboard widgets can collapse; optional local text drafts and scoped editor refreshes reduce interrupted-work and loading friction. Native Firebase changes still require a separately approved APK.

### Brazenverse (testing)
Open Home → Brazenverse to explore six worlds, collect cosmetic companions, try optional daily adventures, and send beta feedback through the shared Bug log. Shared constellation progress is derived from existing authorized love notes. Cosmetics stay on the device; no real points or pet tokens are spent.

### Widget layouts
Use Arrange widgets on the converted dashboard/overview sections. Move, hide, choose compact/half/full-width, restore defaults and save. Preferences are per device and account; critical safety, navigation and form controls are not customizable. Further screens will need explicit widget slots.

## Performance 3.0 development release candidate

Consolidates the Draftbit dependency cleanup with Midnight Studio, shared timers and matched local audio, encrypted offline summaries and eligible mutations, performance tuning, original audio download manager, and dependency inventory. Development backend only; physical device tests intentionally deferred. Existing native app version/runtime mapping remains unchanged. See docs/plans/live-play-midnight-studio.md for limits and database migrations.

### Performance 3.0 release reconciliation (December 12, 2026)

- EAS Android `devapk` build `4abb1150-589a-429d-94f9-42a755322dbc` finished successfully from commit `9b8383934bf5df6f80ae4eb5abc3e5cd386a6c44` (version/runtime 6.0.56). [Build record](https://expo.dev/accounts/almc00039s-team/projects/alan-man/builds/4abb1150-589a-429d-94f9-42a755322dbc).
- At review, `App` head `5cad9719cec69101333b0d01985ce937c195f945` was five commits ahead of the APK; push quality gates and OTA workflow reported success. This does not prove installed device adoption or feature acceptance.
- Sentry PR #52 is separate and diverged; reconcile its migration inventory with `App` before merging. Its native runtime must be reviewed independently. Do not assume Sentry is included in the Performance 3.0 binary.
- PRs #48 and #47 require reconciliation against current performance changes. PR #46 (LogRocket) remains blocked on dependency and privacy checks. Track remaining acceptance in #35.
- No new APK build, production deployment or physical-device verification performed in this reconciliation.

## December 13 release checkpoint

See [release readiness and runtime matrix](docs/release-readiness-2026-12-13.md) for consolidated source, pending native acceptance and backend release gates. The previous Performance 3.0 APK does not contain the integrated Sentry/guidance native runtime; use the manual development APK workflow only after build approval and quality checks. Do not publish a newer native bundle to the standalone Sentry runtime. The archived audit describes historical source, not a completed device walkthrough.

## Our Little World

The Lair and pet menu open /pet-world. BrazenMalice BE uses shared play. Other backends default to practice. See [pet world rollout and backend contract](docs/backend/pet-world.md) for the shared flag, staging checks and separate backend handoff.
