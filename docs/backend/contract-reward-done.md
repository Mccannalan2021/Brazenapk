# Contract: rewards get a "mark it done" step and the giver's feedback

Owner's request (2026-10-24): "Rewards should be claimed, then marked done by the person who claimed it, then sent to the other partner for feedback and to mark it complete." Backend task 3fb9429e33 for the Supabase Backend app (ab508534b7); live on development since backend migration 20261024060000 (2026-10-24; staging/production need a backend Publish). The app switches the new steps on by itself when the claim rows carry `done_at`.

## Lifecycle of a `bm_reward_claims` row (both directions)
1. `claimed` — the assignee claims and pays (`bm_reward_claim`, unchanged). It's theirs to enjoy.
2. `done` — the claimer marks it done, with an optional note (`bm_reward_mark_done`). It goes to the giver.
3. `fulfilled` — the giver leaves feedback and marks it complete (`bm_reward_complete`).

Points move only at the claim. A reward with an open claim (`claimed` or `done`) can't be claimed again until it is `fulfilled`.

## Schema (additive)
- `bm_reward_claims.status` check: `('claimed','done','fulfilled')` (today `bm_reward_claims_status_check` allows `claimed`, `fulfilled`).
- New columns: `done_at timestamptz` (null until marked done), `done_note text not null default ''` (≤ 2000), `feedback text not null default ''` (≤ 2000). `fulfilled_at` stays the completion time.

## RPCs (security definer, `search_path = ''`, `lock_relationship` + `for update` like `bm_reward_deliver`)
| RPC | Who | Result |
|---|---|---|
| `bm_reward_mark_done({claim_id, note})` | the claim's `claimed_by` (else 42501) | `claimed` → `done`, `done_at = now()`, `done_note = left(btrim(note), 2000)`. `done`/`fulfilled`: returns the row unchanged. Activity `reward_done` (item_type `reward`, item reward_id, payload `{title, claim_id, note}`); inbox item for the giver: kind `reward_done`, item_type `reward`, item_id reward_id, "Reward done: <title>" / "She/He marked it done[: “note”]. Your feedback?" |
| `bm_reward_complete({claim_id, feedback})` | the reward's giver (`bm_private.reward_giver`, else 42501) | feedback trimmed, 1–2000 chars (else 22023). `done` → `fulfilled`, `fulfilled_at = now()`, `feedback`. `claimed` → 22023 "Not marked done yet". `fulfilled`: unchanged. Activity `reward_completed` (payload `{title, claim_id, feedback}`); inbox item for the claimer: kind `reward_completed`, "Reward complete: <title>" / "She/He: “feedback”"; marks the giver's `reward_claimed` and `reward_done` items for that reward read |
| `bm_reward_claim` | unchanged | the pending guard covers `status in ('claimed','done')`; message stays "This reward is already pending delivery" |
| `bm_reward_deliver` | unchanged (older app builds) | `claimed` or `done` → `fulfilled`, no feedback. This app no longer calls it |

## Reads
- `bm_needs_approval`: `reward_claim` rows only for claims in `done` (that's when the giver has something to do), with `stage: 'done'`, `note` (= done_note) and `at` = done_at. Claims still `claimed` wait on the claimer and aren't listed.
- `bm_rewards_status`: `pending_claim_id` = the open claim (`claimed` or `done`); new `pending_stage` (`claimed` | `done` | null); `state` `pending_done` / `pending_feedback` instead of `pending_delivery`; never `claimable` while a claim is open.
- bm-host: add `done_at,done_note,feedback` to its `bm_reward_claims` select.
- Realtime already carries `bm_reward_claims` updates; System log files `reward_*` events under Rewards by item_type.

## What the app does (this repo)
- `lib/bm/reward-claims.ts`: the steps (`hasDoneStep`, `isOpenClaim`, `turnOf`) and the two writes. Without `done_at` on the rows it keeps the old two steps (claimed → he marks delivered).
- Rewards (her rewards) and His rewards (his): Pending lists open claims; the claimer's "Mark it done" and the giver's "Give feedback" open `ClaimSheet` (components/bm/reward-claims.tsx). Needs you / Lair say "Rewards to complete" once rows carry `stage: 'done'`.

## Request and approval (added 2026-10-24, same task)
Owner: "You can request a reward, then it's approved by the person who will be giving it." Full lifecycle: `requested` → giver approves → `claimed` → `done` → `fulfilled`, or `requested` → `declined`.
- New columns `request_note`, `decided_at`, `decision_note` (≤ 2000); status check adds `requested`, `declined`.
- `bm_reward_request({reward_id, request_id, note})`: bm_reward_claim's checks (balance must cover it), inserts `requested`, no ledger line; inbox `reward_requested` for the giver.
- `bm_reward_decide({claim_id, approve, note})`: giver only; approve re-checks the balance and debits exactly as the claim does today → `claimed`; decline → `declined`, nothing paid. Inbox `reward_approved` / `reward_declined` for the claimer.
- Open = `requested`/`claimed`/`done`; the limit ignores `declined`; needs rows add stage `requested`; rewards_status `pending_approval`; pet XP/treats count only paid claims, timed at `decided_at`.
- The app detects the step by `decided_at` on claim rows and calls `bm_reward_request`, falling back to `bm_reward_claim` on PGRST202.

## Redeem (added 2026-10-24; live on development since backend migration 20261024200028, task 6a8162ae0c; staging/production need a backend Publish)
Owner: "After you claim a reward put it in pending completion and the person who chooses that reward can hit a button that prompts the other one her redemption instructions." Still status `claimed` (shown as "Pending completion"); the claimer redeems it before marking it done.
- New columns `redeemed_at timestamptz` (null until redeemed), `redeem_note text not null default ''` (≤ 2000).
- `bm_reward_redeem({claim_id, instructions})`: the claim's `claimed_by` only (else 42501); instructions trimmed 1–2000 (else 22023 "Instructions are required"); `claimed` only (else 22023 "Not redeemable"). Sets `redeem_note`, `redeemed_at = now()`; sending again replaces them. Activity `reward_redeemed` (payload `{title, claim_id, instructions}`); inbox item for the giver: kind `reward_redeemed`, item_type `reward`, item_id reward_id, "Redeeming: <title>" / the instructions; push like the other reward items.
- Re-sending re-raises the giver's one inbox item; completing or delivering marks it read. `bm_reward_mark_done` doesn't require redeeming. Scott reads the redemption through `bm_scott_couple_data` and can redeem with the `reward_redeem` power.
- The app calls it and, on PGRST202, sends the instructions as a `custom` partner alert instead (nothing kept on the claim). `nextStep` gives the claimer "redeem" until `redeemed_at` is set, then "mark_done"; the sheet links between the two.
