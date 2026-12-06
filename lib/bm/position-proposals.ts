import { assertResult } from "./client";
import { experienceClient } from "./couple-experience";
import type { Position } from "./positions";

export type PositionProposal = {
  id: string;
  position_id: string;
  position_name: string;
  category: string;
  status: "pending" | "unlocked" | "declined";
  created_at: string;
  my_response: "yes" | "no" | null;
};

export async function createPositionProposal(position: Position): Promise<PositionProposal> {
  return assertResult(await experienceClient.rpc("bm_position_proposal_create", {
    p_position_id: position.id,
    p_position_name: position.name,
    p_category: position.category,
  })) as PositionProposal;
}

export async function currentPositionProposal(): Promise<PositionProposal | null> {
  return (assertResult(await experienceClient.rpc("bm_position_proposal_current")) ?? null) as PositionProposal | null;
}

export async function respondToPositionProposal(id: string, decision: "yes" | "no") {
  return assertResult(await experienceClient.rpc("bm_position_proposal_respond", {
    p_proposal_id: id,
    p_decision: decision,
  })) as { status: "pending" | "unlocked" | "declined"; message: string };
}
