import { randomUUID } from "expo-crypto";
import { memberName, useBM } from "./provider";
import { type SetName, snapshotOf, useData, useInvalidate } from "./data";
import { assertResult, supabase } from "./client";
import { dayKey } from "./calendar";
import { isAppLink } from "./routes";
import { husbandTitle, wifeTitle } from "./titles";
import { type Claim, hasDoneStep, isOpenClaim } from "./reward-claims";
import type { Tables } from "../bm-database";
import {
  POINTS_MAX,
  REMINDER_DETAILS_MAX,
  REMINDER_TITLE_MAX,
  REPEATS,
  type ReminderCtx,
  type Repeat,
  autoDone,
  autoSets,
  validTime,
} from "./reminders";

/**
 * His rewards (/favours): tasks She sets Him, paid in points he spends on the rewards She offers —
 * the mirror of her Good Girl tasks and Rewards, on the one task/reward engine (contract A5):
 *   his tasks = bm_habits assigned to him (she gives them; only she approves, bm_task_review),
 *   her offers = bm_rewards assigned to him, his claims = bm_reward_claims on those. He submits
 *   with bm_task_submit and claims with bm_reward_claim; once he's had a reward he marks it done
 *   and she leaves her feedback and marks it complete (contract reward-done, ClaimSheet) — or, on
 *   servers without that step, she marks it given (bm_reward_deliver). His balance is
 *   bm_balances().husband — the ledger sum.
 * Inbox items for both are created by the backend.
 */

/** One task She set Him. */
export type HisTask = {
  id: string;
  title: string;
  details: string;
  /** "21:30", or "" for any time. */
  time: string;
  repeat: Repeat;
  points: number;
  currency?: "points" | "tokens";
  auto?: string;
  link?: string;
  active: boolean;
  /** The day it starts (YYYY-MM-DD). */
  date: string;
};
/**
 * open = still to do · pending = sent, waiting for her verdict ·
 * returned = she sent it back · approved = done, its points are his.
 */
export type HisTaskState = "open" | "pending" | "returned" | "approved";
export type HisTaskItem = HisTask & {
  done: boolean;
  /** His device sees the linked signal before the completion is stored or sent. */
  autoDone: boolean;
  state: HisTaskState;
  /** Today's occurrence. */
  occurrence: Tables<"bm_habit_occurrences"> | null;
};
export type HisFavour = { id: string; title: string; details: string; cost: number };
/**
 * A claim is pending until it's finished — he marks it done (`done`), she leaves her feedback and
 * marks it complete — then it's archived as completed (`given`, `givenAt`).
 */
export type HisClaim = {
  id: string;
  favourId: string;
  title: string;
  cost: number;
  claimedAt: string;
  /** He asked for it; it waits for her yes. */
  requested: boolean;
  /** He marked it done; it waits for her feedback. */
  done: boolean;
  given: boolean;
  givenAt: string | null;
  /** Her words when she completed it. */
  feedback: string;
  claim: Claim;
};
export type FavoursDraft = Pick<HisTask, "title" | "details" | "time" | "repeat" | "points" | "currency"> & {
  auto?: string;
  link?: string;
};

const pad = (n: number) => String(n).padStart(2, "0");
/** "21:00" (local) from a timestamp. */
const clockOf = (iso: string) => {
  const d = new Date(iso);
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
};
const REPEAT_KEYS = new Set<string>(REPEATS.map((r) => r.key));
const toRepeat = (frequency: string): Repeat =>
  REPEAT_KEYS.has(frequency) ? (frequency as Repeat) : "daily";
/** A local day + "HH:MM" as an instant. Any-time tasks sit at midday, clear of day edges. */
function localInstant(day: string, time: string) {
  const [y, m, d] = day.split("-").map(Number);
  const [hh, mm] = (validTime(time) ? time : "12:00").split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();
}
const tooMany = (n: number) => "Keep it under " + n + " characters.";
/** Where one day of a task stands (completions from before reviews count as approved). */
const stateOf = (o: Tables<"bm_habit_occurrences">): HisTaskState =>
  o.review_status === "pending"
    ? "pending"
    : o.review_status === "approved" || (!!o.completed_at && !o.review_status)
      ? "approved"
      : o.review_status === "returned"
        ? "returned"
        : "open";

/**
 * His tasks and rewards. `totals` also reads his ledger for the "earned · spent" line. Nothing may
 * be written before `loaded`.
 */
export function useFavours(opts: { totals?: boolean } = {}) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const me = bm.session?.user.id;
  const rid = bm.relationship?.relationship_id;
  const husbandId = bm.relationship?.members.find((m) => m.role === "husband")?.user_id;
  const wifeId = bm.relationship?.members.find((m) => m.role === "wife")?.user_id;
  const isWife = !!me && me === wifeId;
  // The records feed his linked tasks' auto rules.
  const rec = useData("records");
  const engine = useData(
    ...((["tasks", "rewards", "balances", ...(opts.totals ? ["ledger"] : [])]) as SetName[]),
  );
  // Whatever wasn't asked for (or hasn't arrived) reads as empty, never undefined.
  const ed = snapshotOf(engine);

  // His tasks in one shape.
  const habits = ed.habits.filter((h) => !!husbandId && h.assigned_to === husbandId);
  const tasks: HisTask[] = habits.map((h) => ({
    id: h.id,
    title: h.title,
    details: h.description,
    time: h.deadline_enabled === false ? "" : clockOf(h.due_at),
    repeat: toRepeat(h.frequency),
    points: h.points,
    currency: h.reward_currency === "tokens" ? "tokens" : "points",
    auto: h.auto_rule ?? undefined,
    link: isAppLink(h.link) ? h.link : undefined,
    active: h.active,
    date: dayKey(new Date(h.due_at)),
  }));
  // His linked tasks judge themselves on the data their rules need.
  const rules = useData(
    ...([
      ...new Set(tasks.filter((t) => t.active).flatMap((t) => autoSets(t.auto))),
    ] as SetName[]),
  );
  const data = snapshotOf(rec, engine, rules);
  const hisCtx: ReminderCtx = {
    data,
    signals: data.signals,
    me: husbandId,
    partnerId: wifeId,
    husband: true,
    partner: wifeId ? memberName(bm.relationship, wifeId) : "your partner",
    his: husbandTitle(bm.relationship),
    hers: wifeTitle(bm.relationship),
  };
  const today = dayKey(new Date());
  const live = (t: HisTask) => me === husbandId && autoDone(t.auto, hisCtx);
  const todayTasks: HisTaskItem[] = tasks.flatMap((t) => {
    if (!t.active) return [];
    const occurrence =
      ed.occurrences.find((o) => o.habit_id === t.id && dayKey(new Date(o.due_at)) === today) ??
      null;
    if (!occurrence) return [];
    const state = stateOf(occurrence);
    const open = state === "open" || state === "returned";
    return [{ ...t, done: state === "approved", autoDone: open && live(t), state, occurrence }];
  });
  todayTasks.sort(
    (a, b) => Number(a.done) - Number(b.done) || (a.time || "99").localeCompare(b.time || "99"),
  );
  /** Any day of one of his tasks, by occurrence id (a `?item=` link from Needs you). */
  function itemFor(occurrenceId: string): HisTaskItem | null {
    const occurrence = ed.occurrences.find((o) => o.id === occurrenceId);
    const task = occurrence && tasks.find((t) => t.id === occurrence.habit_id);
    if (!occurrence || !task) return null;
    const state = stateOf(occurrence);
    return { ...task, done: state === "approved", autoDone: false, state, occurrence };
  }
  const listed = new Set(todayTasks.map((t) => t.id));
  const otherTasks = tasks.filter((t) => t.active && !listed.has(t.id));

  // Her offers and his claims.
  const offers = ed.rewards.filter((r) => !!husbandId && r.assigned_to === husbandId);
  const offerIds = new Set(offers.map((r) => r.id));
  const favours: HisFavour[] = offers
    .filter((r) => r.active)
    .map((r) => ({ id: r.id, title: r.title, details: r.description, cost: r.cost }));
  const rawClaims = ed.claims as Claim[];
  // The "mark it done" step, once the backend has it (contract reward-done).
  const doneStep = hasDoneStep(rawClaims);
  const claims: HisClaim[] = rawClaims
    .filter((c) => offerIds.has(c.reward_id))
    .map((c) => ({
      id: c.id,
      favourId: c.reward_id,
      title: offers.find((r) => r.id === c.reward_id)?.title ?? "His reward",
      cost: c.cost,
      claimedAt: c.claimed_at,
      requested: c.status === "requested",
      done: c.status === "done",
      given: c.status === "fulfilled",
      givenAt: c.fulfilled_at,
      feedback: c.feedback ?? "",
      claim: c,
    }))
    .sort((a, b) => b.claimedAt.localeCompare(a.claimedAt));
  // Open claims only: a declined ask is simply over.
  const toGive = claims
    .filter((c) => isOpenClaim(c.claim))
    .sort((a, b) => a.claimedAt.localeCompare(b.claimedAt));
  const completed = claims
    .filter((c) => c.given)
    .sort((a, b) => (b.givenAt ?? "").localeCompare(a.givenAt ?? ""));
  /** Favours with a claim that isn't finished — not claimable again until it is. */
  const pendingFavours = new Set(toGive.map((c) => c.favourId));

  // His points: the ledger sum.
  const balance = ed.balances?.husband?.points ?? 0;
  let earned: number | null = null;
  let spent: number | null = null;
  if (opts.totals) {
    earned = spent = 0;
    for (const l of ed.ledger)
      if (l.user_id === husbandId) {
        if (l.amount > 0) earned += l.amount;
        else spent -= l.amount;
      }
  }
  const loaded = rec.ready && engine.ready && rules.ready;

  const ensure = (who: "wife" | "husband") => {
    if (!rid || !me) throw new Error("Sign in again to keep going.");
    if (!loaded) throw new Error("One moment — still loading.");
    if (who === "wife" && !isWife) throw new Error("Only she can change his tasks and rewards.");
    if (who === "husband" && me !== husbandId) throw new Error("Only he can do that.");
    return { rid, me };
  };
  // Saves return at once; what they touched re-reads in the background.
  const reread = (...sets: SetName[]) => invalidate(...sets);

  /** Her: set or change one of his tasks. `newId` stays the same across retries of one form. */
  async function saveTask(id: string | null, draft: FavoursDraft, newId: string = randomUUID()) {
    const { rid, me } = ensure("wife");
    const title = draft.title.replace(/\s+/g, " ").trim();
    if (!title) throw new Error("Write what you want him to do.");
    if (title.length > REMINDER_TITLE_MAX) throw new Error(tooMany(REMINDER_TITLE_MAX));
    if (draft.details.trim().length > REMINDER_DETAILS_MAX)
      throw new Error("Keep the details under " + REMINDER_DETAILS_MAX + " characters.");
    if (draft.time && !validTime(draft.time))
      throw new Error("Use a time like 21:30, or pick one above.");
    if (!Number.isFinite(draft.points) || draft.points < 0 || draft.points > POINTS_MAX)
      throw new Error("Pick between 0 and " + POINTS_MAX + (draft.currency === "tokens" ? " Pet Tokens." : " points."));
    const before = id ? tasks.find((t) => t.id === id) : undefined;
    const start = before && draft.repeat !== "once" ? before.date : today;
    const value = {
      title,
      description: draft.details.trim(),
      due_at: localInstant(start, draft.time),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      frequency: draft.repeat,
      interval_days: null,
      points: Math.trunc(draft.points),
      reward_currency: draft.currency ?? "points",
      auto_rule: draft.auto ?? null,
      link: draft.link ?? null,
      // "Any time" has no deadline: never overdue.
      deadline_enabled: !!draft.time,
      active: true,
    };
    const r = id
      ? await supabase.from("bm_habits").update(value).eq("id", id).select("id").single()
      : await supabase
          .from("bm_habits")
          .insert({ id: newId, relationship_id: rid, created_by: me, ...value })
          .select("id")
          .single();
    if (r.error && r.error.code !== "23505") throw new Error(r.error.message);
    void reread("tasks");
  }

  async function archiveTask(task: HisTask) {
    ensure("wife");
    assertResult(
      await supabase.from("bm_habits").update({ active: false }).eq("id", task.id).select("id").single(),
    );
    void reread("tasks");
  }

  /** Him: done today — sent for her verdict. */
  async function complete(item: HisTaskItem) {
    ensure("husband");
    if (item.auto) throw new Error("This one turns green by itself when you do it in the app.");
    if (!item.occurrence) throw new Error("This one isn’t due today.");
    assertResult(await supabase.rpc("bm_task_submit", { occurrence_id: item.occurrence.id }));
    void reread("tasks", "needs");
  }

  /** Her verdict on one he sent: approve awards his points once; send back needs words. */
  async function review(item: HisTaskItem, approve: boolean, feedback: string) {
    ensure("wife");
    if (!item.occurrence) return;
    const words = feedback.trim();
    if (!words) throw new Error("Tell him what to fix before you send it back.");
    const r = await supabase.rpc("bm_task_review", {
      occurrence_id: item.occurrence.id,
      approve,
      feedback: words.slice(0, 2000),
    });
    if (r.error)
      throw new Error(/nothing to review/i.test(r.error.message) ? "Already handled." : r.error.message);
    void reread("tasks", "balances", "ledger", "needs");
  }

  async function saveFavour(
    id: string | null,
    f: { title: string; details: string; cost: number },
    newId: string = randomUUID(),
  ) {
    const { rid, me } = ensure("wife");
    const title = f.title.replace(/\s+/g, " ").trim();
    if (!title) throw new Error("Name the favour.");
    if (!Number.isFinite(f.cost) || f.cost < 1 || f.cost > 5000)
      throw new Error("Set a cost between 1 and 5000 points.");
    const value = {
      title: title.slice(0, REMINDER_TITLE_MAX),
      description: f.details.trim().slice(0, REMINDER_DETAILS_MAX),
      cost: Math.trunc(f.cost),
      active: true,
    };
    const r = id
      ? await supabase.from("bm_rewards").update(value).eq("id", id).select("id").single()
      : await supabase
          .from("bm_rewards")
          .insert({ id: newId, relationship_id: rid, created_by: me, ...value })
          .select("id")
          .single();
    if (r.error && r.error.code !== "23505") throw new Error(r.error.message);
    void reread("rewards");
  }

  async function archiveFavour(favour: HisFavour) {
    ensure("wife");
    assertResult(
      await supabase.from("bm_rewards").update({ active: false }).eq("id", favour.id).select("id").single(),
    );
    void reread("rewards");
  }

  /** Him: spend points on a favour. `requestId` stays the same across retries of one tap. */
  async function claim(favour: HisFavour, requestId: string) {
    ensure("husband");
    if (claims.some((c) => c.id === requestId)) return;
    const pendingMessage = doneStep
      ? "You’ve already claimed this one — it’s yours to claim again once it’s finished."
      : "You’ve already claimed this one — it’s pending until she gives it.";
    if (pendingFavours.has(favour.id)) throw new Error(pendingMessage);
    if (balance < favour.cost)
      throw new Error("You need " + (favour.cost - balance) + " more points for this one.");
    let claimed: unknown;
    try {
      claimed = assertResult(
        await supabase.rpc("bm_reward_claim", { reward_id: favour.id, request_id: requestId }),
      );
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      if (/pending delivery/i.test(m)) throw new Error(pendingMessage);
      if (/not enough points/i.test(m))
        throw new Error("Not enough points for this one yet. Nothing was taken.");
      throw e;
    }
    void reread("rewards", "balances", "ledger", "needs");
    return claimed;
  }

  /** Her, on servers without the done step: mark a claimed favour as given (no point change). */
  async function give(c: HisClaim) {
    ensure("wife");
    if (c.given) return;
    assertResult(await supabase.rpc("bm_reward_deliver", { claim_id: c.id }));
    void reread("rewards", "needs");
  }

  return {
    isWife,
    husbandId,
    wifeId,
    hisCtx,
    tasks,
    todayTasks,
    itemFor,
    otherTasks,
    favours,
    claims,
    toGive,
    completed,
    pendingFavours,
    doneStep,
    earned,
    spent,
    balance,
    petTokens: ed.balances?.husband?.petTokens ?? 0,
    saveTask,
    archiveTask,
    complete,
    review,
    saveFavour,
    archiveFavour,
    claim,
    give,
    loaded,
    error: rec.error || engine.error || rules.error,
    retry: async () => {
      await Promise.all([rec.retry(), engine.retry(), rules.retry()]);
    },
  };
}

/**
 * His device: linked tasks She set him that completed themselves today are sent for her verdict.
 * Returns whether anything was written.
 */
export async function keepHisTasks(args: {
  rid: string | undefined;
  me: string | undefined;
  items: HisTaskItem[];
  busy: Set<string>;
}) {
  const { rid, me, items, busy } = args;
  if (!rid || !me) return false;
  const today = dayKey(new Date());
  let changed = false;
  for (const it of items) {
    if (!it.autoDone) continue;
    const key = "his:" + it.id + ":" + today;
    if (busy.has(key)) continue;
    busy.add(key);
    try {
      if (!it.occurrence) continue;
      assertResult(await supabase.rpc("bm_task_submit", { occurrence_id: it.occurrence.id }));
      changed = true;
    } catch {
      busy.delete(key);
    }
  }
  return changed;
}
