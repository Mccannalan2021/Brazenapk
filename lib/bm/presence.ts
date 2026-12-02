import { useCallback, useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "./client";
import { patchDesireAnswers } from "./desire";
import { useBM } from "./provider";
import { dataKey } from "./query";
import { appInFront, pollDelay, usePoll } from "./poll";

/**
 * "Last active": each partner's app stamps the time on its OWN bm_intimacy_profiles row
 * (desire_map.answers, partner-readable, no activity rows) about once a minute while open and
 * once more when it goes to the background. The key includes the relationship id so a former
 * partner's times never show. Precision is about a minute; "Active now" covers that window.
 */
export const ACTIVE_NOW_MS = 90_000;
const BEAT_MS = 60_000;
export function seenKey(rid: string) {
  return "seen_" + rid.replace(/-/g, "");
}

/** Mount once while signed in: keeps my last-active time fresh. */
export function usePresenceBeacon() {
  const bm = useBM();
  const uid = bm.session?.user.id;
  const rid = bm.relationship?.partner_joined ? bm.relationship.relationship_id : undefined;
  const last = useRef(0);
  const busy = useRef(false);
  const beat = useCallback(
    async (force = false) => {
      if (!uid || !rid || busy.current) return;
      if (!force && Date.now() - last.current < BEAT_MS / 2) return;
      busy.current = true;
      last.current = Date.now();
      try {
        await patchDesireAnswers(uid, { [seenKey(rid)]: new Date().toISOString() });
      } catch {
        // Presence is best effort; never interrupt the app for it.
      } finally {
        busy.current = false;
      }
    },
    [uid, rid],
  );
  useEffect(() => {
    if (!uid || !rid) return;
    void beat(true);
    const timer = setInterval(() => {
      // Less often while the server struggles (lib/bm/poll.ts).
      if (appInFront() && Date.now() - last.current >= pollDelay(BEAT_MS) - 1000) void beat();
    }, BEAT_MS);
    const sub = AppState.addEventListener("change", () => void beat(true));
    const doc = Platform.OS === "web" ? globalThis.document : undefined;
    const onVisibility = () => void beat(true);
    doc?.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      sub.remove();
      doc?.removeEventListener("visibilitychange", onVisibility);
    };
  }, [uid, rid, beat]);
}

/**
 * The partner's last-active time: one read shared by every place that shows it, every 30 s while
 * its screen is in front (app activation re-reads it with everything else).
 */
export function usePartnerSeen() {
  const bm = useBM();
  const rid = bm.relationship?.relationship_id ?? "";
  const me = bm.session?.user.id ?? "";
  const partner = bm.relationship?.members.find((m) => m.user_id !== me)?.user_id ?? "";
  const poll = usePoll(30_000);
  const q = useQuery({
    queryKey: dataKey(me, rid, "partnerSeen"),
    enabled: !!me && !!rid && !!partner,
    refetchInterval: poll,
    queryFn: async () => {
      const r = await supabase
        .from("bm_intimacy_profiles")
        .select("seen:desire_map->answers->>" + seenKey(rid))
        .eq("user_id", partner)
        .maybeSingle();
      if (r.error) throw new Error(r.error.message);
      const value = (r.data as { seen?: string | null } | null)?.seen;
      const date = value ? new Date(value) : null;
      return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
    },
  });
  return { seen: q.data ? new Date(q.data) : null, ready: q.data !== undefined };
}

/** "2h 14m 9s" — days, hours, minutes and seconds, skipping leading zero units. */
export function elapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d) return d + "d " + h + "h " + m + "m " + sec + "s";
  if (h) return h + "h " + m + "m " + sec + "s";
  if (m) return m + "m " + sec + "s";
  return sec + "s";
}
