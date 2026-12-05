import type { Href } from "expo-router";
import { supabase } from "./client";
import { R, to } from "./routes";
import type { Tables } from "../bm-database";

/**
 * Initiate (backend migration 20261026200000, docs/mobile-integration.md "Initiate"): one tap on
 * one of your own open items tells your partner "I'm going to do this now"; they answer Yes or
 * Not now. The server writes both inbox items (`initiate` to the partner, `initiate_answer`
 * back) and folds a second tap within 2 minutes into the first.
 */
export type Initiation = Tables<"bm_initiations">;
export type InitiateType = "task" | "demand" | "penance" | "reward" | "claim" | "custom";
export type InitiateAnswer = "yes" | "not_now";

/** How long an answer (or a wait) stays on the item's card. */
const SHOWN_FOR_MS = 12 * 60 * 60 * 1000;

type RpcError = { code?: string; message: string } | null;
const missing = (e: RpcError) =>
  !!e && (e.code === "PGRST202" || /could not find the function/i.test(e.message));
function fail(e: NonNullable<RpcError>): never {
  if (missing(e)) throw new Error("Initiate arrives with the next update. Nothing was sent.");
  throw new Error(e.message);
}

/** Tell the partner you're about to do it. */
export async function initiate(itemType: InitiateType, itemId: string) {
  const { data, error } = await supabase.rpc("bm_initiate", {
    item_type: itemType,
    item_id: itemId,
  });
  if (error) fail(error);
  // Skips the alert email's batch hold; the every-minute cron sends it if this call fails.
  void supabase.functions.invoke("notify-partner", { body: { journal: true } }).catch(() => undefined);
  return data as Initiation;
}

/** Send a free-form invitation with an optional approximate time. */
export async function createOpenInitiation(details: string, plannedAt: string | null, alarmRequested: boolean) {
  const { data, error } = await supabase.rpc("bm_initiate_custom", {
    details: details.trim(),
    planned_at: plannedAt,
    alarm_requested: alarmRequested,
  });
  if (error) fail(error);
  // The database creates the partner's inbox item; this nudges the existing push sender.
  void supabase.functions.invoke("notify-partner", { body: { journal: true } }).catch(() => undefined);
  return data as Initiation;
}

/** The partner's Yes / Not now. */
export async function answerInitiation(initiationId: string, answer: InitiateAnswer) {
  const { data, error } = await supabase.rpc("bm_initiate_answer", {
    initiation_id: initiationId,
    answer,
  });
  if (error) fail(error);
  return data as Initiation;
}

/** My latest recent tap on one item (newest-first list), or null once it's old news. */
export function latestFor(list: readonly Initiation[], itemId: string, me: string | undefined) {
  const n = list.find((x) => x.item_id === itemId && x.author_id === me);
  if (!n) return null;
  const at = Date.parse(n.answered_at ?? n.created_at);
  return Date.now() - at < SHOWN_FOR_MS ? n : null;
}

/** The item's own screen. */
export function initiationRoute(n: Pick<Initiation, "item_type" | "item_id">): Href {
  switch (n.item_type) {
    case "task":
      return to(R.tasks, { item: n.item_id });
    case "demand":
      return to(R.habits, { item: n.item_id });
    case "penance":
      return to(R.punishments, { item: n.item_id });
    default:
      // Rewards take a reward's or a claim's id.
      return to(R.rewards, { item: n.item_id });
  }
}
