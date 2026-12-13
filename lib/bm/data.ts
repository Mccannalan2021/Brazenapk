import { useCallback } from "react";
import { onlineManager, type UseQueryResult, useQueries, useQueryClient } from "@tanstack/react-query";
import { assertResult, errorMessage, supabase } from "./client";
import type { Tables } from "../bm-database";
import { useBMScope } from "./provider";
import type { Note } from "./records";
import { queryClient, dataKey, invalidateCoalesced, readRecordsFor } from "./query";
import { usePoll } from "./poll";
import { recordPerformance } from "./performance";

/**
 * Scoped server state (contract A5): every screen asks for the data sets it shows with
 * `useData("tasks", "balances")`, renders its loading state until `ready`, and never shows a
 * zero balance or an empty list before the server has answered. Each set is one React Query
 * query per account and relationship, shared by every screen that uses it.
 */
export type Balance = { userId: string; points: number; petTokens: number };
/** rpc('bm_balances'): both partners' balances, always the ledger sums. */
export type Balances = { wife: Balance | null; husband: Balance | null };
/** One thing waiting on the signed-in partner (rpc('bm_needs_approval')). */
export type NeedsRow = {
  type: string;
  id: string;
  title: string;
  at: string;
  route: string;
  points?: number;
  cost?: number;
  currency?: string;
  /** Petitions: skip, move_deadline, mercy or reward (contract B3). */
  kind?: string;
  /** Task submissions: "done" or "not_completed". */
  outcome?: string;
  /** Reward claims: "requested" / "done"; reward requests: "pending" / "countered". */
  stage?: string;
  /** Reward claims: the claimer's note on marking it done. */
  note?: string;
};

/**
 * rpc('bm_pet_status') (contract B12): her pet as the server computes it, so every device agrees.
 * Switched couples only; the current app computes the pet on the device (lib/bm/pet.ts).
 */
export type PetStatus = {
  xp: number;
  level: number;
  levelStart: number;
  levelEnd: number;
  fullness: number;
  state: string;
  hungry: boolean;
  lastFed: string;
  pendingXp: number;
  petTokens: number;
  pet: { name: string; kind: string; kindChosen: boolean; look: Record<string, string> } | null;
  settings: Record<string, unknown>;
};

/** rpc('bm_flow_status') (contract B3): his focus pin, her safeword pause, Today order, check-in questions. */
export type FlowStatus = {
  paused: boolean;
  pausedSince: string;
  /** Who called the pause (only they can lift it). */
  pausedBy: string;
  focus: { id: string; body: string; setAt: string } | null;
  /** Her focus for him (two-way focus, backend task 5022810a47); null until the backend sends it. */
  focusForHim: { id: string; body: string; setAt: string } | null;
  todayOrder: string[];
  checkInQuestions: { id: string; question: string }[];
};

/** One reward card as the server sees it (rpc('bm_rewards_status'), contract B4). */
export type RewardStatus = {
  rewardId: string;
  state: string;
  button: string;
  claimable: boolean;
  pendingClaimId: string;
  limitLeft: number | null;
  balance: number;
};

/** Things logged outside the shared tables (check-in, live sessions): ISO times or "". */
export type Signals = { checkIn: string; live: string };

export type Snapshot = {
  habits: Tables<"bm_habits">[];
  occurrences: Tables<"bm_habit_occurrences">[];
  rewards: Tables<"bm_rewards">[];
  claims: Tables<"bm_reward_claims">[];
  punishments: Tables<"bm_punishments">[];
  completions: Tables<"bm_punishment_completions">[];
  /**
   * Plain love notes plus every structured record (read from its real table), in the note shape
   * the parsers take. Love-note screens use `loveNotes`.
   */
  notes: Note[];
  /** Plain love notes only (bm_love_notes). */
  loveNotes: Note[];
  /** The newest 30 diary events. */
  activity: Tables<"bm_activity">[];
  ledger: Tables<"bm_points_ledger">[];
  /** Her Pet Tokens history (switched couples), oldest first. */
  tokens: Tables<"bm_pet_token_ledger">[];
  /** Her pet from the server (switched couples). */
  pet: PetStatus | null;
  /** Focus, safeword pause and his levers (switched couples). */
  flow: FlowStatus | null;
  /** Each reward's card state and exact button text (switched couples). */
  rewardStatus: RewardStatus[];
  /** Her petitions (skip, more time, mercy, a reward), newest first (switched couples). */
  petitions: Tables<"bm_petitions">[];
  /** Requests for a new reward, both ways, newest first (bm_reward_proposals). */
  proposals: Tables<"bm_reward_proposals">[];
  /** "I'm going to do this now" taps and their Yes / Not now, both ways, newest first (bm_initiations). */
  initiations: Tables<"bm_initiations">[];
  /** My inbox, all of it (members only ever see their own). */
  notifications: Tables<"bm_notifications">[];
  /** My unread inbox items only (badge, Lair). */
  unread: Tables<"bm_notifications">[];
  balances: Balances | null;
  needs: NeedsRow[];
  /** Today's check-in and live session, for the reminders that tick themselves. */
  signals: Signals;
};

/** Data sets and the snapshot fields each one fills. */
export const SETS = {
  tasks: ["habits", "occurrences"],
  rewards: ["rewards", "claims"],
  penance: ["punishments", "completions"],
  records: ["notes", "loveNotes"],
  activity: ["activity"],
  ledger: ["ledger"],
  tokens: ["tokens"],
  pet: ["pet"],
  flow: ["flow"],
  petitions: ["petitions"],
  proposals: ["proposals"],
  initiations: ["initiations"],
  rewardStatus: ["rewardStatus"],
  notifications: ["notifications"],
  unread: ["unread"],
  balances: ["balances"],
  needs: ["needs"],
  signals: ["signals"],
} as const satisfies Record<string, readonly (keyof Snapshot)[]>;
export type SetName = keyof typeof SETS;
type FieldOf<K extends SetName> = (typeof SETS)[K][number];

export const EMPTY_SNAPSHOT: Snapshot = {
  habits: [],
  occurrences: [],
  rewards: [],
  claims: [],
  punishments: [],
  completions: [],
  notes: [],
  loveNotes: [],
  activity: [],
  ledger: [],
  tokens: [],
  pet: null,
  flow: null,
  petitions: [],
  proposals: [],
  initiations: [],
  rewardStatus: [],
  notifications: [],
  unread: [],
  balances: null,
  needs: [],
  signals: { checkIn: "", live: "" },
};
const EMPTY = EMPTY_SNAPSHOT;

/** One snapshot from several useData() results: whatever wasn't asked for stays empty. */
export function snapshotOf(...parts: Partial<Snapshot>[]): Snapshot {
  const out: Snapshot = { ...EMPTY_SNAPSHOT };
  for (const part of parts)
    for (const key of Object.keys(EMPTY_SNAPSHOT) as (keyof Snapshot)[])
      if (part[key] !== undefined) (out as Record<string, unknown>)[key] = part[key];
  return out;
}

// Each collection must use a unique, immutable key. Postgres UUID order matches
// lexical order for its canonical lowercase representation. Ledger IDs are numeric.
const pageKeys = {
  bm_habits: "id",
  bm_habit_occurrences: "id",
  bm_rewards: "id",
  bm_reward_claims: "id",
  bm_punishments: "id",
  bm_punishment_completions: "punishment_id",
  bm_points_ledger: "id",
  bm_pet_token_ledger: "id",
  bm_notifications: "id",
} as const;

async function allRows<N extends keyof typeof pageKeys>(
  table: N,
  rid: string,
  inbox?: { uid: string; unreadOnly: boolean },
) {
  if (table === "bm_notifications" && !inbox?.uid) throw new Error("Sign in to load notifications.");
  const all: Tables<N>[] = [];
  const key = pageKeys[table];
  const pageSize = 1000;
  let cursor: string | number | undefined;
  // A deletion before the cursor cannot shift the next page. New rows behind
  // the cursor arrive on the next refresh, as these requests share no snapshot.
  for (;;) {
    const query = supabase.from(table).select("*").filter("relationship_id", "eq", rid);
    if (inbox) {
      query.filter("user_id", "eq", inbox.uid);
      if (inbox.unreadOnly) query.filter("read_at", "is", null);
    }
    if (cursor !== undefined) query.filter(key, "gt", cursor);
    const page = assertResult(await query.order(key).limit(pageSize)) as unknown as Tables<N>[];
    if (!Array.isArray(page)) throw new Error("Could not load the complete list. Try again.");
    for (const row of page) {
      const fields = row as Record<string, unknown>;
      if (fields.relationship_id !== rid || (inbox && (fields.user_id !== inbox.uid ||
          (inbox.unreadOnly && fields.read_at !== null)))) {
        throw new Error("List context changed. Refresh and try again.");
      }
      const id = fields[key];
      if ((typeof id !== "string" || !id) && (typeof id !== "number" || !Number.isSafeInteger(id)))
        throw new Error("Invalid list item identifier. Try again.");
      if (cursor !== undefined && (typeof id !== typeof cursor || id <= cursor))
        throw new Error("List order changed. Refresh and try again.");
      cursor = id;
      all.push(row);
    }
    if (page.length < pageSize) return all;
  }
}

// Occurrence materialisation only needs occasional nudges; running it on every 30-second
// tasks poll added avoidable database work. Share one in-flight refresh per relationship.
const HABIT_REFRESH_COOLDOWN = 5 * 60_000;
const habitRefreshes = new Map<string, { refreshedAt: number; pending?: Promise<void> }>();
async function refreshHabitSchedule(rid: string) {
  let state = habitRefreshes.get(rid);
  if (!state) {
    state = { refreshedAt: 0 };
    habitRefreshes.set(rid, state);
  }
  if (state.pending) return state.pending;
  if (Date.now() - state.refreshedAt < HABIT_REFRESH_COOLDOWN) return;
  const current = state;
  const pending = (async () => {
    try {
      const { error } = await supabase.rpc("bm_refresh_habits");
      if (error) throw error;
      current.refreshedAt = Date.now();
    } catch {
      // Best effort: the existing task rows still load, and a later fetch can retry.
    } finally {
      current.pending = undefined;
    }
  })();
  current.pending = pending;
  return pending;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
function parseBalance(v: unknown): Balance | null {
  if (!v || typeof v !== "object") return null;
  const x = v as { user_id?: unknown; points?: unknown; pet_tokens?: unknown };
  return {
    userId: typeof x.user_id === "string" ? x.user_id : "",
    points: num(x.points),
    petTokens: num(x.pet_tokens),
  };
}
export function parseBalances(v: unknown): Balances {
  const x = (v && typeof v === "object" ? v : {}) as { wife?: unknown; husband?: unknown };
  return { wife: parseBalance(x.wife), husband: parseBalance(x.husband) };
}
const text = (v: unknown) => (typeof v === "string" ? v : "");
export function parsePetStatus(v: unknown): PetStatus | null {
  if (!v || typeof v !== "object") return null;
  const x = v as Record<string, unknown>;
  const p = x.pet && typeof x.pet === "object" ? (x.pet as Record<string, unknown>) : null;
  const look: Record<string, string> = {};
  if (p?.look && typeof p.look === "object" && !Array.isArray(p.look))
    for (const [k, val] of Object.entries(p.look as Record<string, unknown>))
      if (typeof val === "string") look[k] = val;
  return {
    xp: num(x.xp),
    level: Math.max(1, num(x.level)),
    levelStart: num(x.level_start),
    levelEnd: num(x.level_end),
    fullness: Math.max(0, Math.min(100, num(x.fullness))),
    state: text(x.state) || "starving",
    hungry: x.hungry === true,
    lastFed: text(x.last_fed),
    pendingXp: num(x.pending_xp),
    petTokens: num(x.pet_tokens),
    pet: p
      ? { name: text(p.name), kind: text(p.kind) || "kitten", kindChosen: p.kind_chosen === true, look }
      : null,
    settings: x.settings && typeof x.settings === "object" ? (x.settings as Record<string, unknown>) : {},
  };
}
export function parseFlow(v: unknown): FlowStatus {
  const x = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const pause = x.pause && typeof x.pause === "object" ? (x.pause as Record<string, unknown>) : null;
  const f = x.focus && typeof x.focus === "object" ? (x.focus as Record<string, unknown>) : null;
  const h = x.focus_for_him && typeof x.focus_for_him === "object" ? (x.focus_for_him as Record<string, unknown>) : null;
  return {
    paused: x.paused === true,
    pausedSince: text(pause?.started_at),
    pausedBy: text(pause?.started_by),
    focus: f && typeof f.id === "string" ? { id: f.id, body: text(f.body), setAt: text(f.set_at) } : null,
    focusForHim: h && typeof h.id === "string" ? { id: h.id, body: text(h.body), setAt: text(h.set_at) } : null,
    todayOrder: Array.isArray(x.today_order)
      ? x.today_order.filter((i): i is string => typeof i === "string")
      : [],
    checkInQuestions: Array.isArray(x.check_in_questions)
      ? x.check_in_questions.flatMap((q) =>
          q && typeof q === "object" && typeof (q as Record<string, unknown>).id === "string"
            ? [{ id: (q as { id: string }).id, question: text((q as Record<string, unknown>).question) }]
            : [],
        )
      : [],
  };
}
function parseNeeds(v: unknown): NeedsRow[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    if (!x || typeof x !== "object") return [];
    const r = x as Record<string, unknown>;
    if (typeof r.type !== "string" || typeof r.id !== "string") return [];
    return [
      {
        type: r.type,
        id: r.id,
        title: typeof r.title === "string" ? r.title : "",
        at: typeof r.at === "string" ? r.at : "",
        route: typeof r.route === "string" ? r.route : "",
        points: typeof r.points === "number" ? r.points : undefined,
        cost: typeof r.cost === "number" ? r.cost : undefined,
        currency: typeof r.currency === "string" ? r.currency : undefined,
        kind: typeof r.kind === "string" ? r.kind : undefined,
        outcome: typeof r.outcome === "string" ? r.outcome : undefined,
        stage: typeof r.stage === "string" ? r.stage : undefined,
        note: typeof r.note === "string" ? r.note : undefined,
      },
    ];
  });
}

type Who = { uid: string; rid: string };
let taskBatchAvailable = true;
async function readTaskSnapshot(rid: string): Promise<Pick<Snapshot, "habits" | "occurrences"> | null> {
  try {
    const result = await supabase.rpc("bm_tasks_snapshot_v1", { scope_id: rid });
    if (result.error) {
      if (result.error.code === "PGRST202" || result.error.code === "42883") taskBatchAvailable = false;
      return null;
    }
    const raw = result.data;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const { habits, occurrences } = raw as Record<string, unknown>;
    const valid = (rows: unknown): rows is Array<Record<string, unknown>> =>
      Array.isArray(rows) && rows.length <= 2000 &&
      rows.every(row => row && typeof row === "object" && row.relationship_id === rid);
    if (!valid(habits) || !valid(occurrences)) return null;
    return { habits, occurrences } as unknown as Pick<Snapshot, "habits" | "occurrences">;
  } catch {
    return null;
  }
}
const FETCH: { [K in SetName]: (w: Who) => Promise<Pick<Snapshot, FieldOf<K>>> } = {
  tasks: async ({ rid }) => {
    // Materialize newly due occurrences before taking a complete batched snapshot.
    // A warm schedule refresh is a no-op, so both tables then cost one round trip.
    if (taskBatchAvailable) {
      await refreshHabitSchedule(rid);
      const batched = await readTaskSnapshot(rid);
      if (batched) return batched;
    }
    // Fallback for older servers, oversized snapshots and transient failures.
    // Read habit definitions while the server materializes their occurrences.
    // Occurrences must still be read AFTER the refresh, so new due tasks are not missed.
    const [habits, occurrences] = await Promise.all([
      allRows("bm_habits", rid),
      refreshHabitSchedule(rid).then(() => allRows("bm_habit_occurrences", rid)),
    ]);
    return { habits, occurrences };
  },
  rewards: async ({ rid }) => {
    const [rewards, claims] = await Promise.all([
      allRows("bm_rewards", rid),
      allRows("bm_reward_claims", rid),
    ]);
    return { rewards, claims };
  },
  penance: async ({ rid }) => {
    const [punishments, completions] = await Promise.all([
      allRows("bm_punishments", rid),
      allRows("bm_punishment_completions", rid),
    ]);
    return { punishments, completions };
  },
  records: ({ uid, rid }) => readRecordsFor(uid, rid),
  activity: async ({ rid }) => ({
    activity:
      assertResult(
        await supabase
          .from("bm_activity")
          .select("*")
          .eq("relationship_id", rid)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(30),
      ) ?? [],
  }),
  ledger: async ({ rid }) => ({ ledger: await allRows("bm_points_ledger", rid) }),
  tokens: async ({ rid }) => ({ tokens: await allRows("bm_pet_token_ledger", rid) }),
  pet: async () => ({ pet: parsePetStatus(assertResult(await supabase.rpc("bm_pet_status"))) }),
  flow: async () => ({ flow: parseFlow(assertResult(await supabase.rpc("bm_flow_status"))) }),
  rewardStatus: async () => {
    const raw = assertResult(await supabase.rpc("bm_rewards_status"));
    const list = Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [];
    return {
      rewardStatus: list.map((x) => ({
        rewardId: text(x.reward_id),
        state: text(x.state),
        button: text(x.button),
        claimable: x.claimable === true,
        pendingClaimId: text(x.pending_claim_id),
        limitLeft: typeof x.limit_left === "number" ? x.limit_left : null,
        balance: num(x.balance),
      })),
    };
  },
  petitions: async ({ rid }) => ({
    petitions:
      assertResult(
        await supabase
          .from("bm_petitions")
          .select("*")
          .eq("relationship_id", rid)
          .order("created_at", { ascending: false })
          .limit(200),
      ) ?? [],
  }),
  proposals: async ({ rid }) => ({
    proposals:
      assertResult(
        await supabase
          .from("bm_reward_proposals")
          .select("*")
          .eq("relationship_id", rid)
          .order("updated_at", { ascending: false })
          .limit(100),
      ) ?? [],
  }),
  initiations: async ({ rid }) => ({
    initiations:
      assertResult(
        await supabase
          .from("bm_initiations")
          .select("*")
          .eq("relationship_id", rid)
          .order("created_at", { ascending: false })
          .limit(100),
      ) ?? [],
  }),
  notifications: async ({ uid, rid }) => ({
    notifications: await allRows("bm_notifications", rid, { uid, unreadOnly: false }),
  }),
  unread: async ({ uid, rid }) => {
    const unread = await allRows("bm_notifications", rid, { uid, unreadOnly: true });
    return { unread: unread.sort((a, b) => b.created_at.localeCompare(a.created_at)) };
  },
  balances: async () => ({ balances: parseBalances(assertResult(await supabase.rpc("bm_balances"))) }),
  needs: async () => ({ needs: parseNeeds(assertResult(await supabase.rpc("bm_needs_approval"))) }),
  signals: async ({ uid, rid }) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const [checkIns, live] = await Promise.all([
      // Check In saves with bm_check_in_save (one row per partner, stamped `shared_at`).
      supabase
        .from("bm_check_ins")
        .select("shared_at")
        .eq("relationship_id", rid)
        .eq("author_id", uid)
        .order("shared_at", { ascending: false })
        .limit(1),
      supabase
        .from("bm_live_sessions")
        .select("started_at")
        .eq("relationship_id", rid)
        .gte("started_at", start.toISOString())
        .order("started_at", { ascending: false })
        .limit(1),
    ]);
    const checkIn = (checkIns.data as { shared_at?: string | null }[] | null)?.[0]?.shared_at;
    const liveRow = (live.data as { started_at?: string }[] | null)?.[0];
    return {
      signals: {
        checkIn: typeof checkIn === "string" ? checkIn : "",
        live: liveRow?.started_at ?? "",
      },
    };
  },
};

export type DataStatus = {
  /** Every requested set has arrived at least once. */
  ready: boolean;
  /** The latest failure of any requested set ("" when fine); older data stays shown. */
  error: string;
  /** Something is being re-read in the background. */
  refreshing: boolean;
  /** Re-read the requested sets now. */
  retry: () => Promise<void>;
};
export type Data<K extends SetName> = Pick<Snapshot, FieldOf<K>> & DataStatus;

/**
 * The data sets a screen shows. Until `ready`, fields hold empty values that must not be shown as
 * real (render the loading state instead); after that they hold the newest server answer. They
 * poll while the screen is in front; coming back to it re-reads whatever is older than 45 s.
 */
export function useData<K extends SetName>(...sets: K[]): Data<K> {
  const {uid,rid}=useBMScope();
  const qc = useQueryClient();
  const enabled = !!uid && !!rid;
  const sig = sets.join(",");
  const poll = usePoll(30_000, () => {
    // Realtime keeps sets fresh between polls, so only re-read what's 45 s old (or marked dirty).
    const old = Date.now() - 45_000;
    for (const set of sets)
      void qc.refetchQueries(
        {
          queryKey: dataKey(uid, rid, set),
          exact: true,
          predicate: (q) => q.state.isInvalidated || q.state.dataUpdatedAt < old,
        },
        { cancelRefetch: false },
      );
  });
  const combine = useCallback(
    (results: UseQueryResult<unknown>[]) => {
      const out: Record<string, unknown> = {};
      let ready = enabled;
      let error = "";
      let refreshing = false;
      results.forEach((r, i) => {
        const value = r.data as Record<string, unknown> | undefined;
        for (const field of SETS[sets[i]] as readonly (keyof Snapshot)[])
          out[field] = value ? value[field] : EMPTY[field];
        if (value === undefined) ready = false;
        if (r.isError && !error) error = errorMessage(r.error);
        if (r.isFetching) refreshing = true;
      });
      return { ...out, ready, error, refreshing };
    },
    [sig, enabled],
  );
  const result = useQueries({
    queries: sets.map((set) => ({
      queryKey: dataKey(uid, rid, set),
      queryFn: async () => {
        const started = Date.now();
        try { return await FETCH[set]({ uid, rid }); }
        finally { recordPerformance("data:" + set, Date.now() - started); }
      },
      enabled,
      // Match the focus catch-up window; quickly revisiting a screen should use its warm cache.
      // Realtime invalidation, explicit refresh and the foreground poll remain unchanged.
      staleTime: 45_000,
      // These sets have Realtime invalidation and manual refresh. Avoid a redundant
      // 30-second polling burst while keeping time-sensitive flows and tasks unchanged.
      refetchInterval: poll === false ? false : () => {
        const interval = poll();
        return set === "activity" || set === "rewards" || set === "proposals" || set === "petitions"
          ? Math.max(60_000, interval) : interval;
      },
    })),
    combine,
  });
  const retry = useCallback(
    async () => {
      await Promise.all(
        sets.map((set) => qc.refetchQueries({ queryKey: dataKey(uid, rid, set), exact: true }, { cancelRefetch: false })),
      );
    },
    [qc, uid, rid, sig],
  );
  return { ...(result as Omit<Data<K>, "retry">), retry } as Data<K>;
}

/** Re-read these sets for the signed-in couple (after a write); resolves once mounted ones are back. */
export async function invalidate(uid: string | undefined, rid: string | undefined, sets: SetName[]) {
  if (!uid || !rid) return;
  if (!sets.length) return;
  const wanted = new Set<string>(sets);
  // One cache traversal and notification batch, preserving the same scoped prefix matching.
  await invalidateCoalesced(q =>
    q.queryKey[0] === "bm" && q.queryKey[1] === uid && q.queryKey[2] === rid &&
    typeof q.queryKey[3] === "string" && wanted.has(q.queryKey[3]),
  );
}

/** The same, bound to the signed-in couple. */
export function useInvalidate() {
  const {uid,rid}=useBMScope();
  return useCallback((...sets: SetName[]) => invalidate(uid, rid, sets), [uid, rid]);
}

// Intent-driven preloading only; no mutation-producing task schedule or permission reads.
let prefetchAt=0;
const warmable:Partial<Record<string,SetName>>={"/rewards":"rewards","/history":"activity","/notes":"records","/notifications":"notifications"};
export function prefetchScreenData(path:string,uid:string,rid:string){
 const set=warmable[path.split("?")[0]];if(!uid||!rid||!set||!onlineManager.isOnline()||Date.now()-prefetchAt<1200)return;
 const key=dataKey(uid,rid,set),cached=queryClient.getQueryState(key);
 if(cached?.fetchStatus==="fetching"||cached?.dataUpdatedAt&&Date.now()-cached.dataUpdatedAt<45000)return;
 prefetchAt=Date.now();void queryClient.prefetchQuery<Partial<Snapshot>>({queryKey:key,queryFn:async()=>await FETCH[set]({uid,rid}),staleTime:45000,retry:false});
}
