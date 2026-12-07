import { useMemo } from "react";
import { randomUUID } from "expo-crypto";
import type { Href } from "expo-router";
import { memberName, useBM } from "./provider";
import { type SetName, type Signals, type Snapshot, snapshotOf, useData, useInvalidate } from "./data";
import { husbandTitle, wifeTitle } from "./titles";
import { type Note, insertNote, isStructuredNote, notesOfType, updateNote } from "./notes";
import { calendarData, dayKey } from "./calendar";
import { ALERT_OPTIONS, alertData } from "./alerts";
import { permissionTodo } from "./permission";
import type { LedgerRow } from "./points";
import type { IconName } from "../icons/LucideIcon";
import { R, isAppLink, pathTo } from "./routes";
import { isThreadNotice } from "./threads";
import { type Claim, hasDoneStep, isOpenClaim, turnOf } from "./reward-claims";

/**
 * Daily reminders: each partner's own checklist for the day. One author-owned bm_notes row per
 * reminder with JSON
 *   {type:"daily-reminder", version:1, title, details, time, repeat, date, status, done, auto?, link?}
 * Both members can read them (partner sees your list read-only); only the author edits; nothing
 * is deleted — "Remove" archives. `done` keeps the last 60 ticked days (YYYY-MM-DD).
 * `auto` ties a reminder to something logged in the app (calendar entry, Good Girl task, penance…)
 * so it ticks itself once that is logged today.
 *
 * Her reminders go through Him (his title via husbandTitle()):
 *   she saves → "pending" request → he approves with points (or declines with a note) in one
 *   Husband-authored row {type:"reminder-approval", version:1, reminder_id, rev, status, points, note}.
 *   Approved = locked: she can't edit or remove it, it shows red each day until she ticks it, and
 *   every ticked day earns `points` via bm_points_adjust (kind bonus, idempotency key
 *   "reminder:<id>:<day>") — written by the backend the moment she ticks (migration 20261015034246),
 *   which also enforces the lock, sends Him the request / Her the decision, and nudges her at 6 PM and
 *   11 PM (her timezone) while a locked reminder is still open.
 *   `rev` is bumped on every save of hers, so an approval only covers the exact version he saw.
 *   He can unlock (status "unlocked") so she can change or remove it, which asks him again.
 *   Days restart at local midnight (done is per YYYY-MM-DD).
 */
export type Repeat = "daily" | "weekdays" | "weekends" | "once";
export type ReminderStatus = "active" | "archived";
export type DailyReminder = {
  type: "daily-reminder";
  version: 1;
  title: string;
  details: string;
  /** "HH:MM" (24h) or "" for any time today. */
  time: string;
  repeat: Repeat;
  /** First day it applies (the only day for "once"). */
  date: string;
  status: ReminderStatus;
  done: string[];
  auto?: string;
  link?: string;
  /** Bumped on every save so his approval covers one exact version. */
  rev: number;
};
export type ReminderRow = {
  note: Note;
  data: DailyReminder;
  /**
   * Younger duplicates folded into this (older) row on load — see mergeTwins(). They stay hidden;
   * a day counts as done if any of them was ticked that day.
   */
  twins?: ReminderRow[];
};
export const REMINDER_TITLE_MAX = 120;
export const REMINDER_DETAILS_MAX = 600;
export const REPEATS: { key: Repeat; label: string }[] = [
  { key: "daily", label: "Every day" },
  { key: "weekdays", label: "Weekdays" },
  { key: "weekends", label: "Weekends" },
  { key: "once", label: "Just today" },
];
export const repeatLabel = (r: Repeat) => REPEATS.find((x) => x.key === r)?.label ?? "Every day";

const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const validTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/**
 * A reminder's title as shown. Older ones were saved as "Send … an alert"; the app calls that
 * Notify now. Display only: the saved title (a locked reminder can't be edited) stays as it is.
 */
export function shownTitle(title: string) {
  return title.replace(/^send (.+?) an? alert$/i, "Notify $1");
}

export function parseReminder(x: Record<string, unknown>): DailyReminder | null {
  if (x.type !== "daily-reminder") return null;
  const title = typeof x.title === "string" ? x.title.trim().slice(0, REMINDER_TITLE_MAX) : "";
  if (!title || !isDay(x.date)) return null;
  const repeat: Repeat = REPEATS.some((r) => r.key === x.repeat) ? (x.repeat as Repeat) : "daily";
  return {
    type: "daily-reminder",
    version: 1,
    title,
    details: typeof x.details === "string" ? x.details.slice(0, REMINDER_DETAILS_MAX) : "",
    time: typeof x.time === "string" && validTime(x.time) ? x.time : "",
    repeat,
    date: x.date,
    status: x.status === "archived" ? "archived" : "active",
    done: Array.isArray(x.done) ? x.done.filter(isDay).slice(-60) : [],
    auto: typeof x.auto === "string" ? x.auto.slice(0, 80) : undefined,
    link: isAppLink(x.link) ? x.link : undefined,
    rev: typeof x.rev === "number" && Number.isFinite(x.rev) ? Math.max(0, Math.trunc(x.rev)) : 0,
  };
}

// ---------------------------------------------------------------------------------------------
// Duplicates. The backend (migration 20261022120100) refuses a new or changed reminder when the same
// person already has an active one with the same title (case/spacing-insensitive), a clashing
// part of the day and a day in common. Older data can still hold such pairs, so on load the
// younger twin is folded into the older one (same rule as bm_private.reminder_same/overlap).

/** lower(trim(collapse spaces)) — bm_private.reminder_title_key. */
export const reminderTitleKey = (t: string) => t.trim().replace(/\s+/g, " ").toLowerCase();

/** "" (any time) clashes with every part of the day. */
export function dayPart(time: string): "any" | "morning" | "afternoon" | "evening" | "night" {
  if (!validTime(time)) return "any";
  const [h, m] = time.split(":").map(Number);
  const mins = h * 60 + m;
  return mins < 720 ? "morning" : mins < 1020 ? "afternoon" : mins < 1260 ? "evening" : "night";
}

const addDays = (day: string, n: number) => {
  const d = new Date(day + "T12:00:00");
  d.setDate(d.getDate() + n);
  return dayKey(d);
};

/** Same title, clashing day-part and at least one shared day from yesterday on (both active). */
export function remindersClash(a: DailyReminder, b: DailyReminder) {
  if (a.status !== "active" || b.status !== "active") return false;
  const key = reminderTitleKey(a.title);
  if (!key || key !== reminderTitleKey(b.title)) return false;
  const pa = dayPart(a.time);
  const pb = dayPart(b.time);
  if (pa !== "any" && pb !== "any" && pa !== pb) return false;
  const yesterday = addDays(dayKey(new Date()), -1);
  const start = [a.date, b.date, yesterday].sort().pop() as string;
  const days = new Set([a.date, b.date]);
  for (let i = 0; i <= 7; i++) days.add(addDays(start, i));
  for (const d of days) if (d >= yesterday && scheduledOn(a, d) && scheduledOn(b, d)) return true;
  return false;
}

/**
 * Folds duplicates: per author, oldest first, a row that clashes with an earlier shown row is
 * hidden inside that row's `twins`. Nothing is written here — the younger twin is only archived
 * when its author saves the shown one (useReminders().save).
 */
export function mergeTwins(rows: ReminderRow[]): ReminderRow[] {
  const oldest = [...rows].sort(
    (a, b) =>
      a.note.created_at.localeCompare(b.note.created_at) || a.note.id.localeCompare(b.note.id),
  );
  const shown: ReminderRow[] = [];
  const hidden = new Set<string>();
  for (const row of oldest) {
    const keep = shown.find(
      (k) => k.note.author_id === row.note.author_id && remindersClash(k.data, row.data),
    );
    if (keep) {
      keep.twins = [...(keep.twins ?? []), row];
      hidden.add(row.note.id);
    } else shown.push({ ...row });
  }
  const byId = new Map(shown.map((r) => [r.note.id, r]));
  // Keep the incoming order (newest first) for everything still shown.
  return rows.filter((r) => !hidden.has(r.note.id)).map((r) => byId.get(r.note.id)!);
}

/** Ticked that day — on this row or any hidden twin. */
export const doneOn = (row: ReminderRow, day: string) =>
  row.data.done.includes(day) || !!row.twins?.some((t) => t.data.done.includes(day));

export type ApprovalStatus = "approved" | "declined" | "unlocked";
export type ReminderApproval = {
  type: "reminder-approval";
  version: 1;
  reminder_id: string;
  rev: number;
  status: ApprovalStatus;
  points: number;
  /** Switched couples: what each tick pays in Pet Tokens (contract B12). */
  tokens?: number;
  note: string;
  /** Day He approved this version; ticks from this day on earn points. */
  approved_on: string;
};
/** What one tick pays: Pet Tokens on switched couples (earlier approvals keep their value 1:1). */
export const payOf = (a: ReminderApproval) => a.tokens ?? a.points;
export const POINTS_MAX = 500;
export const POINT_CHOICES = [5, 10, 15, 25, 50];
export function parseApproval(x: Record<string, unknown>): ReminderApproval | null {
  if (x.type !== "reminder-approval" || typeof x.reminder_id !== "string") return null;
  const status: ApprovalStatus | null =
    x.status === "approved" || x.status === "declined" || x.status === "unlocked" ? x.status : null;
  if (!status) return null;
  return {
    type: "reminder-approval",
    version: 1,
    reminder_id: x.reminder_id,
    rev: typeof x.rev === "number" ? Math.trunc(x.rev) : 0,
    status,
    points:
      typeof x.points === "number" && Number.isFinite(x.points)
        ? Math.min(POINTS_MAX, Math.max(0, Math.trunc(x.points)))
        : 0,
    ...(typeof x.tokens === "number" && Number.isFinite(x.tokens)
      ? { tokens: Math.min(POINTS_MAX, Math.max(0, Math.trunc(x.tokens))) }
      : {}),
    note: typeof x.note === "string" ? x.note.slice(0, 300) : "",
    approved_on: isDay(x.approved_on) ? x.approved_on : "",
  };
}
export type ApprovalRow = { note: Note; data: ReminderApproval };

/** Where one of her reminders stands with Him. His own reminders are always "own". */
export type Standing =
  | { state: "own" }
  | { state: "pending"; approval?: ApprovalRow }
  | { state: "approved"; approval: ApprovalRow }
  | { state: "declined"; approval: ApprovalRow }
  | { state: "unlocked"; approval: ApprovalRow };

export function standingOf(
  row: ReminderRow,
  approvals: ApprovalRow[],
  wifeId: string | undefined,
): Standing {
  if (row.note.author_id !== wifeId) return { state: "own" };
  const mine = approvals.find((a) => a.data.reminder_id === row.note.id);
  if (!mine || mine.data.rev !== row.data.rev) return { state: "pending", approval: mine };
  return { state: mine.data.status, approval: mine } as Standing;
}

export const awardKey = (reminderId: string, day: string) => "reminder:" + reminderId + ":" + day;
export function awarded(
  ledger: readonly { idempotency_key: string }[],
  reminderId: string,
  day: string,
) {
  const key = awardKey(reminderId, day);
  return ledger.some((l) => l.idempotency_key === key);
}

/** Is this reminder on the list for `day` (YYYY-MM-DD)? */
export function scheduledOn(r: Pick<DailyReminder, "status" | "date" | "repeat">, day: string) {
  if (r.status !== "active" || day < r.date) return false;
  const dow = new Date(day + "T12:00:00").getDay();
  if (r.repeat === "once") return day === r.date;
  if (r.repeat === "weekdays") return dow >= 1 && dow <= 5;
  if (r.repeat === "weekends") return dow === 0 || dow === 6;
  return true;
}

/** "9:00 PM" from "21:00". */
export function timeLabel(t: string) {
  if (!validTime(t)) return "Any time";
  const [h, m] = t.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
const hhmm = (iso: string) => {
  const d = new Date(iso);
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
};

// ---------------------------------------------------------------------------------------------
// Prompts: suggestions that react to what has been logged in the app, plus evergreen ideas.

export type Prompt = {
  key: string;
  group: "today" | "idea";
  icon: IconName;
  title: string;
  details: string;
  time?: string;
  auto?: string;
  link?: string;
};

export type ReminderCtx = {
  data: Snapshot;
  me: string | undefined;
  partnerId: string | undefined;
  husband: boolean;
  partner: string;
  his: string;
  hers: string;
  /** Things logged outside the shared snapshot (check-in, live sessions), ISO times or "". */
  signals?: Signals;
};
export type { Signals };

/** Same rule as reviewOf() in components/bm/review.tsx. */
const awaitingReview = (o: Snapshot["occurrences"][number]) =>
  o.review_status === "pending" || (o.review_status === "returned" && !!o.completed_at);
/**
 * What the viewer gives and judges: the partner's tasks waiting for a verdict, and the partner's
 * claims waiting on the viewer — for feedback once marked done (contract reward-done), or to be
 * delivered on servers without that step (switched couples have both directions; contract A5).
 */
const reviewsFor = (data: Snapshot, me: string | undefined) =>
  data.occurrences.filter((o) => awaitingReview(o) && o.assigned_to !== me);
const deliveriesFor = (data: Snapshot, me: string | undefined) => {
  const claims = data.claims as Claim[];
  const doneStep = hasDoneStep(claims);
  return claims.filter((x) => x.claimed_by !== me && turnOf(x, doneStep) === "giver");
};
const within = (iso: string, hours: number) => Date.now() - new Date(iso).getTime() < hours * 36e5;
const isToday = (iso: string) => dayKey(new Date(iso)) === dayKey(new Date());

function myCalendarToday(data: Snapshot, me: string | undefined) {
  const today = dayKey(new Date());
  return data.notes.some((n) => n.author_id === me && calendarData(n.body)?.date === today);
}

/** Latest calendar entry from the last few days for one person. */
function recentCalendar(data: Snapshot, who: string | undefined, days: number) {
  const since = dayKey(new Date(Date.now() - days * 864e5));
  return data.notes
    .filter((n) => n.author_id === who)
    .map((n) => calendarData(n.body))
    .filter((c): c is NonNullable<typeof c> => !!c && c.date >= since)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
}

/** What reminderPrompts() reads (besides records): the Reminders screen asks for these. */
export const PROMPT_SETS: SetName[] = ["tasks", "penance", "rewards", "balances", "unread"];

export function reminderPrompts(c: ReminderCtx): Prompt[] {
  const { data, me, husband, partner } = c;
  const out: Prompt[] = [];
  const now = new Date();
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const activeHabits = new Map(data.habits.filter((h) => h.active).map((h) => [h.id, h]));
  const mine = (assigned: string | null) => !assigned || assigned === me;

  if (!husband) {
    for (const o of data.occurrences) {
      const h = activeHabits.get(o.habit_id);
      if (!h || o.completed_at || !mine(o.assigned_to)) continue;
      const due = new Date(o.due_at);
      if (due > endOfToday) continue;
      const late = due < now;
      out.push({
        key: "habit:" + o.id,
        group: "today",
        icon: late ? "AlarmClock" : "Sparkles",
        title: (late ? "Catch up: " : "Good Girl: ") + h.title,
        details: late
          ? "This one is overdue — get it done and send it to " + c.his + " for review."
          : "Due " + timeLabel(hhmm(o.due_at)) + ". Send it for review when it’s done.",
        time: late ? undefined : hhmm(o.due_at),
        auto: "habit:" + h.id,
        link: R.habits,
      });
    }
    for (const p of data.punishments) {
      if (!p.active || p.assigned_to !== me) continue;
      if (data.completions.some((x) => x.punishment_id === p.id)) continue;
      out.push({
        key: "penance:" + p.id,
        group: "today",
        icon: "Gavel",
        title: "Serve penance: " + p.title,
        details: "Pay it, add your proof, and let " + c.his + " know.",
        auto: "penance:" + p.id,
        link: R.punishments,
      });
    }
    const points = data.balances?.wife?.points ?? 0;
    const claims = data.claims as Claim[];
    const pending = new Set(claims.filter(isOpenClaim).map((x) => x.reward_id));
    // Her claims she's had and not yet marked done (contract reward-done).
    const doneStep = hasDoneStep(claims);
    for (const claim of claims
      .filter((x) => x.claimed_by === me && turnOf(x, doneStep) === "claimer")
      .slice(0, 3)) {
      const reward = data.rewards.find((r) => r.id === claim.reward_id);
      out.push({
        key: "mark-done:" + claim.id,
        group: "today",
        icon: "Gift",
        title: "Mark “" + (reward?.title ?? "your reward") + "” done",
        details: "Had it? Mark it done so " + c.his + " can leave his feedback.",
        link: R.rewards,
      });
    }
    const cheapest = data.rewards
      .filter(
        (r) =>
          r.active &&
          r.assigned_to === me &&
          r.currency !== "tokens" &&
          !pending.has(r.id) &&
          r.cost > 0 &&
          r.cost <= points,
      )
      .sort((a, b) => a.cost - b.cost)[0];
    if (cheapest)
      out.push({
        key: "reward:" + cheapest.id,
        group: "today",
        icon: "Gift",
        title: "Claim “" + cheapest.title + "”",
        details:
          "You have " +
          points +
          (points === 1 ? " point" : " points") +
          " — enough for this reward.",
        link: R.rewards,
      });
  } else {
    const reviews = reviewsFor(data, me).length;
    if (reviews)
      out.push({
        key: "reviews",
        group: "today",
        icon: "Sparkles",
        title: "Review her Good Girl tasks",
        details: reviews + " waiting. Leave feedback so her points land.",
        auto: "reviews",
        link: pathTo(R.habits, { filter: "Awaiting review" }),
      });
    const claims = deliveriesFor(data, me);
    for (const claim of claims.slice(0, 3)) {
      const reward = data.rewards.find((r) => r.id === claim.reward_id);
      const done = claim.status === "done";
      const asked = claim.status === "requested";
      out.push({
        key: "deliver:" + claim.id,
        group: "today",
        icon: "Gift",
        title:
          (asked ? "Approve “" : done ? "Your feedback: “" : "Deliver “") +
          (reward?.title ?? "her reward") +
          "”" +
          (asked ? "?" : ""),
        details: asked
          ? c.hers + " asked for it. Say yes and her points pay for it, or decline."
          : done
            ? c.hers + " marked it done. Leave your feedback and mark it complete."
            : c.hers + " earned this. Deliver it and mark it delivered.",
        auto: "deliver",
        link: R.rewards,
      });
    }
    const dueToday = data.occurrences.filter(
      (o) =>
        activeHabits.has(o.habit_id) &&
        o.assigned_to !== me &&
        !o.completed_at &&
        isToday(o.due_at),
    );
    if (!dueToday.length)
      out.push({
        key: "set-task",
        group: "today",
        icon: "ListPlus",
        title: "Set a Good Girl task for " + c.hers,
        details: "Nothing is due for her today yet.",
        time: "09:00",
        link: pathTo(R.editor, { kind: "habit" }),
      });
  }

  const perms = permissionTodo(data.notes, me, husband);
  if (perms)
    out.push({
      key: "permission",
      group: "today",
      icon: "HandHeart",
      title: "Answer " + partner + "’s permission request",
      details:
        perms === 1 ? "One request is waiting on you." : perms + " requests are waiting on you.",
      auto: "permission",
      link: R.alerts,
    });

  for (const n of data.notes) {
    if (n.author_id === me || !within(n.created_at, 36)) continue;
    if (!isStructuredNote(n.body)) {
      out.push({
        key: "note:" + n.id,
        group: "today",
        icon: "NotebookPen",
        title: "Reply to " + partner + "’s love note",
        details: "“" + (n.title || "A note for you") + "” — write one back.",
        auto: "note-reply",
        link: R.notes,
      });
      continue;
    }
    const alert = alertData(n.body);
    if (alert) {
      const label = ALERT_OPTIONS.find((a) => a.key === alert.event)?.label ?? "an alert";
      out.push({
        key: "alert:" + n.id,
        group: "today",
        icon: "BellRing",
        title: "Respond to “" + label + "”",
        details:
          (alert.message?.trim() ? "“" + alert.message.trim() + "” — " : "") +
          partner +
          " sent this. Answer with a love note or a Notify.",
        auto: "alert-reply",
        link: R.alerts,
      });
    }
  }

  // Updates and permission asks are answered in Notify partner, not the inbox.
  const unread = data.unread.filter((n) => n.user_id === me && !isThreadNotice(n)).length;
  if (unread)
    out.push({
      key: "inbox",
      group: "today",
      icon: "Inbox",
      title: "Clear your inbox",
      details: unread + " unread " + (unread === 1 ? "update" : "updates") + ".",
      auto: "inbox",
      link: R.notifications,
    });

  if (!myCalendarToday(data, me))
    out.push({
      key: "calendar",
      group: "today",
      icon: "CalendarHeart",
      title: "Log today in our calendar",
      details: "Stress, feeling loved, and anything that happened between us.",
      time: "21:00",
      auto: "calendar",
      link: pathTo(R.history, { section: "calendar", add: "today" }),
    });

  const partnerId = c.partnerId;
  const mineCal = recentCalendar(data, me, 6);
  const theirs = partnerId ? recentCalendar(data, partnerId, 6) : undefined;
  const flowing = (p: string | undefined) =>
    !!p && /started|flow|spotting/i.test(p) && !/ended|no period/i.test(p);
  if (!husband && flowing(mineCal?.period))
    out.push({
      key: "period-mine",
      group: "today",
      icon: "Droplets",
      title: "Note today’s flow",
      details: "Your period was logged on " + mineCal?.date + ". Add today in the calendar.",
      auto: "calendar",
      link: pathTo(R.history, { section: "calendar", add: "today" }),
    });
  if (husband && flowing(theirs?.period))
    out.push({
      key: "period-theirs",
      group: "today",
      icon: "HeartHandshake",
      title: "Extra care for " + c.hers + " today",
      details: "Her period is logged. Ask what would help — warmth, food, a cuddle.",
    });
  if (theirs?.stress != null && theirs.stress >= 7)
    out.push({
      key: "stress",
      group: "today",
      icon: "HeartPulse",
      title: "Check on " + partner,
      details: partner + " logged stress at " + theirs.stress + "/10. Ask how they’re doing.",
      link: R.partnerNow,
    });
  if (theirs?.loved != null && theirs.loved <= 4)
    out.push({
      key: "loved",
      group: "today",
      icon: "Heart",
      title: "Make " + partner + " feel loved",
      details: "They logged feeling loved at " + theirs.loved + "/10. Something small counts.",
    });

  const idea = (
    key: string,
    icon: IconName,
    title: string,
    details: string,
    time?: string,
    link?: string,
  ) => out.push({ key: "idea:" + key, group: "idea", icon, title, details, time, link });
  idea(
    "loved-today",
    "Heart",
    "Tell " + partner + " one thing you loved today",
    "Say it, write it, or send it.",
    "20:00",
    R.notes,
  );
  idea(
    "flirt",
    "MessageCircleHeart",
    "Send something flirty at lunch",
    "A whisper to get them thinking about tonight.",
    "12:30",
    pathTo(R.alerts, { compose: "1" }),
  );
  idea(
    "check-in",
    "HeartPulse",
    "Check in: how are we feeling?",
    "Update your mood and read theirs.",
    "18:00",
    R.partnerNow,
  );
  if (husband) {
    idea(
      "praise",
      "Crown",
      "Praise your " + c.hers + " for one thing",
      "Be specific — she’ll remember it.",
      "19:00",
    );
    idea(
      "tomorrow",
      "ListPlus",
      "Set tomorrow’s Good Girl task",
      "Give her something to look forward to.",
      "21:00",
      pathTo(R.editor, { kind: "habit" }),
    );
  } else {
    idea(
      "greet",
      "DoorOpen",
      "Greet " + c.his + " at the door",
      "However he likes to be welcomed home.",
      "17:30",
    );
    idea(
      "thank",
      "HandHeart",
      "Thank " + c.his + " for something today",
      "Out loud, or in a love note.",
      "21:30",
    );
  }
  idea("water", "GlassWater", "Water & vitamins", "Look after yourself first.", "09:00");
  idea("date", "Wine", "Plan our next date night", "Pick a night and one thing to try.");
  idea(
    "bedtime",
    "MoonStar",
    "Bedtime cuddle, phones away",
    "Ten minutes, just the two of you.",
    "22:30",
  );
  return out;
}

/** Note lines for the Details drop-down: today's prompt details first, then general ones. */
export const DETAIL_IDEAS = [
  "Do it before bed.",
  "Send a photo when it’s done.",
  "Ask how it made them feel.",
  "Log it in the calendar afterwards.",
  "Tell them you did it — don’t wait to be asked.",
  "No phones while we do this.",
];

/**
 * She has answered this demand: Done As I Was Told (it carries `completed_at`) or Not Completed
 * (no `completed_at`, but no longer open). Either way it was sent to him.
 */
const reported = (o: { completed_at: string | null; state?: string | null }) =>
  !!o.completed_at || (!!o.state && o.state !== "open");

/** Did the user log the linked thing today? Makes a reminder tick itself. */
export function autoDone(auto: string | undefined, c: ReminderCtx) {
  if (!auto) return false;
  const { data, me } = c;
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const linked = LINKED_TASKS.find((t) => t.key === auto);
  if (linked) return linked.done(c, endOfToday);
  if (auto === "calendar") return myCalendarToday(data, me);
  if (auto.startsWith("habit:")) {
    const id = auto.slice(6);
    const open = data.occurrences.filter(
      (o) => o.habit_id === id && new Date(o.due_at) <= endOfToday,
    );
    // Everything due so far is answered, and one of them was answered (or due) today.
    return (
      open.every(reported) && open.some((o) => isToday(o.completed_at ?? o.due_at))
    );
  }
  if (auto.startsWith("penance:"))
    return data.completions.some((x) => x.punishment_id === auto.slice(8));
  if (auto === "reviews") return !reviewsFor(data, me).length;
  if (auto === "deliver") return !deliveriesFor(data, me).length;
  if (auto === "inbox") return !data.unread.some((n) => n.user_id === me);
  if (auto === "permission") return permissionTodo(data.notes, me, c.husband) === 0;
  if (auto === "note-reply" || auto === "alert-reply")
    return data.notes.some(
      (n) =>
        n.author_id === me &&
        isToday(n.created_at) &&
        (!isStructuredNote(n.body) || (auto === "alert-reply" && !!alertData(n.body))),
    );
  return false;
}

// ---------------------------------------------------------------------------------------------
// Linked tasks: a fixed menu of reminders tied to exact features. They turn green on their own once
// that feature is used today; if one doesn't, she can claim it by hand ("I did it", two taps).

export type LinkedTask = {
  key: string;
  icon: IconName;
  /** Default reminder text; `who` is the partner's title or name. */
  title: (c: ReminderCtx) => string;
  details: string;
  link: string;
  group: "Daily" | "For him" | "Us";
  /** Who can be given this task (default both). */
  roles?: ("wife" | "husband")[];
  done: (c: ReminderCtx, endOfToday: Date) => boolean;
};
const mineToday = (c: ReminderCtx, test: (n: Note) => boolean) =>
  c.data.notes.some((n) => n.author_id === c.me && isToday(n.created_at) && test(n));
const noteOfType = (type: string) => (n: Note) => noteJsonType(n.body) === type;
function noteJsonType(body: string) {
  if (!body || body[0] !== "{") return null;
  try {
    const x = JSON.parse(body) as { type?: unknown };
    return typeof x?.type === "string" ? x.type : null;
  } catch {
    return null;
  }
}
export const LINKED_TASKS: LinkedTask[] = [
  {
    key: "task:good-girl",
    icon: "Sparkles",
    title: () => "Finish today’s Good Girl tasks",
    details: "Turns green when every Good Girl task due today is sent for review.",
    link: pathTo(R.habits, { filter: "Today" }),
    group: "For him",
    roles: ["wife"],
    done: (c, end) => {
      const active = new Set(c.data.habits.filter((h) => h.active).map((h) => h.id));
      return !c.data.occurrences.some(
        (o) =>
          active.has(o.habit_id) &&
          (!o.assigned_to || o.assigned_to === c.me) &&
          !reported(o) &&
          new Date(o.due_at) <= end,
      );
    },
  },
  {
    key: "task:penance",
    icon: "Gavel",
    title: () => "Serve my penance",
    details: "Turns green when no penance set for you is left unpaid.",
    link: R.punishments,
    group: "For him",
    roles: ["wife"],
    done: (c) =>
      !c.data.punishments.some(
        (p) =>
          p.active &&
          p.assigned_to === c.me &&
          !c.data.completions.some((x) => x.punishment_id === p.id),
      ),
  },
  {
    key: "task:permission",
    icon: "HandHeart",
    title: (c) => "Ask " + (c.husband ? c.hers : c.his) + "’s permission",
    details: "Turns green when you send a permission request today.",
    link: R.permission,
    group: "For him",
    done: (c) => mineToday(c, noteOfType("permission-request")),
  },
  {
    key: "task:check-in",
    icon: "HeartPulse",
    title: () => "Check in with my mood",
    details: "Turns green when you share your check-in today.",
    link: R.partnerNow,
    group: "Daily",
    done: (c) => !!c.signals?.checkIn && isToday(c.signals.checkIn),
  },
  {
    key: "task:calendar",
    icon: "CalendarHeart",
    title: () => "Log today in our calendar",
    details: "Turns green when today has your calendar entry.",
    link: pathTo(R.history, { section: "calendar", add: "today" }),
    group: "Daily",
    done: (c) => myCalendarToday(c.data, c.me),
  },
  {
    key: "task:love-note",
    icon: "NotebookPen",
    title: (c) => "Write " + (c.husband ? c.hers : c.his) + " a love note",
    details: "Turns green when you write a love note today.",
    link: R.notes,
    group: "Us",
    done: (c) => mineToday(c, (n) => !isStructuredNote(n.body)),
  },
  {
    key: "task:notify",
    icon: "Send",
    title: (c) => "Notify " + (c.husband ? c.hers : c.his),
    details: "Turns green when you send a Notify today.",
    link: pathTo(R.alerts, { compose: "1" }),
    group: "Us",
    done: (c) => mineToday(c, (n) => !!alertData(n.body)),
  },
  {
    key: "task:experience",
    icon: "BookHeart",
    title: () => "Add to our experiences",
    details: "Turns green when you add an experience today.",
    link: pathTo(R.history, { section: "experiences", add: "1" }),
    group: "Us",
    done: (c) => mineToday(c, noteOfType("experience")),
  },
  {
    key: "task:fantasy",
    icon: "Feather",
    title: () => "Write a fantasy",
    details: "Turns green when you add to the fantasy journal today.",
    link: pathTo(R.history, { section: "fantasies" }),
    group: "Us",
    done: (c) =>
      c.data.activity.some(
        (a) => a.actor_id === c.me && a.event_type.startsWith("journal_") && isToday(a.created_at),
      ),
  },
  {
    key: "task:live",
    icon: "Radio",
    title: (c) => "Go live with " + (c.husband ? c.hers : c.his),
    details: "Turns green once a Live session starts today.",
    link: R.live,
    group: "Us",
    done: (c) => !!c.signals?.live && isToday(c.signals.live),
  },
  {
    key: "task:inbox",
    icon: "Inbox",
    title: () => "Clear my inbox",
    details: "Turns green when nothing in your inbox is unread.",
    link: R.notifications,
    group: "Daily",
    done: (c) => !c.data.unread.some((n) => n.user_id === c.me && !isThreadNotice(n)),
  },
  {
    key: "task:reward",
    icon: "Gift",
    title: () => "Claim a reward",
    details: "Turns green when you claim a reward today.",
    link: R.rewards,
    group: "Daily",
    roles: ["wife"],
    done: (c) => c.data.claims.some((x) => x.claimed_by === c.me && isToday(x.claimed_at)),
  },
  {
    key: "task:review",
    icon: "ClipboardCheck",
    title: (c) => "Review " + c.hers + "’s Good Girl tasks",
    details: "Turns green when nothing she sent is waiting for your review.",
    link: pathTo(R.habits, { filter: "Awaiting review" }),
    group: "For him",
    roles: ["husband"],
    done: (c) => !reviewsFor(c.data, c.me).length,
  },
  {
    key: "task:deliver",
    icon: "Gift",
    title: (c) => "Deliver " + c.hers + "’s rewards",
    details: "Turns green when none of her rewards is waiting on you.",
    link: R.rewards,
    group: "For him",
    roles: ["husband"],
    done: (c) => !deliveriesFor(c.data, c.me).length,
  },
  {
    key: "task:set-task",
    icon: "ListPlus",
    title: (c) => "Give " + c.hers + " a Good Girl task",
    details: "Turns green when you create a Good Girl task today.",
    link: pathTo(R.editor, { kind: "habit" }),
    group: "For him",
    roles: ["husband"],
    done: (c) =>
      c.data.activity.some(
        (a) => a.actor_id === c.me && a.event_type === "habit_created" && isToday(a.created_at),
      ),
  },
];
/** The menu for one role (a task without `roles` suits both). */
export const tasksFor = (role: "wife" | "husband") =>
  LINKED_TASKS.filter((t) => !t.roles || t.roles.includes(role));
export const linkedTask = (auto: string | undefined) =>
  auto ? LINKED_TASKS.find((t) => t.key === auto) : undefined;
/** Any reminder tied to the app (menu task or a prompt) completes itself; no hand ticks. */
export const isLinked = (auto: string | undefined) => !!auto;

/** The data sets a self-ticking reminder or task needs to judge itself (records are always read). */
export function autoSets(auto: string | undefined): SetName[] {
  if (!auto) return [];
  if (auto.startsWith("habit:")) return ["tasks"];
  if (auto.startsWith("penance:")) return ["penance"];
  switch (auto) {
    case "task:good-girl":
    case "task:review":
    case "reviews":
      return ["tasks"];
    case "task:penance":
      return ["penance"];
    case "task:reward":
    case "task:deliver":
    case "deliver":
      return ["rewards"];
    case "task:inbox":
    case "inbox":
      return ["unread"];
    case "task:fantasy":
    case "task:set-task":
      return ["activity"];
    case "task:check-in":
    case "task:live":
      return ["signals"];
    default:
      return [];
  }
}
const uniqSets = (sets: SetName[]) => [...new Set(sets)].sort() as SetName[];

export type TodayItem = ReminderRow & { checked: boolean; auto: boolean; standing: Standing };

/** Today's items for one author: ticked or auto-done, time-ordered (any-time last). */
export function todayList(
  rows: ReminderRow[],
  c: ReminderCtx,
  author: string | undefined,
  approvals: ApprovalRow[] = [],
  wifeId?: string,
): TodayItem[] {
  const today = dayKey(new Date());
  return (
    rows
      .filter((r) => r.note.author_id === author && scheduledOn(r.data, today))
      .map((r) => {
        const standing = standingOf(r, approvals, wifeId);
        const ticked = doneOn(r, today);
        // Her reminders only count once He has approved them.
        const counts = standing.state === "own" || standing.state === "approved";
        const auto = counts && !ticked && author === c.me && autoDone(r.data.auto, c);
        return { ...r, checked: ticked || auto, auto, standing };
      })
      // Still-red first, then by time (any-time last).
      .sort(
        (a, b) =>
          Number(a.checked) - Number(b.checked) ||
          (a.data.time || "99").localeCompare(b.data.time || "99"),
      )
  );
}

export type ReminderDraft = Pick<DailyReminder, "title" | "details" | "time" | "repeat"> & {
  auto?: string;
  link?: string;
};

/**
 * Both partners' reminders, plus the data their self-ticking rules need. `extra` adds the sets the
 * caller shows itself (the Lair's "paid today" needs the ledger; the Reminders screen's ideas read
 * everything).
 */
export function useReminders(extra: SetName[] = []) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const rec = useData("records");
  const me = bm.session?.user.id;
  // Every stored reminder, and the list everyone sees (younger duplicates folded away).
  const allRows = useMemo(() => notesOfType(rec.notes, "daily-reminder", parseReminder), [rec.notes]);
  // Duplicate overlap depends on the local calendar day; recompute at the next rendered day boundary.
  const today = dayKey(new Date());
  const rows = useMemo(() => mergeTwins(allRows), [allRows, today]);
  // Locked reminders pay Pet Tokens, so payouts come from that ledger too.
  const more = useData(
    ...uniqSets([
      ...extra,
      ...(extra.includes("ledger") ? (["tokens"] as SetName[]) : []),
      ...allRows.filter((r) => r.data.status === "active").flatMap((r) => autoSets(r.data.auto)),
    ]),
  );
  const data = snapshotOf(rec, more);
  const partnerId = bm.relationship?.members.find((m) => m.user_id !== me)?.user_id;
  const husbandId = bm.relationship?.members.find((m) => m.role === "husband")?.user_id;
  const wifeId = bm.relationship?.members.find((m) => m.role === "wife")?.user_id;
  // Only His approvals count; newest first, so the first match is the current decision.
  const approvals = useMemo(() => notesOfType(rec.notes, "reminder-approval", parseApproval).filter(
    (a) => !!husbandId && a.note.author_id === husbandId,
  ), [rec.notes, husbandId]);
  const standing = (row: ReminderRow) => standingOf(row, approvals, wifeId);
  const ctx: ReminderCtx = {
    signals: data.signals,
    data,
    me,
    partnerId,
    husband: bm.relationship?.role === "husband",
    partner: partnerId ? memberName(bm.relationship, partnerId) : "your partner",
    his: husbandTitle(bm.relationship),
    hers: wifeTitle(bm.relationship),
  };

  // A reminder write changes records, approvals, notifications and potentially payouts.
  // Do not reload identity or unrelated screen collections after every tap.
  const refreshReminderData = () => invalidate(
    "records", "needs", "ledger", "tokens", "balances", "pet",
    "activity", "notifications", "unread", "rewardStatus",
  );

  /** Nothing is written from a half-read list (a decision or tick could duplicate or undo one). */
  function ensureLoaded() {
    if (!rec.ready) throw new Error("One moment — your reminders are still loading.");
  }

  async function save(id: string | null, draft: ReminderDraft) {
    const rid = bm.relationship?.relationship_id;
    if (!rid || !me) throw new Error("Sign in again to save reminders.");
    ensureLoaded();
    const title = draft.title.replace(/\s+/g, " ").trim();
    if (!title) throw new Error("Write what you want to be reminded of.");
    if (title.length > REMINDER_TITLE_MAX)
      throw new Error("Keep it under " + REMINDER_TITLE_MAX + " characters.");
    if (draft.details.trim().length > REMINDER_DETAILS_MAX)
      throw new Error("Keep the details under " + REMINDER_DETAILS_MAX + " characters.");
    const time = draft.time.trim();
    if (time && !validTime(time)) throw new Error("Use a time like 21:30, or pick one above.");
    const before = id ? rows.find((r) => r.note.id === id) : undefined;
    if (id && before?.note.author_id !== me)
      throw new Error("You can only edit your own reminders.");
    if (before && standing(before).state === "approved")
      throw new Error(ctx.his + " has locked this one. Ask him to unlock it first.");
    const data: DailyReminder = {
      type: "daily-reminder",
      version: 1,
      title,
      details: draft.details.trim(),
      time,
      repeat: draft.repeat,
      date: before && draft.repeat !== "once" ? before.data.date : dayKey(new Date()),
      status: "active",
      done: before?.data.done ?? [],
      auto: draft.auto,
      link: draft.link,
      rev: (before?.data.rev ?? 0) + 1,
    };
    // Editing the shown copy of a duplicate pair retires the hidden younger twin first (it would
    // otherwise block this save with the backend's "You already have…" refusal). Only the author
    // gets here; a locked twin can't be archived, so it just stays hidden.
    if (before?.twins?.length) await retireTwins(before);
    const noteId = id ?? randomUUID();
    if (id) await updateNote(id, "Daily reminder", data);
    else await insertNote(rid, me, noteId, "Daily reminder", data);
    await refreshReminderData();
  }

  /** Archive the hidden younger duplicates of one of my reminders (best effort, never throws). */
  async function retireTwins(row: ReminderRow) {
    for (const twin of row.twins ?? []) {
      if (twin.note.author_id !== me || standing(twin).state === "approved") continue;
      try {
        await updateNote(twin.note.id, "Daily reminder", { ...twin.data, status: "archived" });
      } catch {
        // Locked or refused: leave it hidden.
      }
    }
  }

  /** Husband only: approve (locks it, sets points), decline with a note, or unlock. */
  async function decide(row: ReminderRow, status: ApprovalStatus, points: number, note: string) {
    const rid = bm.relationship?.relationship_id;
    if (!rid || !me || me !== husbandId) throw new Error("Only " + ctx.his + " can decide this.");
    ensureLoaded();
    if (status === "approved" && (!Number.isFinite(points) || points < 0 || points > POINTS_MAX))
      throw new Error("Pick between 0 and " + POINTS_MAX + " points.");
    if (status === "declined" && !note.trim()) throw new Error("Tell her why, so she can fix it.");
    const existing = approvals.find((a) => a.data.reminder_id === row.note.id);
    const keepDay =
      existing?.data.status === "approved" && existing.data.rev === row.data.rev
        ? existing.data.approved_on
        : "";
    const data: ReminderApproval = {
      type: "reminder-approval",
      version: 1,
      reminder_id: row.note.id,
      rev: row.data.rev,
      status,
      points: Math.trunc(points),
      // His value is paid in Pet Tokens.
      tokens: Math.trunc(points),
      note: note.trim().slice(0, 300),
      approved_on: status === "approved" ? keepDay || dayKey(new Date()) : "",
    };
    const noteId = existing?.note.id ?? randomUUID();
    if (existing) await updateNote(existing.note.id, "Reminder decision", data);
    else await insertNote(rid, me, noteId, "Reminder decision", data);
    await refreshReminderData();
  }

  /**
   * Tick or untick today. A linked reminder ticks itself; `claim` lets her tick it by hand when it
   * didn't (it counts and pays like any other tick).
   */
  async function toggle(row: ReminderRow, on: boolean, claim = false) {
    ensureLoaded();
    const today = dayKey(new Date());
    const st = standing(row).state;
    if (st !== "own" && st !== "approved")
      throw new Error("Wait for " + ctx.his + " to approve this one first.");
    // A locked reminder stays done once ticked (its points are his to give, not to take back).
    if (!on && st === "approved") throw new Error("Done is done — this one is locked for today.");
    if (on && row.data.auto && !claim)
      throw new Error("This one turns green by itself when you do it in the app.");
    const done = row.data.done.filter((d) => d !== today);
    if (on) done.push(today);
    await updateNote(row.note.id, "Daily reminder", { ...row.data, done: done.slice(-60) });
    // Unticking also clears today's tick on a hidden twin (where allowed), or it would stay green.
    if (!on)
      for (const twin of row.twins ?? []) {
        if (!twin.data.done.includes(today) || standing(twin).state === "approved") continue;
        try {
          await updateNote(twin.note.id, "Daily reminder", {
            ...twin.data,
            done: twin.data.done.filter((d) => d !== today),
          });
        } catch {
          // Leave it.
        }
      }
    await refreshReminderData();
  }

  async function archive(row: ReminderRow) {
    ensureLoaded();
    if (standing(row).state === "approved")
      throw new Error(ctx.his + " has locked this one. Ask him to unlock it first.");
    await updateNote(row.note.id, "Daily reminder", { ...row.data, status: "archived" });
    // Removing the shown copy removes its hidden duplicates too, so they don't pop back up.
    await retireTwins(row);
    await refreshReminderData();
  }

  return {
    rows,
    allRows,
    ctx,
    me,
    partnerId,
    husbandId,
    wifeId,
    approvals,
    standing,
    ledger: data.ledger as LedgerRow[],
    /** Every payout line (points and Pet Tokens) — for `awarded`. */
    payouts: [...data.ledger, ...data.tokens] as { idempotency_key: string }[],
    save,
    decide,
    toggle,
    archive,
    /** Reminders and everything their rules (and `extra`) need have arrived. */
    loaded: rec.ready && more.ready,
    error: rec.error || more.error,
    retry: async () => {
      await Promise.all([rec.retry(), more.retry()]);
    },
  };
}

/** A stored link as a navigation target; anything that isn't a known screen opens the Lair. */
export const linkHref = (link: string): Href => (isAppLink(link) ? (link as Href) : R.home);

/**
 * Her device: store the tick for approved reminders that completed themselves (logged in the app). The
 * backend then awards the points straight away; nothing is written from His device.
 */
export async function keepReminders(args: {
  role: "husband" | "wife" | undefined;
  rid: string | undefined;
  rows: ReminderRow[];
  approvals: ApprovalRow[];
  wifeId: string | undefined;
  ctx: ReminderCtx;
  busy: Set<string>;
}) {
  const { role, rid, rows, approvals, wifeId, ctx, busy } = args;
  if (!rid || !wifeId) return false;
  let changed = false;
  for (const row of rows) {
    if (row.note.author_id !== wifeId) continue;
    const st = standingOf(row, approvals, wifeId);
    if (st.state !== "approved") continue;
    if (role === "wife" && ctx.me === wifeId) {
      const today = dayKey(new Date());
      const key = "tick:" + row.note.id + ":" + today;
      if (
        scheduledOn(row.data, today) &&
        !row.data.done.includes(today) &&
        !busy.has(key) &&
        autoDone(row.data.auto, ctx)
      ) {
        busy.add(key);
        try {
          await updateNote(row.note.id, "Daily reminder", {
            ...row.data,
            done: [...row.data.done, today].slice(-60),
          });
          changed = true;
        } catch {
          busy.delete(key);
        }
      }
    }
  }
  return changed;
}
