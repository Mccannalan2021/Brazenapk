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
