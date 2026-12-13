import type { Tables } from "../bm-database";
import { assertResult, supabase } from "./client";
import type { IconName } from "../icons/LucideIcon";

/**
 * Demands and the Dom/sub flow (backend contract B3). A demand is a Good Girl
 * task he set her (`bm_habits` → `bm_habit_occurrences`) with its penance attached. She answers
 * with exactly two buttons; he judges; a Not Completed he approves turns the attached penance into
 * a real one she owes. Petitions are her asks; only he decides.
 */
type Occurrence = Tables<"bm_habit_occurrences">;
type Habit = Tables<"bm_habits">;

export type OccurrenceState =
  | "open"
  | "submitted"
  | "approved_done"
  | "approved_not_completed"
  | "penance_active"
  | "penance_submitted"
  | "penance_approved"
  | "skipped";

/**
 * Her habits come in two kinds (owner's decision, 2026-10-23): a DEMAND carries its penance
 * (Good Girl); a TASK has none — a little, cute point-earner on the Tasks tab. Same table,
 * same occurrences and review; only the penance tells them apart.
 */
export const isDemand = (h: { penance_title: string | null }) => !!h.penance_title;

export const TIERS = [
  { key: "light", label: "Light" },
  { key: "firm", label: "Firm" },
  { key: "severe", label: "Severe" },
] as const;
export const tierLabel = (key: string | null | undefined) =>
  TIERS.find((t) => t.key === key)?.label ?? (key ? key.charAt(0).toUpperCase() + key.slice(1) : "");

/** Postgres interval text ("02:00:00", "1 day 03:00:00", "-00:30:00") in milliseconds. */
export function intervalMs(v: unknown): number {
  if (typeof v !== "string" || !v) return 0;
  let ms = 0;
  const days = v.match(/(-?\d+)\s+days?/);
  if (days) ms += Number(days[1]) * 864e5;
  const time = v.match(/(-)?(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (time) {
    const t = (Number(time[2]) * 3600 + Number(time[3]) * 60 + Number(time[4])) * 1000;
    ms += time[1] ? -t : t;
  }
  return ms;
}

/**
 * The midnight that ends the day `at` falls on, in `tz` (the task's own timezone; the phone's
 * when missing or unknown). DST-safe: the wall-clock offset is re-read at the answer.
 */
export function endOfDay(at: Date | string, tz?: string | null): Date {
  const ms = new Date(at).getTime();
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz || undefined,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    /** The wall clock in `tz` at `t`, read as if it were UTC. */
    const wall = (t: number) => {
      const p: Record<string, string> = {};
      for (const x of fmt.formatToParts(new Date(t))) p[x.type] = x.value;
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
    };
    const local = new Date(wall(ms));
    const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1);
    let guess = midnight - (wall(ms) - ms);
    guess = midnight - (wall(guess) - guess);
    if (!Number.isFinite(guess)) throw new Error("bad date");
    return new Date(guess);
  } catch {
    const d = new Date(ms);
    d.setHours(24, 0, 0, 0);
    return d;
  }
}

/**
 * When it expires: midnight at the end of its due day, or later when he granted more time or her
 * safeword paused it (due_at + deadline_shift); null when he switched the deadline off.
 */
export function deadlineOf(o: Occurrence, h?: Habit | null): Date | null {
  if (h && h.deadline_enabled === false) return null;
  const shifted = new Date(o.due_at).getTime() + intervalMs(o.deadline_shift);
  return new Date(Math.max(shifted, endOfDay(o.due_at, h?.timezone).getTime()));
}

/** The same rule for rows of bm_task_list, whose `deadline` is the server's due_at + shift. */
export function rowDeadline(t: { due_at: string; deadline: string | null; deadline_enabled: boolean }) {
  if (!t.deadline_enabled) return null;
  const shifted = new Date(t.deadline ?? t.due_at).getTime();
  return new Date(Math.max(shifted, endOfDay(t.due_at).getTime()));
}

/**
 * A bm_task_list row's bucket under the midnight rule: servers that still judge by the time of
 * day call a task overdue at that time; it stays "today" until its deadline has passed.
 */
export function liveBucket(t: {
  bucket: string;
  due_at: string;
  deadline: string | null;
  deadline_enabled: boolean;
}) {
  const end = rowDeadline(t);
  return t.bucket === "overdue" && end && end.getTime() > Date.now() ? "today" : t.bucket;
}

/** Overdue only with a deadline, never during her safeword pause. */
export function isOverdue(o: Occurrence, h: Habit | undefined | null, paused: boolean, now = Date.now()) {
  if (paused || o.completed_at || (o.state && o.state !== "open")) return false;
  const due = deadlineOf(o, h);
  return !!due && due.getTime() < now;
}

const rpcError = (e: { message: string }) => new Error(e.message);

/** Her answer: "Done As I Was Told" (done) or "Not Completed". Retries change nothing. */
export async function reportDemand(occurrenceId: string, outcome: "done" | "not_completed") {
  const r = await supabase.rpc("bm_demand_report", { occurrence_id: occurrenceId, outcome });
  if (r.error) throw rpcError(r.error);
  return r.data;
}

/** His verdict. `penance` only when a Not Completed demand has none attached. */
export async function reviewDemand(args: {
  occurrenceId: string;
  approve: boolean;
  feedback?: string;
  remove?: boolean;
  penance?: { title: string; instructions?: string; tier: string };
}) {
  if (args.remove) {
    if (!args.approve) throw new Error("Removal requires approval.");
    const r = await supabase.rpc("bm_remove_unfinished_occurrence", { occurrence_id: args.occurrenceId, feedback: args.feedback?.trim() || undefined });
    if (r.error) throw rpcError(r.error);
    return r.data;
  }
  const r = await supabase.rpc("bm_demand_review", {
    occurrence_id: args.occurrenceId,
    approve: args.approve,
    feedback: args.feedback?.trim() || undefined,
    penance: args.penance,
  });
  if (r.error) throw rpcError(r.error);
  return r.data;
}

export type PetitionKind = "skip" | "move_deadline" | "mercy" | "reward";
export async function askPetition(args: {
  kind: PetitionKind;
  target: string;
  note?: string;
  requestedDue?: string;
}) {
  const r = await supabase.rpc("bm_petition_ask", {
    kind: args.kind,
    target: args.target,
    note: args.note?.trim() ?? "",
    requested_due: args.requestedDue,
  });
  if (r.error) throw rpcError(r.error);
  return r.data;
}

export const VERDICTS: Record<PetitionKind, { key: string; label: string; icon: IconName }[]> = {
  skip: [
    { key: "grant", label: "Let her skip it", icon: "Check" },
    { key: "deny", label: "Deny", icon: "X" },
  ],
  move_deadline: [
    { key: "grant", label: "Give her the time", icon: "Check" },
    { key: "deny", label: "Deny", icon: "X" },
  ],
  mercy: [
    { key: "clear", label: "Clear it", icon: "Heart" },
    { key: "reduce", label: "Soften it", icon: "ArrowDown" },
    { key: "stand", label: "Let it stand", icon: "Gavel" },
  ],
  reward: [
    { key: "gift", label: "Gift the rest", icon: "Gift" },
    { key: "lower_price", label: "Lower the price", icon: "ArrowDown" },
    { key: "deny", label: "Deny", icon: "X" },
  ],
};
export const PETITION_LABEL: Record<PetitionKind, string> = {
  skip: "begs to skip",
  move_deadline: "asks for more time",
  mercy: "begs for mercy",
  reward: "asks for a reward",
};

export async function decidePetition(petitionId: string, verdict: string, note = "") {
  const r = await supabase.rpc("bm_petition_decide", {
    petition_id: petitionId,
    verdict,
    note: note.trim(),
  });
  if (r.error) throw rpcError(r.error);
  return r.data;
}

/** His focus for tonight (only he sets, clears or marks it done). */
export async function setFocus(body: string) {
  assertResult(await supabase.rpc("bm_focus_set", { body: body.trim() }));
}
export async function endFocus(done: boolean) {
  assertResult(await supabase.rpc("bm_focus_end", { done }));
}

