import { useCallback, useEffect, useState } from "react";
import { supabase } from "./client";
import { checkInKey } from "./check-in";
import { patchDesireAnswers } from "./desire";
import { type Part, parseBodyMap, regionsFor } from "./body";
import type { Json } from "../bm-database";

/**
 * Body media duty: each partner is expected to fill their own body media collection — at least one
 * photo or video for every body part on their list, except parts they marked "Strictly off
 * limits" on their body list. Until it's complete, a pop-up asks them on every app open and every
 * 10 minutes to promise to work on it within 24 hours.
 * Promise / opt-out live on the person's OWN desire_map answers (partner-readable, relationship-
 * scoped): `check_in:{rid}/media_promise` (ISO time the promise was made) and
 * `check_in:{rid}/media_optout` (ISO time they said they aren't comfortable; cleared by "I'm ready").
 */
export const PROMISE_HOURS = 24;
export const POPUP_EVERY_MS = 10 * 60 * 1000;

export type MediaProgress = { total: number; done: number; missing: Part[]; complete: boolean };
export type MediaDutyState = {
  /** Promise time (ISO) or "". */
  promise: string;
  optout: string;
  /** Deadline from the latest promise (ms) or null. */
  due: number | null;
  overdue: boolean;
};

export function dutyState(
  answers: Record<string, string> | undefined,
  rid: string,
): MediaDutyState {
  const key = checkInKey(rid);
  const promise = answers?.[key + "/media_promise"] ?? "";
  const optout = answers?.[key + "/media_optout"] ?? "";
  const t = promise ? new Date(promise).getTime() : NaN;
  const due = Number.isFinite(t) ? t + PROMISE_HOURS * 3600000 : null;
  return { promise, optout, due, overdue: due !== null && Date.now() > due };
}

export function savePromise(me: string, rid: string) {
  return patchDesireAnswers(me, {
    [checkInKey(rid) + "/media_promise"]: new Date().toISOString(),
    [checkInKey(rid) + "/media_optout"]: null,
  });
}
export function saveOptOut(me: string, rid: string, out: boolean) {
  return patchDesireAnswers(me, {
    [checkInKey(rid) + "/media_optout"]: out ? new Date().toISOString() : null,
  });
}

/** Progress for each member: parts with at least one item of them, out of their required list. */
export async function loadMediaProgress(
  rid: string,
  members: { user_id: string; role: string }[],
): Promise<Record<string, MediaProgress>> {
  const ids = members.map((m) => m.user_id).filter(Boolean);
  const [maps, media] = await Promise.all([
    supabase.from("bm_intimacy_profiles").select("user_id, body_map").in("user_id", ids),
    supabase
      .from("bm_body_media")
      .select("subject_id, body_part")
      .eq("relationship_id", rid)
      .limit(5000),
  ]);
  if (maps.error) throw new Error(maps.error.message);
  if (media.error) throw new Error(media.error.message);
  const rows = (media.data ?? []) as unknown as { subject_id: string; body_part: string }[];
  const out: Record<string, MediaProgress> = {};
  for (const m of members) {
    const row = (maps.data ?? []).find((r) => r.user_id === m.user_id);
    const map = parseBodyMap((row?.body_map ?? null) as Json);
    const parts = regionsFor(m.role === "wife" ? "female" : "male")
      .flatMap((r) => r.parts)
      .filter((p) => !map[p.key]?.off_limits);
    const have = new Set(rows.filter((r) => r.subject_id === m.user_id).map((r) => r.body_part));
    const missing = parts.filter((p) => !have.has(p.key));
    out[m.user_id] = {
      total: parts.length,
      done: parts.length - missing.length,
      missing,
      complete: parts.length > 0 && missing.length === 0,
    };
  }
  return out;
}

/** Loads progress for both partners; `reload` re-reads (call on focus / after uploads). */
export function useMediaProgress(rid: string, members: { user_id: string; role: string }[]) {
  const [progress, setProgress] = useState<Record<string, MediaProgress> | null>(null);
  const [error, setError] = useState("");
  const key = members.map((m) => m.user_id + m.role).join(",");
  const reload = useCallback(async () => {
    if (!rid || !members.length) return;
    try {
      setProgress(await loadMediaProgress(rid, members));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t check body media.");
    }
  }, [rid, key]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { progress, error, reload };
}
