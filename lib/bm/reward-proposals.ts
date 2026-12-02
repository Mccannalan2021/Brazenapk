import { supabase } from "./client";
import type { Tables } from "../bm-database";

/**
 * Requests for a NEW reward (backend migration 20261024070000, mobile task 43d846fd21), the same
 * in both directions: the one who wants it fills out a form (`proposeReward`); their partner, the
 * giver, approves it (the reward is created and paid at once, then goes through mark done →
 * feedback), declines it, or changes it (`decideProposal`). A change is a counter-offer the
 * requester accepts or turns down (`respondProposal`); a pending request can be withdrawn.
 */
export type Proposal = Tables<"bm_reward_proposals">;
export const PROPOSAL_TITLE_MAX = 160;
export const PROPOSAL_TEXT_MAX = 2000;

/** Waiting on someone: the giver (pending) or the requester (countered). */
export const isOpenProposal = (p: Proposal) => p.status === "pending" || p.status === "countered";

/** What the signed-in partner can do with a request right now. */
export function proposalStep(p: Proposal, me: string | undefined): "decide" | "answer" | "withdraw" | null {
  if (!me) return null;
  if (p.status === "pending") return p.giver === me ? "decide" : p.requested_by === me ? "withdraw" : null;
  if (p.status === "countered") return p.requested_by === me ? "answer" : null;
  return null;
}

/** The requester's terms before a change, if the giver changed them. */
export function originalOf(p: Proposal): { title: string; description: string; cost: number } | null {
  const o = p.original;
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const x = o as Record<string, unknown>;
  return {
    title: typeof x.title === "string" ? x.title : p.title,
    description: typeof x.description === "string" ? x.description : p.description,
    cost: typeof x.cost === "number" ? x.cost : p.cost,
  };
}

function friendly(message: string) {
  if (/not enough pet tokens/i.test(message)) return "There aren’t enough Pet Tokens for it yet. Nothing changed.";
  if (/not enough points/i.test(message)) return "There aren’t enough points for it yet. Nothing changed.";
  if (/could not find the function|PGRST202/i.test(message))
    return "Requesting new rewards arrives with the next update. Nothing changed.";
  return message;
}
async function check<T>(r: { data: T; error: { message: string } | null }) {
  if (r.error) throw new Error(friendly(r.error.message));
  return r.data;
}

/** The requester's form. `requestId` stays the same across retries of one form. */
export async function proposeReward(input: {
  requestId: string;
  title: string;
  description: string;
  cost: number;
  currency: "points" | "tokens";
  note: string;
}) {
  const title = input.title.replace(/\s+/g, " ").trim();
  if (!title) throw new Error("Name the reward you want.");
  if (!Number.isInteger(input.cost) || input.cost < 1) throw new Error("Set a price of at least 1.");
  return check(
    await supabase.rpc("bm_reward_propose", {
      request_id: input.requestId,
      title: title.slice(0, PROPOSAL_TITLE_MAX),
      cost: input.cost,
      description: input.description.trim().slice(0, PROPOSAL_TEXT_MAX),
      note: input.note.trim().slice(0, PROPOSAL_TEXT_MAX),
      currency: input.currency,
    }),
  );
}

/** The giver: approve (created and paid now), decline, or change it (a counter-offer). */
export async function decideProposal(
  id: string,
  action: "approve" | "decline" | "modify",
  note: string,
  changes: { title?: string; cost?: number; description?: string } = {},
) {
  return check(
    await supabase.rpc("bm_reward_proposal_decide", {
      proposal_id: id,
      action,
      note: note.trim().slice(0, PROPOSAL_TEXT_MAX),
      ...(action === "modify"
        ? {
            title: changes.title?.replace(/\s+/g, " ").trim() || undefined,
            cost: changes.cost,
            description: changes.description?.trim(),
          }
        : {}),
    }),
  );
}

/** The requester: accept a change (created and paid now) or withdraw / turn it down. */
export async function respondProposal(id: string, accept: boolean) {
  return check(await supabase.rpc("bm_reward_proposal_respond", { proposal_id: id, accept }));
}
