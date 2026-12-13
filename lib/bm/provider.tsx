import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { assertResult, configured, errorMessage, supabase } from "./client";
import type { Tables } from "../bm-database";
import { CUSTOM_TITLE_KEYS, cleanTitle, husbandTitle, wifeTitle } from "./titles";
import { resetPushRegistration, syncPushRegistration, unregisterThisDevice } from "./push";
import { prepareSentryAccount, selectSentryAccount } from "./sentry";
import { WATCHED_TABLES, markDirty } from "./records";
import type { SetName } from "./data";
import { appInFront, pollDelay } from "./poll";
import { lifeDraftStore } from "./life-draft-store";
import { clearTextDrafts } from "./text-draft";
import {clearLivePlayDraftScope,setLivePlayDraftScope} from "./live-play-draft";
import {clearOfflineDatabaseScope,setOfflineDatabaseScope} from "./offline-database";
import { watchReconnect } from "./reconnect";
import { AccountDormancyScreen, useAccountDormancy } from "./account-dormancy";
import {
  accountKey,
  invalidateCoalesced,
  queryClient,
  resetRecords,
  setRecordsLive,
  wantFullRecords,
} from "./query";
export type Relationship = {
  relationship_id: string;
  role: "husband" | "wife";
  partner_joined: boolean;
  members: { user_id: string; role: string; display_name: string }[];
  /** The Wife's chosen title (Wife/Slave/Sub/Hoe); filled in by the provider. */
  wife_title?: string;
  /** The Husband's title, chosen by the Wife (Husband/Master/Sir/Daddy). */
  husband_title?: string;
};
type Value = {
  inviteCode: string;
  inviteExpiresAt: string;
  setInviteExpiresAt: (value: string) => void;
  setInviteCode: (value: string) => void;
  session: Session | null;
  ready: boolean;
  /**
   * True once who you are has arrived: relationship and profile. Screens load their own
   * data with useData() (lib/bm/data.ts) and show their own loading state.
   */
  loaded: boolean;
  error: string;
  relationship: Relationship | null;
  profile: Tables<"bm_profiles"> | null;
  /**
   * Re-reads who you are and every data set a mounted screen shows (the rest when next shown).
   * Records are re-read where they changed, or all with `full`.
   */
  refresh: (opts?: { full?: boolean }) => Promise<void>;
};
const Context = createContext<Value | null>(null);
// Narrow identity subscription for feature screens that do not need profile, refresh or auth-token changes.
const ScopeContext = createContext<{uid:string;rid:string}|null>(null);
// Periodic reads return new JSON objects even when the profile and relationship are unchanged.
// Keep their identity stable so every subscribed screen is not forced to render again.
function retainUnchanged<T>(previous: T, next: T): T {
  return JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
}
/**
 * Mutual logout: when the shared space closes (either partner leaves), both devices sign out.
 * The auth screen shows this once via takeSignOutNotice().
 */
export const SPACE_CLOSED_NOTICE =
  "Your shared space has been closed. You have been safely logged out.";
let signOutNotice = "";
export function takeSignOutNotice() {
  const n = signOutNotice;
  signOutNotice = "";
  return n;
}
/** True only when Auth positively says this device's session no longer exists (network errors are false). */
async function sessionRevoked() {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL,
    key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!token || !url || !key) return false;
  try {
    const r = await fetch(url + "/auth/v1/user", {
      headers: { apikey: key, Authorization: "Bearer " + token },
    });
    return r.status === 403;
  } catch {
    return false;
  }
}
/** Realtime tables outside the record cache, and the data sets each one changes. */
const LIVE_SETS: Record<string, SetName[]> = {
  bm_habit_occurrences: ["tasks", "ledger", "balances", "needs", "pet"],
  bm_reward_claims: ["rewards", "ledger", "balances", "needs", "pet", "rewardStatus"],
  bm_punishment_completions: ["penance", "needs"],
  // Initiations aren't streamed: every tap and answer also writes an inbox item.
  bm_notifications: ["notifications", "unread", "initiations"],
  // Switched couples: her Pet Tokens and her pet (contract B12).
  bm_pet_token_ledger: ["tokens", "balances", "pet"],
  bm_pets: ["pet"],
  bm_pet_settings: ["pet"],
  // Switched couples: the Dom/sub flow (contract B3).
  bm_focus: ["flow"],
  bm_safeword_pauses: ["flow", "tasks"],
  bm_today_order: ["flow"],
  bm_check_in_questions: ["flow"],
  bm_petitions: ["petitions", "needs", "tasks"],
  // Requests for a new reward; an approval also creates the reward and its paid claim.
  bm_reward_proposals: ["proposals", "needs", "rewards", "balances", "ledger", "rewardStatus"],
  // Every change is also a diary event: catches what isn't streamed itself (new tasks and
  // rewards, bonuses and docks).
  bm_activity: ["activity", "ledger", "balances", "tasks", "rewards", "penance", "rewardStatus"],
};
export function BMProvider({ children }: { children: React.ReactNode }) {
  const [inviteCode, setInviteCode] = useState("");
  const [inviteExpiresAt, setInviteExpiresAt] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const dormancy = useAccountDormancy(session?.user.id ?? "");
  const dormant = dormancy.blocked;
  const dormantRef = dormancy.blockedRef;
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [relationship, setRelationship] = useState<Relationship | null>(null);
  const [profile, setProfile] = useState<Tables<"bm_profiles"> | null>(null);
  const generation = useRef(0);
  const userRef = useRef<string | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  /** Set once this signed-in user has been seen inside a relationship. */
  const hadRelationship = useRef(false);
  /** When membership (bm_relationship_context) was last asked for, by a load or the logout check. */
  const contextAt = useRef(0);
  const dissolving = useRef(false);
  /** Sign this device out because the relationship is gone; data is cleared by the auth listener. */
  const dissolve = useCallback(async () => {
    if (dissolving.current) return;
    dissolving.current = true;
    hadRelationship.current = false;
    signOutNotice = SPACE_CLOSED_NOTICE;
    try {
      await unregisterThisDevice().catch(() => undefined);
      await supabase.auth.signOut({ scope: "local" });
    } finally {
      dissolving.current = false;
    }
  }, []);
  const queued = useRef<Promise<void> | null>(null);
  /** Who you are: relationship, titles and profile. Throws on any failure. */
  const load = useCallback(async () => {
    const uid = userRef.current;
    if (!uid || dormantRef.current) return;
    const ticket = generation.current;
    contextAt.current = Date.now();
    const [contextResult, profileResult] = await Promise.all([
      supabase.rpc("bm_relationship_context"),
      supabase.from("bm_profiles").select("*").eq("user_id", uid).maybeSingle(),
    ]);
    const context = assertResult(contextResult) as Relationship | null;
    const person = assertResult(profileResult);
    const wifeId = context?.members?.find((m) => m.role === "wife")?.user_id;
    if (context && wifeId) {
      // Title is optional: if the column isn't deployed yet, keep the "Wife" default.
      const title = await supabase
        .from("bm_intimacy_profiles")
        .select(
          "role_title, husband_title, wife_custom:desire_map->answers->>" +
            CUSTOM_TITLE_KEYS.wife +
            ", husband_custom:desire_map->answers->>" +
            CUSTOM_TITLE_KEYS.husband,
        )
        .eq("user_id", wifeId)
        .maybeSingle();
      const t = title.data as unknown as {
        role_title: string;
        husband_title: string;
        wife_custom: string | null;
        husband_custom: string | null;
      } | null;
      if (!title.error && t) {
        // Custom honorifics (saved in her desire map) win over the preset columns.
        context.wife_title = cleanTitle(t.wife_custom) || t.role_title;
        context.husband_title = cleanTitle(t.husband_custom) || t.husband_title;
      }
    }
    if (ticket !== generation.current || uid !== userRef.current) return;
    if (!context && hadRelationship.current) {
      // The space was closed (by either partner): log out here too, never linger.
      void dissolve();
      return;
    }
    if (context) hadRelationship.current = true;
    if (!context) {
      // Closing a space revokes both partners' sessions. If it happened while this app was closed, the
      // access token still works for a while, so ask Auth directly (supabase-js would drop the session itself
      // and skip the notice): 403 means the session was revoked, i.e. the space was closed.
      if (await sessionRevoked()) {
        if (ticket === generation.current && uid === userRef.current) void dissolve();
        return;
      }
      if(ticket!==generation.current||uid!==userRef.current)return;
      selectSentryAccount(uid, "");
      setLivePlayDraftScope(uid,"");setOfflineDatabaseScope(uid,"");
      setRelationship(null);
      setProfile((previous) => retainUnchanged(previous, person));
      setLoaded(true);
      setError("");
      return;
    }
    selectSentryAccount(uid, context.relationship_id);
    setLivePlayDraftScope(uid,context.relationship_id);setOfflineDatabaseScope(uid,context.relationship_id);
    setRelationship((previous) => retainUnchanged(previous, context));
    setProfile((previous) => retainUnchanged(previous, person));
    setLoaded(true);
    setError("");
  }, [dissolve, dormantRef]);
  /** Load with retries; on failure keep the last good state and report the error. */
  const run = useCallback(async () => {
    const ticket = generation.current;
    for (let attempt = 0; ; attempt++) {
      try {
        await load();
        return;
      } catch (e) {
        if (ticket !== generation.current) return;
        if (attempt >= 2) {
          setError(errorMessage(e));
          return;
        }
        await new Promise((r) => setTimeout(r, attempt ? 2500 : 800));
        if (ticket !== generation.current) return;
      }
    }
  }, [load]);
  /**
   * Overlapping calls share work instead of cancelling each other: a call made while a load is
   * running waits for one more load that starts after it, so it always sees fresh data.
   */
  const reload = useCallback((): Promise<void> => {
    if (!inflight.current) {
      const p = run().finally(() => {
        if (inflight.current === p) inflight.current = null;
      });
      inflight.current = p;
      return p;
    }
    if (!queued.current) {
      const q: Promise<void> = inflight.current.then(() => {
        queued.current = null;
        return reload();
      });
      queued.current = q;
    }
    return queued.current;
  }, [run]);
  const refresh = useCallback(
    async (opts?: { full?: boolean }) => {
      const uid = userRef.current;
      if (dormantRef.current) return;
      if (opts?.full) wantFullRecords();
      await Promise.all([
        reload(),
        // Mounted screens re-read now; the rest are re-read when next shown.
        uid ? invalidateCoalesced(q=>q.queryKey[0]==="bm"&&q.queryKey[1]===uid) : undefined,
      ]);
    },
    [reload, dormantRef],
  );
  useEffect(() => {
    let alive = true;
    const apply = (next: Session | null) => {
      if (!alive) return;
      const previousUser = userRef.current;
      const changed = previousUser !== next?.user.id;
      if (previousUser && changed) {
        void lifeDraftStore.clear().catch(() => undefined);
        void clearTextDrafts().catch(() => undefined);
      }
      userRef.current = next?.user.id || null;
      setSession(next);
      if (changed) {
        resetPushRegistration();
        prepareSentryAccount(next?.user.id ?? null);
        clearLivePlayDraftScope();clearOfflineDatabaseScope();
        hadRelationship.current = false;
        setInviteCode("");
        setInviteExpiresAt("");
        generation.current++;
        inflight.current = null;
        queued.current = null;
        // Nothing read for the previous account may show for the next one.
        queryClient.clear();
        resetRecords();
        setLoaded(false);
        setRelationship(null);
        setProfile(null);
        setError("");
      }
      setReady(true);
    };
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => apply(next));
    if (configured)
      supabase.auth
        .getSession()
        .then((r) => {
          if (r.error) setError(r.error.message);
          apply(r.data.session);
        })
        .catch((e) => {
          setError(errorMessage(e));
          setReady(true);
        });
    else setReady(true);
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (!session?.user.id || dormant) return;
    void reload();
    // Every 30 s while the app is in front, slower while the server struggles (lib/bm/poll.ts).
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      if (!alive) return;
      timer = setTimeout(() => {
        if (appInFront()) void reload().finally(tick);
        else tick();
      }, pollDelay(30_000));
    };
    tick();
    // Reconnect catches up the current account without waiting for its next
    // poll. Preserve the normal membership checks and all manual write behavior.
    const scopedUid=session.user.id;
    const unwatch=watchReconnect(()=>{
      if(!alive||userRef.current!==scopedUid||!appInFront())return;
      wantFullRecords();
      void reload();
      void invalidateCoalesced(q=>q.queryKey[0]==="bm"&&q.queryKey[1]===scopedUid).catch(()=>undefined);
    });
    // A picker, permission prompt or brief app switch should not reload all 28 record
    // tables. Always recheck membership; only stale active queries need a short-resume refresh.
    let backgroundAt: number | null = AppState.currentState === "active" ? null : Date.now();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        supabase.auth.startAutoRefresh();
        const since = backgroundAt;
        backgroundAt = null;
        if (since === null) return;
        if (Date.now() - since >= 15_000) void refresh({ full: true });
        else {
          void reload();
          const uid = userRef.current;
          if (uid) void queryClient.refetchQueries(
            { queryKey: accountKey(uid), type: "active", stale: true },
            { cancelRefetch: false },
          );
        }
      } else {
        backgroundAt ??= Date.now();
        supabase.auth.stopAutoRefresh();
      }
    });
    return () => {
      alive = false;
      unwatch();
      clearTimeout(timer);
      sub.remove();
    };
  }, [session?.user.id, reload, refresh, dormant]);
  // Fast mutual-logout check: a tiny membership read every 10 s while the app is in front (the
  // 30 s load counts as one; slower while the server struggles), plus an instant broadcast from
  // the backend (`space_dissolved` on private topic bm-rel:{relationship}) once it ships.
  const rid = relationship?.relationship_id;
  useEffect(() => {
    if (!session?.user.id || !rid || dormant) return;
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      contextAt.current = Date.now();
      try {
        const r = await supabase.rpc("bm_relationship_context");
        if (!r.error && !r.data && hadRelationship.current) void dissolve();
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(() => {
      if (appInFront() && Date.now() - contextAt.current >= pollDelay(10_000) - 500) void check();
    }, 10000);
    const channel = supabase
      .channel("bm-rel:" + rid, { config: { private: true } })
      .on("broadcast", { event: "space_dissolved" }, () => void check())
      // Until the backend authorizes this topic the join is refused; stop quietly (polling covers it).
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT")
          void supabase.removeChannel(channel);
      });
    return () => {
      clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [session?.user.id, rid, dissolve, dormant]);
  // Live changes: each event marks what it touched, and one short-delayed pass re-reads it (record
  // tables only where they changed). Without a confirmed channel, records re-read every table each minute.
  const uid = session?.user.id;
  useEffect(() => {
    if (!uid || !rid || dormant) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const pending = new Set<SetName>();
    const flush = () => {
      timer = null;
      const sets = new Set<string>(pending);
      pending.clear();
      // One cache scan and notification batch per Realtime burst, rather than one
      // for every affected dataset. Preserve account and relationship boundaries.
      void invalidateCoalesced(q =>
        q.queryKey[0] === "bm" && q.queryKey[1] === uid && q.queryKey[2] === rid &&
        typeof q.queryKey[3] === "string" && sets.has(q.queryKey[3]),
      );
    };
    const mark = (sets: SetName[]) => {
      sets.forEach((s) => pending.add(s));
      if (!timer) timer = setTimeout(flush, 400);
    };
    let channel = supabase.channel("bm-records:" + rid + ":" + Math.random().toString(36).slice(2));
    for (const table of WATCHED_TABLES)
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: "relationship_id=eq." + rid },
        () => {
          markDirty(table);
          // Penance verdicts, reminder decisions and asks also change what's waiting on whom.
          mark(["records", "needs"]);
        },
      );
    for (const [table, sets] of Object.entries(LIVE_SETS))
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: "relationship_id=eq." + rid },
        () => mark(sets),
      );
    // Inbox threads (contract B7): a reply, an answer or a new ask re-reads every thread list and
    // open thread at once (their keys are "threads:<filter>" / "thread:<kind>:<id>").
    let threadTimer: ReturnType<typeof setTimeout> | null = null;
    const threads = () => {
      if (threadTimer) return;
      // A single write can touch several watched tables. Refresh the thread only once per burst.
      threadTimer = setTimeout(() => {
        threadTimer = null;
        void invalidateCoalesced(q =>
          q.queryKey[0] === "bm" &&
          q.queryKey[1] === uid &&
          q.queryKey[2] === rid &&
          typeof q.queryKey[3] === "string" &&
          q.queryKey[3].startsWith("thread"),
        );
      }, 400);
    };
    for (const table of ["bm_thread_replies", "bm_alerts", "bm_permission_requests"])
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: "relationship_id=eq." + rid },
        threads,
      );
    channel.subscribe((status) => {
      // A read made before the channel was up is redone in full once it connects (lib/bm/query.ts).
      setRecordsLive(status === "SUBSCRIBED");
    });
    return () => {
      setRecordsLive(false);
      if (timer) clearTimeout(timer);
      if (threadTimer) clearTimeout(threadTimer);
      void supabase.removeChannel(channel);
    };
  }, [uid, rid, dormant]);
  const pushOn = !!profile?.push_notifications && profile.user_id === session?.user.id;
  useEffect(() => {
    if (!pushOn || !uid) return;
    void syncPushRegistration(uid);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void syncPushRegistration(uid);
    });
    return () => sub.remove();
  }, [pushOn, uid]);
  const value = useMemo<Value>(
    () => ({
      inviteCode,
      inviteExpiresAt,
      setInviteExpiresAt,
      setInviteCode,
      session,
      ready,
      loaded,
      error,
      relationship,
      profile,
      refresh,
    }),
    [inviteCode, inviteExpiresAt, session, ready, loaded, error, relationship, profile, refresh],
  );
  const scopeUid=session?.user.id??"";
  const scopeRid=relationship?.relationship_id??"";
  const scope=useMemo(()=>({uid:scopeUid,rid:scopeRid}),[scopeUid,scopeRid]);
  return <Context.Provider value={value}><ScopeContext.Provider value={scope}>{children}<AccountDormancyScreen visible={dormancy.waking} until={dormancy.until} urgentAccess={dormancy.urgentAccess} /></ScopeContext.Provider></Context.Provider>;
}
export function useBMScope(){
  const scope=useContext(ScopeContext);
  if(!scope)throw new Error("Private space provider is missing");
  return scope;
}
export function useBM() {
  const value = useContext(Context);
  if (!value) throw new Error("Private space provider is missing");
  return value;
}
export function memberName(context: Relationship | null, id: string | null) {
  const m = context?.members?.find((x) => x.user_id === id);
  return (
    m?.display_name ||
    (m?.role === "husband"
      ? husbandTitle(context)
      : m?.role === "wife"
        ? wifeTitle(context)
        : "Member")
  );
}
