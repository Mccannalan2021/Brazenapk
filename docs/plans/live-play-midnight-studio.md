# Midnight Studio phase 1

- Custom timeline: individual prompt cards, minute/second duration, role color, move, duplicate, remove, deadline-based auto advancement, pause/re-confirm, skip, restart, extend and stop.
- Library: 100 original activities in 10 categories, each with 3 partner variants (300 entries). Search and import copies. Private saved prompts use existing account-scoped preferences merge after the proposed migration is reviewed/applied. Cross-device simultaneous editing is not transactional.
- Audio: local audio import and in-app looping playback via the already-installed expo-video. No external audio upload. Backgrounding/navigation pauses playback. Narrator selection is metadata for AI voices; local narration file attachments play during their assigned steps with volume and music ducking; no realistic voice clips bundled yet; five original 12-second loopable music tracks are bundled and 45 eight-second original variations are generated offline and cached on selection. Voice Studio entry reuses existing private Voice Labs flow and adds descriptive voice controls, with provider credits only on explicit user action.
- Performance: filtered library is memoized and rendered in pages; deadline-derived countdown updates only while active; audio mounted only when selected. The wider Performance 3.0 plan is not complete.
- No native dependency changes, build or deployment. Proposed migration needs review; do not apply to production automatically.
- Device acceptance: import an audio file and verify play/pause/volume, timer auto advances, background/blur stops playback, both partners can pause/stop, solo readiness works, switch accounts and ensure private library is isolated. Verify migration and RLS using non-production accounts.

The proposed migration is kept in `docs/plans/sql/live-play-private-prompt-preferences.sql` until approved and applied in a verified environment. Do not add it to the active migration inventory before then.

Phase 2 adds 10 built-in editable sequences, favourites and partner filters, private sequence storage proposal, randomization, optional vibration, 50 original ambient loop choices and local narration attachments. These recordings are session-only, not uploaded. Device tests are still required. Full AI narration, dual-device sync, secure offline private data and remaining app-wide performance upgrades are not complete.

Phase 3 expands the catalogue to 300 distinct original non-explicit activities (900 partner-specific entries, preserving prior IDs). Adds bulk imports, compact editors, optional transition confirmations, timeline repeat, narrator metadata override, random ambient selection and memoized playback/filter work. No manual verification was performed on these changes at the user's request. Automatic paid AI speech, database activation and dual-device control remain pending.

Phase 4: bounded serial background audio generation, ordered multi-selection imports, single-step removal undo, bulk duration scaling, full-session review and total remaining countdown. No manual tests run. Narration files remain local/session-only; production data and deployments untouched.

Phase 5 adds account/relationship-scoped, memory-only editor draft recovery across navigation. No playback, readiness, recordings or active timer state is restored. Auth and relationship transitions clear the draft; stale writes are rejected by a scope generation. This is not encrypted persistent offline storage. Manual verification was not performed.

Phase 6 refreshes the private library on navigation focus (including return from Voice Studio) and on demand, coalesces overlapping reads, rejects stale reads during mutations, scopes Voice Labs state to account and relationship, and pauses voice previews on blur or background. No manual checks performed.

Development migration 20261213042151 applied to the documented BrazenMalice BE project. The live function preserves its empty search path, server cleanup path and own-member restriction. Production remains pending review. The SQL proposal is superseded by the recorded migration.

Phase 7 adds optional native-only AES-GCM encrypted studio snapshots with a device-keystore-protected key, bounded payload, two-slot commit, scope check and best-effort cleanup on signout or relationship transition. Offline browsing/import is read-only until the server is available. Manual save/restore only; not full app-wide offline storage. No private audio, timers, or readiness persisted. Native testing pending.

Development migration 20261213042347 activates a two-phone shared timer. It sends durations and timer state only; no prompt text or audio. Each step requires fresh independent readiness, either phone may pause or stop, and expired steps require explicit advance. RLS and no anonymous read/execute or direct authenticated update confirmed from schema metadata. Production, two-device tests, automatic narration and full private prompt synchronization remain pending.

App-wide query changes: native online/offline awareness, bounded jittered retry backoff, coalesced account refreshes and reconnect reconciliation. Shared timer commands can queue behind an in-flight read; stop is prioritized. These changes are source-level only and manual device verification is pending.

Additional performance pass: notification cleanup order preserved; device-local Performance Command Centre with mode-specific feed/list budgets, aggregate network/query counts, JS scheduling lag and anonymous timing export. Optional greeting/cast startup deferred and isolated; manual recovery toggle leaves critical hosts enabled. Shared countdown beeps support local per-step overrides; only the host's matching timeline supplies the default. Data query hooks use narrow identity subscriptions. Not a full app-wide cache, crash recovery, or device benchmark. No new native dependencies or deployments.

Memory guardian: explicit release of unobserved idle query entries and iOS memory-warning handling. No active/paused requests, files or server records are removed. Preference buttons retain immediate local feedback with per-field in-flight locks and account scope checks; server errors roll the overlay back. No generalized offline mutation replay.

Shared timeline migration 20261213043852 applied to development. Explicit opt-in shares bounded step text, role, duration, beeps and original catalogue track ID. Ended sessions clear the payload; imported files and private voice recordings are not uploaded. Shared original music seeks to the step's server-derived elapsed time; device testing required.

App-wide offline foundation: encrypted versioned device record database (AES-GCM, secure key, two-slot atomic commit), scoped to validated account/relationship, opt-in read-only summaries from Tasks, Rewards, Activity, Love notes and Inbox. No hydration of security-sensitive server state. Synchronization Centre exposes bounded own display-preference queue with compare-and-set replay, conflict handling, discard and explicit clear. This is a file-backed encrypted store rather than a SQL database; other mutations and full offline app navigation are not supported yet.
