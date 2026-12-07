# Guided Live Flow — implementation plan (not deployed)

## Goal and constraints
Build a polished couples' guided experience, not a DJ interface. Keep the existing theme, relationship identity, Live session authorization, and backend project. Reuse compatible contracts; no production changes or new native dependencies without review. This is a proposal, not functioning code.

## Existing source
- components/bm/live.tsx and lib/bm/live.ts: live sessions, invite/join, event feed, role changes and stop.
- components/bm/guided-experiences.tsx: local same-device readiness buttons, presets, custom text, manual next, total timer, pause on blur/background, external music links. Not authenticated two-device agreement or a shared per-chapter clock.
- lib/bm/library.ts: card browsing, favourites, Toy Box ownership, custom entries and dice. No verified ecommerce checkout; reuse library rather than assume a store exists.
- components/bm/voice-labs.tsx and supabase/functions/preview-character-voice/index.ts: fictional character voices and short private previews; preview endpoint deletes old preview files and is not a streaming narration contract.
- expo-haptics already in package.json; native expo-speech not listed. Native TTS would need version/lockfile compatibility and possibly a rebuilt APK. No assumption that current APK contains it.

## Experience flow
1. Lobby: app-led, partner-led, approved random, saved, create. Compact screen; existing Live invitation available.
2. Builder: choose approved library entries, custom chapter labels, duration, order, optional accessories from Toy Box, narrator, local haptics, accompaniment and check-in cadence. Review total duration and all possible random choices before starting.
3. Independent acceptance: each authenticated partner confirms the exact version; material changes invalidate acceptance. Single-device prototype clearly distinguished from verified two-account consent. Never infer consent from points, role, prior approval or silence.
4. Ready: show exact start/remaining time; test local audio and vibration with opt-in. Start only when both confirmed and present; no autoplay on notification/open.
5. Active: large chapter label, countdown, next preview, change/skip request, quiet mode, optional local rhythmic cues, persistent pause/STOP. Automatically advance only within accepted plan, stop cues while paused. Check-in at agreed interval and gate transitions needing fresh confirmation. No automatic sexual escalation or generation of explicit instructions; user-authored chapter labels remain private and editable.
6. End: quiet recap, optional reflection, save a reusable template separately from session. No penalties for skip, safety pause or withdrawal. Archive only minimal user-approved metadata; don't save audio/private chat by default.

## Three features
- Mutual discovery pool: intersect current preferences, exclusions, approved choices and available equipment. Surprise order generated once per session and shared; no reroll outside pool without agreement.
- Eyes-free companion: optional spoken generic transition and countdown cues, encouragement, local haptics with distinct check-in/pause signals. Manual/tap tempo as supporting option only. Phone vibration is a cue, not automatic control of another person's device. Music service links do not imply audio beat detection or playback control.
- Replayable chapters: custom durations, order, optional items, checkpoints and aftercare. Template changes never overwrite active immutable session. Reconfirm on replay.

## State and backend
States draft -> proposed -> both accepted -> ready -> running -> paused/check-in -> running or ended. Ended terminal. Each chapter uses absolute server timestamps + remaining duration on pause. Revision ID, session ID and actor identity bind agreement; server-authorized transitions, idempotent writes, stale revision rejection. No progress while backgrounded/disconnected; resume only after fresh check-in and server state. STOP immediately cancels local timers, speech queue, vibration and optional external outputs; shared stop uses existing endpoint and clearly reports unconfirmed remote stop. Reject late events, no auto restart.
Existing live event protocol must be tested for structured plan support before choosing typed extensions vs minimal additive reversible migration. Never encode privileged control in unrestricted chat or weaken RLS. No backend mutation until reviewed. Keep user preferences and shared session plans separate; do not silently repurpose account/voice-profile settings.
For narration: compare local native TTS (privacy, offline, APK requirement) against an optional server-side fictional voice service (pre-generation, cost, consent, short-lived signed audio). No third-party transfer of private plan text by default. Cancel stale playback and prevent late audio. No cloning without owner-approved verification. No automatic purchase, explicit content generation or remote device activation.
Library bridge: use existing entry IDs, favourites and Toy Box. Inventory selection does not initiate a purchase. Wishlist and external shop integration separate, if explicitly needed.

## Testing and deployment gates
Unit tests: timing, pause/resume remaining, end vs pause, deterministic order, empty pool, stale revisions, double tap, consent changes, no progress after stop, no replay of expired requests. Paired Android and iOS: slow network, offline, reconnect, background, screen blur, app death, mute, unavailable audio/haptics, accessibility, screen sizing, device ownership, account switching. Verify both accounts independently accept, neither can impersonate the other, safety exit always works. Test owned item lookup, deleted library entry, exclusions, saved templates. Verify no auto purchases, no new RLS exposure, no unexpected external calls. Performance: measure transition drift and delivery delay, avoid needless polling; local stop cancels immediately independent of network. Existing quality gates plus device evidence before App merge or OTA; native modules require compatible rebuilt binary. No implementation or tests completed in this planning commit.

## The Velvet Room — experience design expansion
Brand: The Velvet Room, under Live Play / After Dark. Reuse existing theme tokens, Playfair Display/Inter typography, wine, charcoal and champagne accents. Keep original navigation outside active mode. Large readable type, dark low-distraction screen, reduced-motion setting, no forced dimming, no hidden safety exit. Do not change global theme or data schema as a cosmetic requirement.

### Product surfaces
| Surface | Behavior | Implementation target |
| --- | --- | --- |
| Velvet lobby | Resume lobby, app-led/partner-led/approved surprise, create/replay, recent templates collapsed | Existing guided-experiences / live lobby |
| Sealed Invitation | Inviter builds draft; recipient reviews all eligible chapters, duration, boundaries and equipment; may accept, decline, propose edits. Reveal only the ordering as a surprise, never undisclosed activities. Expire stale invitation; no automatic joining. | Existing authenticated live invite plus verified revision-bound plan contract |
| Our Secret Collection | Each partner independently marks interest; reveal mutual matches only. Do not read another partner's private answers through a client filter; check existing RLS and implement privacy-preserving server matching if needed. Exclusions take precedence; no inferred consent. | Existing library/favourites and preference infrastructure, with reviewed server contract if necessary |
| Preparation checklist | Confirm selected equipment is available, check comfort, audio output, privacy and optional duration. Each user chooses device audio/haptics independently. | Toy Box ownership lookup, local preferences, existing Live ready state |
| Active theatre | Current chapter title, accessible countdown, optional next preview, local mute, pause, next request and always-visible stop. Generic spoken notices and encouragement; no explicit generated instructions. Auto-progress only on agreed non-escalating timeline. | LiveScreen compact active panel, shared clock/state contract |
| Silent theatre | Same controls with minimal text and optional vibration cues, no flashing animations, no hiding stop. | Local haptic opt-in, reduced motion |
| The Night Remembers | Private post-session ratings for atmosphere, pacing, narration and comfort. User chooses what to share. Optional save as reusable template; no engagement score or penalty for pause/skip/stop. | Local preferences or separately reviewed storage, existing recap only where compatible |
| Collection bridge | Browse library categories, mutual favourites, owned Toy Box and custom equipment; prepare selected items. No checkout or external storefront claimed without verification. | lib/bm/library.ts, existing library screen |

### Narration and cue settings
Velvet = warm, measured; Authority = clear and composed; Mystery = playful and understated; Silent = visual only. Provide optional volume/mute, generic countdown milestones, chapter-start/end notices, check-in and end-of-session notices. For example: "One minute remaining", "Ready for the next chapter?", "Take a moment to check in", "Your evening is complete." Only the owner enables voice output on their device. Avoid transmitting private plan text to a third party by default. No queued announcements survive pause, mute, stop, session switch or background.

### Implementation order
1. Audit and fix existing stage pause/resume/expiration, app lifecycle and safety stop paths. Write deterministic clock tests.
2. Implement compact themed lobby/builder and preparation checklist using existing UI primitives. No new backend permissions.
3. Verify shared plan/approval contract; introduce a reviewed, additive migration only if existing API cannot bind both independent approvals to an immutable revision. Test cross-account isolation.
4. Add automatic chapter timing, local voice/haptic opt-ins and synchronized pause/stop. Test unsupported hardware and native build compatibility before choosing OTA.
5. Wire library and owned-item selectors, privacy-preserving mutual discovery, sealed invitations, and reusable templates.
6. Add private feedback, optional archive and accessibility/performance polish; full paired-device QA and review before publishing.

### Additional acceptance criteria
- An invitation cannot hide any proposed activity or permission from its recipient; surprise is limited to accepted ordering.
- Private unmatched interests cannot be retrieved by another account, including through RPC or realtime payloads.
- Device-local narration mute, vibration opt-out, pause, and stop never depend on the partner or on network success.
- Recap and templates have separate retention; withdrawing agreement does not affect points/accountability.
- All new text, themes and controls remain accessible at large font sizes and reduced motion.
- New optional external media cannot start without local permission and existing audio is released when leaving the experience.
- QA evidence includes commit, build ID, two roles, reproduction steps, expected/actual and result. This expansion is design only; implementation and device validation are outstanding.

## Our Nights — optional session memories, conversation and photos
Make the existing Live recap an optional keepsake rather than mandatory history. A session ending must not automatically publish a keepsake.

- At the end, offer "Keep this memory", "Decide later", or "Don't keep a keepsake". Explain what existing operational records already persist separately from this optional feature. Do not promise deletion of existing records unless verified against the current backend.
- Shared keepsake contains only approved fields: title, date, optional duration, selected chapter names, optional notes, and participant-approved attachments. Private drafts and feedback are separate and never shared by default. Each participant must independently agree to the shared version before publication; new sensitive attachments need their own approval.
- Each saved shared session has a detail screen with a conversation thread, comments, replies, optional reactions, and individually selected photos. A photo can be added using the existing camera/gallery permission-on-tap flow; show a preview and require explicit send/share. No automatic capture, recording, uploads, screenshot monitoring or gallery scraping. Do not collect intimate media by default or show media thumbnails on notifications or lock screens. Do not send private media or comments to AI or third parties by default.
- Reuse verified private Live media storage and existing signed URL utilities where compatible; separate draft/shared/solo ownership, validate membership and attachment paths server-side, and enforce author-only editing/removal and authorized reads. Support removal requests, unsharing and deletion with clearly described effects and retention limits; remove access to affected shared attachments and invalidate future URL issuance. Existing signed URLs may remain valid until expiration. Never claim screenshots or previously downloaded copies can be recalled.
- Keep the session thread separate from Stranger Chat and its nightly purge. If the existing Live recap API cannot support new comments or optional retention, design a minimal additive, reversible contract with explicit authorization, rather than repurpose unrestricted notes or change production backend during planning.
- Archive navigation: recent saved memories, search by date/title, filter Solo / Together / Favourites, optional tags, collapsed older months, paginated results, thumbnail-free default and individual attachment loading. No automatic replay on opening a memory. Start again from a separately saved template with new agreement.

## Solo Velvet Room
A separate entry labelled "Just me" in the lobby, not a fake partner session. No requirement for a linked partner, no simulated second acceptance, and no remote device commands, invites, partner notifications, or relationship-level participation metrics.
- Allow personal chapter selection, user-authored labels, a timer, optional generic voice announcements, optional local haptic reminders, manual next, pause, skip and immediate stop. Reuse local clock and lifecycle guards; stop output on blur, background, session end or account switch.
- Offer private reflection, optional save and personal favourite templates. Local-only memory is preferred initially; clearly describe any cloud sync before enabling it. Do not store solo history in a shared relationship-readable profile, notes or live recap. Private cloud storage would require owner-only RLS and explicit tests before deployment.
- Offer an intentional share action for a selected non-sensitive summary, with preview and recipient confirmation; never share a solo session, photo, or private note automatically. No penalties, points or mandatory reporting for solo use.
- Personal media handling: avoid automatic capture; if supported, explicit selection, preview, opt-in retention and owner-only access. Provide removal and storage controls.

## Additional acceptance tests
- Both partners can finish without saving a shared keepsake; one decline or unanswered approval prevents shared publication. Saving a template does not save the session or its media.
- Comments/replies and approved attachments remain linked to the correct saved session, with pagination, author permissions, expired URL recovery, upload failure/retry and duplicate-send tests.
- Third-party, former partner and nonparticipant accounts cannot read comments, photos, private drafts or solo records, including direct storage paths or Realtime subscriptions.
- Solo mode starts without a partner, never sends partner events or writes shared accountability records, and works with voice/haptics disabled. Test account switching, local storage errors, offline use and stop/pause.
- Verify deletion, unsharing, sign-out and relationship closure behavior; no claims of complete erasure until storage and retention behavior are tested.
- This is a design extension only. Existing recap retention, storage permissions and new persistence contracts need verification; no runtime implementation or deployment is claimed.

## Modular chapter library and partner-led experience
Offer three explicit modes in one Velvet Room lobby: Guided (automated agreed timeline), Partner-led (human-managed shared timeline), and Solo (local, private, independent). Reuse the existing Live invite, role switch, event feed, and stop path when compatible. No simulated partner consent.

### Chapter builder
Display compact, reorderable optional sections: Atmosphere, Warm-up, Foreplay, Discovery, Main experience, Change of pace, Mystery chapter, Climax & wind-down, Aftercare, Reflection, and user-defined sections. These are organizational labels, not scripted sexual instructions or required milestones. Each chapter may have an editable title, duration or untimed setting, approved library entry IDs, optional owned Toy Box items, atmosphere and narration preferences, optional generic cue settings, notes, and next-chapter/check-in behavior. Support duplicate, remove, reorder, save template, reset and preview total duration. All possible selected entries, including random choices, must be reviewable by both participants before approval. Library selection should use stable existing IDs rather than duplicate descriptions; missing or excluded entries require review. Never require a particular outcome or continuation when a timer expires.
 
### Partner-led mode
A compact leader screen manages the shared chapter timeline, timer start/pause, remaining-time requests, next/previous chapter suggestions, role handover, check-in and private messaging. The recipient sees current agreed state, incoming changes, time remaining and local sound/haptic preferences. Pace changes are communicated as requests, not direct activation of another person's device. Generic timekeeping and status cues may be enabled locally. Material changes to the accepted plan require a fresh independent confirmation; no silent overrides or auto-escalation. Both partners have immediate local pause and STOP, independent of leader role, network or permissions. Use shared authoritative timestamps for agreed timing, not client-only countdown assumptions. Support elapsed/remaining display and optional untimed chapters. Timer expiry announces completion and allows a check-in; no compulsory progression or completion target.
 
### Engineering and acceptance
Keep manual and guided transitions on one revision-bound session state machine; distinguish proposed, accepted, running, paused and ended states. Test stale/duplicate requests, conflicting timer changes, leader transfer, library deletion, disabled sections, untimed chapters, no eligible entries, disconnection, backgrounding and independent stop. Verify optional memory and solo records remain separate from shared accountability. No new backend changes, runtime implementation or deployment in this planning update.

## Cross-app integration and release acceptance matrix
Treat all new functionality as part of BrazenMalice, not independent demos. Current baseline App 4cf3d3cdfcbdcc5618f6036e0cede1274a031e19 passed hardening workflow 47754981856; this does not establish end-to-end device behavior. Feature PR 33 initially failed TypeScript and ESLint (run 47755153102, job 146416694920) due to duplicate asks declarations in home.tsx; separate branch commit 20dbd4cc076bbb0b2d7c819812494f3c7da6427b fixes the naming conflict pending new CI. The latest previous successful Android OTA observed was 32108ec05d267f2ab890666bf177e4e927d51503, workflow 47754501246; no device adoption is claimed.

| Integration | Required end-to-end acceptance |
| --- | --- |
| Account/relationship | Both roles, invite/join, sign-out, switch account, unlink/relink; no stale partner data or unauthorized access; independent safety controls remain reachable |
| Lair/navigation | Both layouts, deep links, widget hide/reorder/reset, route registration, missing partner, empty data, loading/error/retry, large text and narrow screens |
| Tasks/rewards/points | Create, accept, complete, approve, decline, archive and reverse supported transactions; reconcile actual ledger, assigned user, and displayed counts; prevent duplicate awards and unauthorized writes |
| Accountability | Verify due-date cohorts and actual state meanings against records; handle unassigned legacy tasks, date boundaries, skips, empty denominator, unsupported flows; do not count private solo use, session withdrawal, safety pauses or skipped intimacy |
| Family/profile | Edit own information, view authorized shared contributions, check relationship scope on relinking; no unintended exposure of private information; verify custom fields and completion archives |
| Live/Velvet Room | Guided/manual/solo, independent acceptance, local opt-ins, synchronized timers, role changes, cancellation, disconnected safety, error recovery, no stale events, accessibility |
| Library/Toy Box | Stable IDs, owned equipment, deleted entries, excluded items, mutual matches, authorization, no unwanted shopping or automatic device activation |
| Voice/notifications | Respect mute/permission, preview and stop, no confidential text/thumbnail in push; unavailable service degrades cleanly; no automatic third-party transfer |
| Memories/media/chat | Optional shared recap, comment/photo access, expiry/deletion, owner isolation, private solo history; preserve Stranger Chat retention and boundaries |
| Settings/editor | Save success/failure, permission scope, persistence, restore defaults, no overwrite after failed load; cannot hide safety or account exit controls |
| Scott/MCP/backend | Audit actual exposed tools, user and relationship scoping, read/write allowlists, no private session or media access by default, no service-role credentials in clients |
| Performance/release | Measure cold/warm start, query and realtime behavior, rendering, archive pagination, audio lifecycle, memory use; test app foreground/background, poor network, offline, low-end Android, Expo compatibility, rollback and installed version |

### Required evidence for each function
Maintain a route/action inventory from actual code, including each visible control, disabled/empty state, permission gate, backend operation, expected and observed results, build/commit, test fixture, and a clickable CI log or reproducible device test. Mark planned, implemented-unverified, passed, failed or blocked explicitly. Automated unit/type/lint/migration/Expo checks supplement, not replace, paired-device tests and live backend authorization checks. Before any merge or publication, review diffs against latest App, preserve existing data and approved functionality, and verify rollback. No claim of complete functionality until all relevant tests pass. Do not change production Supabase or publish an APK/OTA solely because this document exists.
