# Scott.AI — Backend handbook

Last updated: **Oct 15 2026** (v5 section below), after a full live test pass of the mobile app against DEVELOPMENT.

This is the single place to read before working on the **Supabase Backend** app (id `ab508534b7`).
It lists what already works, then everything the backend still needs to build, in priority order,
with the exact contract the mobile app is already coded against. When a backend piece ships, the app
switches it on by itself — no app change needed unless noted.

- Development target: persistent `draftbit-development` → project ref `ponctxvihhgtkxeyczcu`. (moved from the old ref dihflicjkgyqzdivsqki around Oct 19 2026; same data).
- Production target (not configured yet): `qpvtzwxqogklwpdkwknc`.
- Mobile app id: `a461e2d45e`. Web preview origin: `https://a461e2d45e.draftbit.page:5101`.
  Published web: staging `https://7e696bdd7e.draftbit.dev`, production `https://dbd48f6900.draftbit.dev`.
- Deep links: `brazenmalice://` (canonical) and legacy `brazenmallice://` (keep for old auth emails).
- Scott's full Edge Function source: [bm-host.md](./bm-host.md).
- Mobile contract for live name-duel sessions: [contract-name-duels.md](./contract-name-duels.md).

Ground rules for every item below
- Build and test in **DEVELOPMENT first**. Never point the app at production until verified.
- Everything is **relationship-scoped**: only the two *active* members of a relationship may read/write it.
  Closed relationships (`bm_relationships.closed_at`) and former members lose access.
- RPCs: `security definer`, `set search_path = public` (or empty), derive the caller from `auth.uid()`,
  derive the role (husband/wife) from `bm_members` — never trust a user id or role sent by the client.
- Storage buckets are **private**. Reads go through short-lived signed URLs (app requests 5 minutes).
- Leaving a relationship and deleting an account must clean up the new tables/objects too
  (extend `bm_leave_relationship`, `delete-account` and `bm_owned_storage_objects`).
- Service-role keys and API keys live only in backend secrets, never in the app.
- When a missing RPC returns PostgREST `PGRST202` / a missing table returns 404, the app shows a
  friendly "being set up" notice and disables the action. Keep names exactly as written here.

---

## v5 directive (Oct 15 2026) — backend work, task 8b9d2b3919 — SHIPPED to DEVELOPMENT (migration 20261015020938; bm-host synthesis mode deploys with the next Backend publish)

The app is built against these contracts and switches each one on by itself when it ships.
Full detail is in the task description; summary:

| # | Piece | App today |
|---|---|---|
| 1 | `bm_points_adjust(relationship_id, kind bonus\|penance\|correction, amount, note, idempotency_key, source_ref)` + ledger columns `note`, `idempotency_key` (unique), `authorized_by`, `source_ref`; reasons `bonus`, `penance_deduction`, `correction`; UPDATE/DELETE trigger rejects edits | Bonus / Correction (Points history) and "Dock N pts" (Penance) show "almost ready" (PGRST202) |
| 2 | `bm_complete_punishment` accepts NULL proof | Sends nulls without a photo; shows "photo still required for now" if rejected |
| 3 | On Ice: deleting open future occurrences when a habit is paused; materialise on resume | App already hides them |
| 4 | `bm_notify_partner` kinds: quote, quote-reply, house-rule, scott-report, us-entry, bug-report, penance-review | Partner sees them in-app (Lair "Needs you", /questions, /us…) without an inbox item |
| 5 | Mutual logout: `space_dissolved` broadcast on private topic `bm-rel:{rid}` + revoke both members' `auth.sessions` in `bm_leave_relationship`; realtime RLS for that topic | App polls membership every 10 s and signs out with the closed-space notice |
| 6 | `bm-host` `mode: "synthesis"` (Husband only, report prompt) | Works today through the normal chat prompt (verified Oct 15: four-section report, no edits) |
| 7 | Optional: skip activity rows for internal note types; relax honorific checks | App filters / stores custom titles in desire_map answers |

New structured `bm_notes` types written by the app (all JSON `{type, version: 1, …}`, both members read, author-only edits):
`submission` (Good Girl reflection/photo), `penance-submission`, `penance-review`, `house-settings` (Husband's economy / penance calibration / pet tuning / reward streams — one row), `house-rule`, `us-entry`, `scott-report`, `quote`, `quote-reply`, `bug-report`, `bug-status`.
Optional photos for these use the existing private `bm-permission-proof` bucket (path `{rid}/{uploader}/{uuid}/photo.{ext}`).

---

## 0. Test results — Oct 9 2026 (live DEVELOPMENT, disposable linked Husband + Wife, all removed afterwards)

Every screen (32 routes × both roles = 64 loads) opened with **no crashes**. The only failed network calls
are the missing backend pieces listed in §2.

Working end to end today:

| Area | Result |
|---|---|
| Sign up / log in / welcome / reset screens | ✅ |
| Partner code create + join, connected dashboards | ✅ |
| Rituals: Husband creates in editor → Wife submits → feedback required → approval awards points (40) → Wife sees verdict | ✅ |
| Rewards: create → Wife claims → Husband marks delivered | ✅ |
| Penance: create → Wife uploads photo proof (`bm-penance-proof`) → Husband opens signed image | ✅ |
| Love notes: Wife writes, Husband reads, Husband's edit blocked by RLS | ✅ |
| Diary/history activity feed | ✅ |
| Profile + titles (Wife picks Sub / Sir), Husband can't change her titles (RLS) | ✅ |
| Desires: both rate, "You both want this" shows the match | ✅ |
| Body list, Preferences save | ✅ |
| Partner check-in (mood, wishes) both directions | ✅ |
| Shared calendar entry, shared diary entry + partner feedback | ✅ |
| Permission requests: full loop (ask → yes → he asks → she picks spot → written proof → she sees it) | ✅ after fix below |
| Pet naming, Husband sees pet; Free use switch (Wife only, Husband read-only, his write denied) | ✅ |
| Cross-relationship isolation (outsider reads 0 rows from 8 tables + profiles) | ✅ |
| Wife cannot insert rituals (RLS) | ✅ |
| Logout returns to login; private routes stay protected | ✅ |
| Waiting on backend (shown honestly, nothing saved): Scott, Notify partner, Get Pregnant, Contraception, Media | ✅ gates |

**Bug found and fixed in the app during this pass:** the Permission screen used to decide that photo proof
was available by listing the `bm-permission-proof` bucket. Supabase returns an empty list with *no error*
for a bucket that doesn't exist, so the Husband was told to add a photo that could never upload and was stuck.
The app now waits for an explicit backend flag instead: `permission_proof_available` (see §2.3).

Still failing on the backend side (confirmed today):
- `bm-host` → **404** (not deployed).
- `notify-partner` → **404** (not deployed).
- `delete-account` browser preflight from the preview origin → **403** (origins not allowed).
- RPCs missing: `bm_partner_alert_capabilities`, `bm_register_partner_alert`, `bm_pregnancy_status`,
  `bm_set_pregnancy_choice`, `bm_contraception_status`, `bm_propose_contraception`, `bm_review_contraception`,
  `bm_delete_body_media`. Table missing: `bm_body_media`. Buckets missing: `bm-alert-proof`,
  `bm-permission-proof`, `bm-body-media`.

---

## 1. What already exists in DEVELOPMENT (don't rebuild)

Tables: `bm_profiles`, `bm_relationships`, `bm_members`, `bm_partner_codes`, `bm_habits`,
`bm_habit_occurrences` (with review columns), `bm_rewards`, `bm_reward_claims`, `bm_punishments`,
`bm_punishment_completions` (with proof columns), `bm_notes`, `bm_activity`, `bm_points_ledger`,
`bm_notifications`, `bm_intimacy_profiles` (incl. `role_title`, `husband_title`, `desire_map`, `body_map`).

RPCs: `bm_create_relationship`, `bm_join_relationship`, `bm_regenerate_partner_code`, `bm_leave_relationship`,
`bm_relationship_context`, `bm_dashboard`, `bm_refresh_habits`, `bm_complete_habit`, `bm_review_habit`,
`bm_claim_reward`, `bm_fulfill_reward`, `bm_complete_punishment`, `bm_mark_notification_read`,
`bm_points_balance`, `bm_owned_storage_objects`.

Buckets: `bm-avatars` (2 MB images), `bm-penance-proof` (50 MB photo/video). Edge Function: `delete-account` (v3).

These features need **no backend work** — they live in existing tables and are protected by existing RLS:
- Shared diary, calendar, partner alerts v1 (legacy), permission requests: `bm_notes` rows whose `body` is
  versioned JSON with `type` = `experience`, `experience-review`, `calendar-entry`, `partner-alert`,
  `permission-request`, `permission-answer`, `permission-report`. Ordinary love notes are the rows without these.
- Check-ins, free use, pet, "Let Scott tempt me": keys inside the author's own
  `bm_intimacy_profiles.desire_map.answers`, prefixed `check_in:{relationship_id}/…`.

Tasks that are **deployed and verified** and can be closed: 6fafcead18 (profiles), d87d271aa2 (ritual review),
966bfd7d49 (penance proof), d055211d38 (desire_map), 6ee1d58cf9 (titles).

---

## 2. To build — in priority order

### 2.1 Scott, the AI host — `bm-host` Edge Function  ·  task c92d35252e (+ a75b6392ad for the key)
Biggest visible gap: every Scott entry point (Home card, Me tab, Partner screen, Wife's first landing after joining)
currently says "Scott hasn’t moved in yet".
1. Add backend secret `ANTHROPIC_API_KEY` (create at console.anthropic.com, set a monthly spend limit).
2. Deploy the complete source in [bm-host.md](./bm-host.md) as `bm-host`, `verify_jwt = true`.
3. Smoke test one turn with a dev account. The app needs no changes.

### 2.2 Web account deletion — `delete-account` CORS  ·  task 330da9eb36
Set `BM_ALLOWED_ORIGINS` to (comma-separated):
`https://a461e2d45e.draftbit.page:5101, https://7e696bdd7e.draftbit.dev, https://dbd48f6900.draftbit.dev`.
Keep JWT caller verification and the exact `DELETE MY ACCOUNT` confirmation. Today the browser preflight returns 403,
so deleting an account from the web app fails (the app reports the failure honestly). Native is unaffected.
Use the same allowlist for every new Edge Function below.

### 2.3 Capability RPC (one function the app polls for several features)
```
bm_partner_alert_capabilities(relationship_id uuid) returns jsonb
→ { "email_available": bool, "proof_available": bool, "permission_proof_available": bool }
```
- Caller must be an active member of that relationship.
- `email_available`: true only when the mail provider and `notify-partner` are deployed and the partner has an email.
- `proof_available`: true only when §2.4 (alert photos) is fully deployed.
- `permission_proof_available`: **new** — true only when the `bm-permission-proof` bucket + policies in §2.5 exist.
  While false/missing, the Husband sends written proof only. Once true, a photo becomes required.
Ship this first (it can return all `false`), then flip each flag as its piece lands.

### 2.4 Partner alerts with required photo proof  ·  tasks ca5444a43f + 0e64098966
App screen: Notify partner (14 quick events + custom), Alerts log. Currently the Save button stays disabled.
- Private bucket `bm-alert-proof`: 10 MB, `image/jpeg, image/png, image/webp, image/heic, image/heif`.
  Path `{relationship_id}/{author_id}/{alert_id}/photo.{ext}`. Insert: only the author into their own folder while an
  active member; no overwrite. Select: both active members.
- RPC `bm_register_partner_alert(relationship_id uuid, alert_id uuid, event text, description text, proof_path text) returns jsonb {alert_id}`
  - Author = `auth.uid()`. `description` trimmed 1–600 chars. `event` one of the app's keys
    (`masturbation, orgasm, touch, cuddle, kiss, miss_you, thinking, playful, time, support, aftercare, space, talk, custom` — `ALERT_OPTIONS` in lib/bm/alerts.ts).
  - Check the object exists at exactly that author/relationship/alert path.
  - Insert one `bm_notes` row with id = `alert_id`, title = the event label, body =
    `{"type":"partner-alert","version":2,"event":…,"message":description,"notes":"","proof":{"path":proof_path}}`.
  - Idempotent: same alert_id + same author → return it unchanged; never duplicate, never change proof/message.
- Block bypass: a trigger rejecting direct inserts of new `partner-alert` notes (old version 1 rows stay readable).
- Edge Function `notify-partner`, body `{ alert_id | note_id, email: boolean }`:
  - Verify caller authored the note and both are active members; recipient = the other member (never from the client).
  - Accept note types `partner-alert` (version 2 with valid proof) and `permission-request` / `permission-answer` / `permission-report`.
  - Insert one `bm_notifications` row for the recipient: `kind = 'partner_alert'`, `item_type = 'partner_alert'`
    (or `'permission'` for permission notes — the app's inbox opens the Permission screen for these),
    `item_id = note id`, neutral title/body.
  - Idempotent outbox: unique (note, recipient, channel). Retries never double-send.
  - Email only if requested, recipient hasn't opted out, rate limit OK. **Discreet** subject/body, e.g.
    "A private update in Scott.AI. Open the app to read it." Never put the event, message or photo in email.
  - Return `{ logged: true, email_status: "not_requested"|"queued"|"sent"|"failed"|"unavailable" }`.
  - Provider key in backend secrets; CORS allowlist as §2.2.

### 2.5 Permission photo proof  ·  task 3ff8df55e2
- Private bucket `bm-permission-proof`, 10 MB, same image types as above.
  Path `{relationship_id}/{author_id}/{report_note_id}/photo.{ext}`; author-only insert, both members read, no overwrite.
- Then return `permission_proof_available: true` from §2.3. (The app no longer probes the bucket itself.)
- Emails for requests/answers/reports go through `notify-partner` (§2.4).

### 2.6 Contraception plan  ·  task 604ae3bbe3
App: Profile → Contraception. Wife proposes methods ("Ask husband’s permission"); Husband approves or requests changes,
feedback required either way. Approval = agreement on a shared plan, not authority over anyone's healthcare.
```
bm_contraception_status(relationship_id uuid) returns jsonb
bm_propose_contraception(relationship_id uuid, methods text[], note text) returns jsonb
bm_review_contraception(relationship_id uuid, proposal_id uuid, revision int, approved boolean, feedback text) returns jsonb
→ { "proposal": null | { id, revision, methods[], note, status: "pending"|"approved"|"changes_requested",
                         feedback, submitted_at, reviewed_at } }
```
- Methods whitelist: `external_condom, internal_condom, combined_pill, progestogen_pill, patch, ring, injection, implant,
  hormonal_iud, copper_iud, diaphragm_cap, sponge, spermicide, sterilisation, fertility_awareness, withdrawal, none, other`.
  At least one; `none` can't be combined. `note` ≤ 600. `feedback` trimmed 1–600, required.
- Only the Wife proposes, only the Husband reviews. A new proposal bumps `revision`, resets to pending, clears feedback.
- Review must match the current id + revision (reject stale), lock the row, no duplicate reviews.
- Notifications: `item_type = 'contraception'` → Husband on submit, Wife on review.

### 2.7 Get Pregnant (private mutual choice)  ·  task 963f280780
Each partner's choice is **completely hidden** until both choose it.
```
bm_pregnancy_status(relationship_id uuid) returns jsonb
bm_set_pregnancy_choice(relationship_id uuid, selected boolean) returns jsonb
→ { "selected": bool, "matched": bool, "matched_at": timestamptz|null, "plan_id": uuid|null }
```
- Store choices in a table with **no** partner-readable access (own-row select only, or no direct access at all).
  Never in `desire_map`, notes, activity or notifications before a match.
- On the second "yes": lock the relationship, create one `bm_pregnancy_plans` row (husband_id, wife_id, matched_at),
  and two notifications — `kind 'pregnancy_match'`, `item_type 'pregnancy'`, `item_id plan_id` — Husband
  "Get Pregnant request", Wife "Get Pregnant task", body "You both selected Get Pregnant. Talk together about next steps."
- Withdrawal closes the plan; a new match needs both to choose again. Never reveal who withdrew.
- Concurrent taps/retries → exactly one plan and two notifications.

### 2.8 Body media library  ·  task 7e2a506c27
App: Me → Our media (searchable body-part menus for both partners). Upload controls disabled until the table exists.
- Table `bm_body_media(id uuid pk default gen_random_uuid(), relationship_id uuid, subject_id uuid, uploader_id uuid,
  body_part text 1–80, caption text default '' ≤600, storage_path text unique, media_type text check in ('photo','video'),
  created_at timestamptz default now())`.
  RLS: both active members select; insert only with `uploader_id = auth.uid()` and subject an active member; no updates.
- Private bucket `bm-body-media`, 50 MB, jpeg/png/webp/heic/heif + mp4/quicktime/webm.
  Path `{relationship_id}/{subject_id}/{uploader_id}/{uuid}.{ext}`; must match the metadata row.
- RPC `bm_delete_body_media(media_id uuid)` — uploader only; removes row and object.

### 2.9 Auth emails, push, production
- Task 550a0aaca6: signup-confirmation and password-reset redirects for the preview, staging and production `/auth`
  URLs and `brazenmalice://auth` (keep `brazenmallice://auth`); SMTP. Android push: Expo push token table
  (member-scoped RLS), reminder sender honouring `bm_profiles.push_notifications`, revoke on leave/delete.
  Development currently auto-confirms signups.
- Task befeef475e: production project schema/RLS/functions parity, then provide its **publishable** key so the app's
  PRODUCTION env vars can be set and the app republished. Until then the production web app shows
  "missing account connection". Staging uses development data.
- Task 061d4ea7c3 (low): rename the Supabase project to "brazen".

---

### 2.10 Live session videos  ·  task 30c0f2dd38  ·  ✅ DONE Oct 10 2026 (migration 20261010120000_brazenmallice_live_videos; verified live: upload, kind video, duplicate + wrong-mime rejection, partner signed URL, outsider denial, recap videos count)

The /live chat can take a photo, record a video (≤60 s) or pick from the gallery. Photos work today. To switch videos on:
- `bm-live-photos`: allow `video/mp4`, `video/quicktime`, `video/webm`; size limit 50 MB (images stay ≤10 MB, enforced in the send function).
- `bm_private.live_photo_uploadable`: extension group `(jpg|png|webp|heic|heif|mp4|mov|webm)`; path unchanged `{rid}/{sid}/{uid}/{uuid}.{ext}`.
- `bm_live_send_photo`: accept those video mimes, insert kind `'video'` (emoji 🎥); allow `'video'` in the bm_live_events kind check; recap summary gains `videos`.
- `bm_live_catalog()`: add `"media": {"videos": true, "max_video_seconds": 60, "max_video_bytes": 52428800}` — the app enables recording only when `media.videos === true`, so ship this last.

## 3. After each backend deploy — how to verify with the app
1. Tell the mobile app thread what shipped; it re-runs the two-account live test for that feature.
2. Quick manual check in the preview: the "being set up" notice disappears and the action enables.
3. Security checks for every new piece: outsider account gets nothing; wrong role is denied; forged paths/ids denied;
   retry/double-tap creates one record; leaving the relationship removes access.

## Status update — Oct 9 2026 live flow check

Verified working in DEVELOPMENT: Get Pregnant, contraception, partner-alert proof + registration, notify-partner inbox items (alerts and permission), permission proof bucket, body media, delete-account from the preview origin.

Still open:
1. **Scott (bm-host)** — deployed, returns 503 `missing_api_key`. Set `ANTHROPIC_API_KEY` (rotate the leaked key first, task 58f1fe1cbc).
2. **Email delivery** — built and deployed to DEVELOPMENT (Oct 10). Switches on once the owner adds `SMTP_USER` + `SMTP_PASS` (GoDaddy mailbox) to the Supabase Backend app; until then `email_available` stays false. GoDaddy Microsoft 365 mailboxes can't be used (they need port 587, which Edge Functions block). Each user can opt out with `bm_profiles.email_notifications` (Preferences → "Let my partner email me").
3. Android push, auth email redirects (550a0aaca6), production configuration (befeef475e).
