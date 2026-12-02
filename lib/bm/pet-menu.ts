import type { Tables } from "../bm-database";
import type { Snapshot } from "./data";
import { dayKey } from "./calendar";
import type { HouseSettings } from "./house";
import { isPetCare } from "./pet";
import { isDemand } from "./demands";
import { type Claim, hasDoneStep, isOpenClaim, turnOf } from "./reward-claims";
import { reviewOf } from "~/components/bm/review";

/**
 * Her task menu inside the pet sheet — the mirror of His rewards (/favours): her points, today's
 * little tasks (never his demands — those stay on Good Girl) as red/green boxes, and the rewards
 * those points buy. Everything is derived
 * from the shared snapshot; writes go through the existing RPCs (bm_complete_habit,
 * bm_review_habit, bm_claim_reward, then the claim's steps in lib/bm/reward-claims.ts), so the
 * pet, the Good Girl tab and the Rewards tab always agree.
 */
type Occurrence = Tables<"bm_habit_occurrences">;
type Habit = Tables<"bm_habits">;
type Reward = Tables<"bm_rewards">;

/**
 * open = due today · overdue = due an earlier day · returned = he sent it back ·
 * pending = sent, waiting on his verdict · approved = points banked.
 */
export type HerTaskState = "open" | "overdue" | "returned" | "pending" | "approved";
export type HerTask = {
  occurrence: Occurrence;
  habit: Habit;
  state: HerTaskState;
  done: boolean;
  /** Due today (local day), as opposed to an earlier day. */
  dueToday: boolean;
};
export type HerUpcoming = { occurrence: Occurrence; habit: Habit };

const localDay = (iso: string | number) => dayKey(new Date(iso));

/** "21:00" (local) from a timestamp — TaskBoxView shows it as "9:00 PM". */
export function clockOf(iso: string) {
  const d = new Date(iso);
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

/**
 * Today's list: every open day due today or earlier (sent-back ones included), plus what she
 * sent today or what was due today and is already sent — still-red first, oldest first.
 * `upcoming` is the next day of each task that has nothing on today's list.
 * Deleted tasks are hidden; archived tasks keep their done days but their open days are paused.
 */
export function herTasks(
  data: Pick<Snapshot, "habits" | "occurrences">,
  wifeId: string | undefined,
  removed: ReadonlySet<string>,
  now = Date.now(),
) {
  const today = localDay(now);
  const habits = new Map(data.habits.map((h) => [h.id, h]));
  const list: HerTask[] = [];
  const next = new Map<string, HerUpcoming>();
  for (const o of data.occurrences) {
    const h = habits.get(o.habit_id);
    if (!wifeId || o.assigned_to !== wifeId || !h || removed.has(h.id) || isDemand(h)) continue;
    const due = localDay(o.due_at);
    if (o.completed_at) {
      if (due === today || localDay(o.completed_at) === today)
        list.push({
          occurrence: o,
          habit: h,
          state: reviewOf(o) === "pending" ? "pending" : "approved",
          done: true,
          dueToday: due === today,
        });
      continue;
    }
    if (!h.active) continue;
    if (due <= today)
      list.push({
        occurrence: o,
        habit: h,
        state: reviewOf(o) === "returned" ? "returned" : due < today ? "overdue" : "open",
        done: false,
        dueToday: due === today,
      });
    else {
      const prev = next.get(h.id);
      if (!prev || o.due_at < prev.occurrence.due_at) next.set(h.id, { occurrence: o, habit: h });
    }
  }
  list.sort(
    (a, b) =>
      Number(a.done) - Number(b.done) || a.occurrence.due_at.localeCompare(b.occurrence.due_at),
  );
  const listed = new Set(list.map((t) => t.habit.id));
  const upcoming = [...next.values()]
    .filter((u) => !listed.has(u.habit.id))
    .sort((a, b) => a.occurrence.due_at.localeCompare(b.occurrence.due_at));
  return {
    today: list,
    upcoming,
    open: list.filter((t) => !t.done).length,
    done: list.filter((t) => t.done).length,
  };
}

export type HerReward = {
  reward: Reward;
  /** Filed under Pet care: claiming it feeds her pet. */
  pet: boolean;
  /** A claim isn't finished yet — not claimable again until it is. */
  pending: boolean;
  /** Its claim limit is used up. */
  soldOut: boolean;
  /** Her balance in its currency (Pet Tokens for pet care on switched couples) covers it. */
  affordable: boolean;
};

/**
 * Her rewards (active, assigned to her, not deleted): pet care first, then what she can claim
 * right now, then by cost. Pending and completed claims are hers, oldest pending first and
 * newest completed first; `toMarkDone` waits on her, `toGiver` on him (contract reward-done).
 * Same availability rules the backend checks in bm_claim_reward.
 */
export function herRewards(
  data: Pick<Snapshot, "rewards" | "claims">,
  wifeId: string | undefined,
  house: HouseSettings,
  balance: number,
  tokens = 0,
) {
  const removed = new Set(house.removed);
  const rank = (x: HerReward) => (x.pending ? 2 : x.soldOut ? 3 : x.affordable ? 0 : 1);
  const claims = data.claims as Claim[];
  const doneStep = hasDoneStep(claims);
  const rewards: HerReward[] = data.rewards
    .filter((r) => r.active && !removed.has(r.id) && !!wifeId && r.assigned_to === wifeId)
    .map((r) => {
      const its = claims.filter((c) => c.reward_id === r.id && c.status !== "declined");
      return {
        reward: r,
        pet: isPetCare(house, r.id) || r.stream === "pet",
        affordable: (r.currency === "tokens" ? tokens : balance) >= r.cost,
        pending: its.some(isOpenClaim),
        soldOut: r.availability_limit !== null && its.length >= r.availability_limit,
      };
    })
    .sort(
      (a, b) => Number(b.pet) - Number(a.pet) || rank(a) - rank(b) || a.reward.cost - b.reward.cost,
    );
  const hers = (c: Claim) =>
    !removed.has(c.reward_id) && (!c.claimed_by || !wifeId || c.claimed_by === wifeId);
  const pending = claims
    .filter((c) => isOpenClaim(c) && hers(c))
    .sort((a, b) => a.claimed_at.localeCompare(b.claimed_at));
  const completed = claims
    .filter((c) => c.status === "fulfilled" && hers(c))
    .sort((a, b) => (b.fulfilled_at ?? b.claimed_at).localeCompare(a.fulfilled_at ?? a.claimed_at));
  return {
    rewards,
    pending,
    toMarkDone: pending.filter((c) => turnOf(c, doneStep) === "claimer"),
    toGiver: pending.filter((c) => turnOf(c, doneStep) === "giver"),
    doneStep,
    completed,
  };
}
