import { randomUUID } from "expo-crypto";
import { supabase } from "./client";
import { dispatchAlert, saveAlert } from "./alerts";
import type { Tables } from "../bm-database";

/**
 * A reward claim's steps, the same in both directions (backend contract
 * docs/backend/contract-reward-done.md, task 3fb9429e33): requested (asked for, nothing paid) →
 * the giver approves (claimed: paid for; the claimer enjoys it) or declines (declined) → done
 * (the claimer marks it done, with an optional note, and it goes to the giver) → fulfilled (the
 * giver leaves feedback and marks it complete). Until the backend has these steps — its claim
 * rows carry no `done_at` yet — claims keep the old two: claimed at once → the giver marks it
 * delivered. While a claim is pending completion (`claimed`) the claimer can redeem it: send the
 * giver their redemption instructions (`bm_reward_redeem`, backend migration 20261024200028; a
 * server without it gets the instructions as an alert).
 */
export type Claim = Tables<"bm_reward_claims"> & {
  timer_due_at?: string | null;
  timer_refunded_at?: string | null;
  done_at?: string | null;
  done_note?: string | null;
  feedback?: string | null;
  request_note?: string | null;
  decided_at?: string | null;
  decision_note?: string | null;
};

/** The claimer's note and the giver's feedback (the backend checks the same limit). */
export const CLAIM_WORDS_MAX = 2000;

/** The server has the claimer's "mark it done" step: its claim rows carry `done_at`. */
export const hasDoneStep = (claims: readonly Claim[]) => claims.some((c) => "done_at" in c);

/** Not finished yet, so its reward can't be asked for again. */
export const isOpenClaim = (c: Claim) =>
  c.status === "requested" || c.status === "claimed" || c.status === "done";

/**
 * Whose move an open claim waits for: the claimer's (mark it done) or the giver's (feedback and
 * complete — or, before the backend has the done step, delivery). Null once it's complete.
 */
export function turnOf(c: Claim, doneStep: boolean): "claimer" | "giver" | null {
  if (c.status === "requested" || c.status === "done") return "giver";
  if (c.status === "claimed") return doneStep ? "claimer" : "giver";
  return null;
}

/** What the signed-in partner can do with a claim right now. */
export function nextStep(
  c: Claim,
  doneStep: boolean,
  me: string | undefined,
): "approve" | "redeem" | "mark_done" | "feedback" | "deliver" | null {
  if (!me || !c.claimed_by) return null;
  const turn = turnOf(c, doneStep);
  const mine = c.claimed_by === me;
  if (turn === "claimer") return mine ? (c.redeemed_at || c.timer_due_at ? "mark_done" : "redeem") : null;
  if (turn === "giver" && !mine)
    return c.status === "requested" ? "approve" : c.status === "done" ? "feedback" : "deliver";
  return null;
}

type RpcError = { code?: string; message: string } | null;
/** One of the claim-step RPCs (development has them since backend migration 20261024060000). */
const missing = (e: RpcError) =>
  !!e && (e.code === "PGRST202" || /could not find the function/i.test(e.message));
async function call(
  name:
    | "bm_reward_start_timer"
    | "bm_reward_mark_done"
    | "bm_reward_complete"
    | "bm_reward_decide"
    | "bm_reward_redeem",
  args: Record<string, unknown>,
) {
  const { error } = (await supabase.rpc(name as "bm_reward_deliver", args as never)) as {
    error: RpcError;
  };
  if (!error) return;
  if (missing(error)) throw new Error("This step arrives with the next update. Nothing changed.");
  if (/not enough/i.test(error.message))
    throw new Error("There aren’t enough points for it any more. Nothing changed.");
  if (/not marked done/i.test(error.message)) throw new Error("It hasn’t been marked done yet.");
  if (/not approved yet|approve the request first/i.test(error.message))
    throw new Error("It hasn’t been approved yet.");
  if (/was declined/i.test(error.message)) throw new Error("That request was declined.");
  if (/feedback is required/i.test(error.message))
    throw new Error("Leave a word of feedback first.");
  if (/instructions are required/i.test(error.message))
    throw new Error("Tell them how you want it first.");
  if (/not redeemable|already marked done/i.test(error.message))
    throw new Error("It’s already marked done, so there’s nothing left to redeem.");
  throw new Error(error.message);
}

export async function startRewardTimer(claimId: string, minutes: number) {
  await call("bm_reward_start_timer", { claim_id: claimId, duration_minutes: minutes });
}

/** The claimer: had it — mark it done, with an optional note. Repeats change nothing. */
export async function markClaimDone(claimId: string, note: string) {
  await call("bm_reward_mark_done", {
    claim_id: claimId,
    note: note.trim().slice(0, CLAIM_WORDS_MAX),
  });
}

/** The giver: feedback (required) and complete. Repeats change nothing. */
export async function completeClaim(claimId: string, feedback: string) {
  const words = feedback.trim();
  if (!words) throw new Error("Leave a word of feedback first.");
  await call("bm_reward_complete", { claim_id: claimId, feedback: words.slice(0, CLAIM_WORDS_MAX) });
}


/** The giver: approve (the points come off now) or decline a request, with an optional note. */
export async function decideClaim(claimId: string, approve: boolean, note: string) {
  await call("bm_reward_decide", {
    claim_id: claimId,
    approve,
    note: note.trim().slice(0, CLAIM_WORDS_MAX),
  });
}

/**
 * The claimer: redeem a pending claim — send the giver how, when and where they want it. Sending
 * again replaces the instructions. Returns "alert" when the server doesn't have the step yet and
 * the instructions went to the giver's Inbox as an alert instead (nothing is kept on the claim).
 */
export async function redeemClaim(
  rid: string,
  claim: Pick<Claim, "id">,
  title: string,
  instructions: string,
): Promise<"saved" | "alert"> {
  const words = instructions.trim();
  if (!words) throw new Error("Tell them how you want it first.");
  try {
    await call("bm_reward_redeem", {
      claim_id: claim.id,
      instructions: words.slice(0, CLAIM_WORDS_MAX),
    });
    return "saved";
  } catch (e) {
    if (!(e instanceof Error) || !/next update/.test(e.message)) throw e;
  }
  const id = randomUUID();
  const head = "Redeeming “" + title + "”: ";
  await saveAlert(rid, id, "custom", (head + words).slice(0, 600), null);
  await dispatchAlert(id, false).catch(() => undefined);
  return "alert";
}
