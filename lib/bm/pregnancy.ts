import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "../bm-database";
import { supabase } from "./client";
export type PregnancyStatus = {
  selected: boolean;
  matched: boolean;
  matched_at: string | null;
  plan_id: string | null;
};
type PregnancyDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & {
      bm_pregnancy_status: { Args: { relationship_id: string }; Returns: Json };
      bm_set_pregnancy_choice: {
        Args: { relationship_id: string; selected: boolean };
        Returns: Json;
      };
    };
  };
};
// Backend task 963f280780 owns private selections and atomic matching. Never use shared profiles.
const client = supabase as unknown as SupabaseClient<PregnancyDatabase>;
export const PREGNANCY_PRIVACY = "Only notifies each other when both select it.";
export function pregnancyNotReady(error: { code?: string; message: string }) {
  return (
    error.code === "PGRST202" ||
    /could not find the function.*bm_(pregnancy_status|set_pregnancy_choice)/i.test(error.message)
  );
}
export function parsePregnancyStatus(raw: Json): PregnancyStatus {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    typeof raw.selected !== "boolean" ||
    typeof raw.matched !== "boolean"
  )
    throw new Error("Your private choice couldn’t be confirmed. Refresh before trying again.");
  // Do not propagate any partner-specific fields, partial state or timestamps from the response.
  if (
    raw.matched &&
    (!raw.selected ||
      typeof raw.plan_id !== "string" ||
      !raw.plan_id ||
      typeof raw.matched_at !== "string")
  )
    throw new Error("Your shared plan couldn’t be confirmed. Refresh before trying again.");
  return {
    selected: raw.selected,
    matched: raw.matched,
    plan_id: raw.matched ? (raw.plan_id as string) : null,
    matched_at: raw.matched ? (raw.matched_at as string) : null,
  };
}
export async function pregnancyStatus(relationshipId: string) {
  const result = await client.rpc("bm_pregnancy_status", { relationship_id: relationshipId });
  if (result.error) throw result.error;
  return parsePregnancyStatus(result.data);
}
export async function setPregnancyChoice(relationshipId: string, selected: boolean) {
  const result = await client.rpc("bm_set_pregnancy_choice", {
    relationship_id: relationshipId,
    selected,
  });
  if (result.error)
    throw new Error(
      pregnancyNotReady(result.error)
        ? "Private choices are still being set up. Nothing was selected or shared."
        : (refusal(result.error) ??
          "Your choice wasn’t confirmed. Refresh to check it before trying again."),
    );
  return parsePregnancyStatus(result.data);
}

/** A permanent backend refusal, worded for people; null when a retry may help. */
function refusal(error: { code?: string; message?: string }) {
  if (error.code === "22023" && error.message) return error.message.replace(/\.?$/, ".");
  if (error.code === "42501")
    return "That’s not possible right now — your shared space may have closed. Refresh and check.";
  return null;
}
