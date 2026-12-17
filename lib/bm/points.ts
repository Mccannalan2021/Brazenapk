import { supabase } from "./client";
import type { Tables } from "../bm-database";

/**
 * Points Ledger. bm_points_ledger is append-only (members can only read it) and the balance is
 * always the sum of its entries (bm_points_balance). Awards (one per approved occurrence, unique)
 * and redemptions (one per claim request id, locked) are written by existing RPCs.
 *
 * Bonus, penance deductions and corrections go through `bm_points_adjust` (backend migration
 * 20261015020938_brazenmallice_v5_directive). An environment that hasn't been published with it
 * returns PGRST202, and the UI says so.
 */
export type LedgerRow = Tables<"bm_points_ledger"> & {
  kind?: string | null;
  note?: string | null;
  idempotency_key?: string | null;
  authorized_by?: string | null;
  source_ref?: string | null;
};
export type AdjustKind = "bonus" | "penance" | "correction";
export const ENTRY_LABEL: Record<string, string> = {
  opening_balance: "Opening balance",
  habit_completed: "Award",
  reward_claimed: "Redemption",
  bonus: "Bonus",
  penance_deduction: "Penance deduction",
  correction: "Correction",
  pet_shop: "Paw coins for her pet",
};
export class AdjustUnavailableError extends Error {}

/**
 * Husband only. `key` must be stable for one intended entry (e.g. "penance:{id}") so a double
 * tap, retry or second device returns the original entry instead of writing another.
 */
export async function adjustPoints(args: {
  relationshipId: string;
  kind: AdjustKind;
  amount: number;
  note: string;
  key: string;
  sourceRef?: string | null;
}) {
  const r = await supabase.rpc("bm_points_adjust", {
    relationship_id: args.relationshipId,
    kind: args.kind,
    amount: Math.trunc(args.amount),
    note: args.note.trim().slice(0, 300),
    idempotency_key: args.key,
    // Omitted = SQL default null.
    source_ref: args.sourceRef ?? undefined,
  });
  if (r.error) {
    if (r.error.code === "PGRST202" || /could not find the function/i.test(r.error.message))
      throw new AdjustUnavailableError(
        "Bonuses, deductions and corrections are almost ready — the ledger update hasn’t shipped yet.",
      );
    throw new Error(r.error.message);
  }
  return r.data as unknown;
}

/** Running balance per entry, oldest → newest, returned newest first for display. */
export function withRunningBalance(rows: LedgerRow[]) {
  const sorted = [...rows].sort(
    (a, b) => a.created_at.localeCompare(b.created_at) || Number(a.id) - Number(b.id),
  );
  let total = 0;
  const out = sorted.map((row) => {
    total += row.amount;
    return { row, balance: total };
  });
  return out.reverse();
}

export function entryLabel(row: LedgerRow) {
  if (row.reason === "correction" && row.idempotency_key?.startsWith("reward-refund:"))
    return "Reward refund";
  return ENTRY_LABEL[row.kind || row.reason] ?? ENTRY_LABEL[row.reason] ?? "Entry";
}
