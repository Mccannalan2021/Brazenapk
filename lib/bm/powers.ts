import { randomUUID } from "expo-crypto";
import type { TablesInsert, TablesUpdate } from "../bm-database";
import { assertResult, supabase } from "./client";
import { useBM } from "./provider";
import { type SetName, type Snapshot, useData, useInvalidate } from "./data";
import { patchDesireAnswers, useDesire } from "./desire";
import { checkInKey } from "./check-in";
import { ALERT_OPTIONS, type AlertKey, dispatchAlert, saveAlert } from "./alerts";
import { type AdjustKind, adjustPoints } from "./points";
import {
  type PetitionKind,
  TIERS,
  VERDICTS,
  askPetition,
  decidePetition,
  reportDemand,
  setFocus,
} from "./demands";
import { useHouse } from "./house";
import { RULE_BODY_MAX, RULE_CATEGORY_MAX, RULE_TITLE_MAX, useHouseRules } from "./house-rules";
import { useGoodGirlLevel } from "./good-girl";
import { type ApprovalStatus, POINTS_MAX, type Repeat, useReminders } from "./reminders";
import { SPOTS, notifyPartner, permissionThreads, sendAnswer, sendRequest } from "./permission";
import { savePenanceReview, savePenanceSubmission, saveSubmission } from "./submissions";
import { completePenance } from "./proof";
import { useFavours } from "./favours";
import { savePet } from "./pet";
import { type Severity, submitBug } from "./bugs";
import { breadcrumbFor, snapshot as diagnosticsSnapshot } from "./diagnostics";
import { ROUTES, isAppLink } from "./routes";
import { markDirty } from "./records";
import { HOST_NAME } from "./host-name";
import { husbandTitle, wifeTitle } from "./titles";
import {
  type Claim,
  completeClaim,
  decideClaim,
  hasDoneStep,
  isOpenClaim,
  markClaimDone,
  redeemClaim,
} from "./reward-claims";
import {
  type Proposal,
  decideProposal,
  isOpenProposal,
  proposeReward,
  respondProposal,
} from "./reward-proposals";

/**
 * Scott's extraordinary powers. When a partner's switch is on, Scott may propose "action" edits —
 * anything that partner could do themselves in the app. His set: give, change or shelve her tasks,
 * rewards and penance, judge submissions, complete rewards with his feedback, move points and Pet
 * Tokens, decide reminders and petitions, answer permission asks, write rules and love notes, set
 * tonight's focus, her questions and her level. Hers: answer her tasks, claim rewards and mark them
 * done, pay penance, petition, her reminders, permission asks, his tasks and favours, her pet.
 * Both: alerts, love notes, reminders and bug/feature reports. Every action is a card they
 * confirm; nothing runs without a tap. Each action goes through the same client write the
 * matching screen uses, so the server's own role rules still apply.
 *
 * Developer mode (owner's decision, 2026-10-23) is always on: both partners are the app's developers,
 * so neither is limited by role here — every action is offered to both and the server refuses what
 * it keeps to one of them. The per-partner switch only decides whether Scott may act at all. Partner-facing edits (`partner_profile`, `partner_list`, `partner_setting`) go through
 * the backend's `bm_partner_patch` (task 9ed6e5a6b0); until it ships they answer with a clear error.
 *
 * Wire format (shared with the bm-host Edge Function, docs/backend/bm-host.md): an edit of kind
 * "action" with `field` = action name and `value` = a JSON object of parameters as listed in
 * `powersCatalog()`. The app re-validates every parameter before and when it runs.
 */
export type HostAction = { name: string; params: Record<string, unknown>; label: string };

/* ---------- his switch (own desire_map answers, relationship-scoped) ---------- */

const powersKey = (rid: string) => checkInKey(rid) + "/scott_powers";
/**
 * Each partner's own switch for HOW Scott interacts: off = the plain confidant, on = he may act.
 * His starts on; hers starts off, so her experience stays the normal one until she ticks it.
 * Developer mode itself (no role limits, no privacy walls) is always on once a switch is.
 */
export function parsePowers(
  answers: Record<string, string> | undefined,
  rid: string,
  role: "husband" | "wife" | undefined,
) {
  if (!rid) return false;
  const v = answers?.[powersKey(rid)];
  return role === "wife" ? v === "on" : v !== "off";
}
export async function savePowers(me: string, rid: string, on: boolean) {
  if (!me || !rid) throw new Error("Link with your partner first.");
  await patchDesireAnswers(me, { [powersKey(rid)]: on ? "on" : "off" });
}

/* ---------- parameter specs ---------- */

type Spec =
  | { t: "text"; max: number; req?: boolean; hint?: string }
  | { t: "int"; min: number; max: number; req?: boolean; hint?: string }
  | { t: "bool"; req?: boolean; hint?: string }
  | { t: "enum"; values: readonly string[]; req?: boolean; hint?: string }
  | { t: "id"; req?: boolean; hint?: string }
  | { t: "when"; req?: boolean; hint?: string }
  | { t: "list"; max: number; itemMax: number; req?: boolean; hint?: string };
type Params = Record<string, unknown>;

const FREQUENCIES = ["once", "daily", "weekdays", "weekends", "weekly", "custom"] as const;
const WHEN_RE = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})$/;

function describeSpec(s: Spec) {
  switch (s.t) {
    case "text":
      return "text ≤" + s.max;
    case "int":
      return "integer " + s.min + ".." + s.max;
    case "bool":
      return "true|false";
    case "enum":
      return s.values.join("|");
    case "id":
      return "id";
    case "when":
      return '"YYYY-MM-DD HH:MM" (his local time)';
    case "list":
      return "list of ≤" + s.max + " texts ≤" + s.itemMax;
  }
}

/** One parameter, checked against its spec. `strict` also enforces required ones (run time). */
function cleanOne(key: string, s: Spec, raw: unknown, strict: boolean): unknown {
  const missing = raw === undefined || raw === null || raw === "";
  if (missing) {
    if (strict && s.req) throw new Error("“" + key + "” is needed for that.");
    return undefined;
  }
  const bad = () => new Error("“" + key + "” isn’t valid (" + describeSpec(s) + ").");
  switch (s.t) {
    case "text": {
      const v = String(raw).trim();
      if (v.length > s.max) throw new Error("Keep “" + key + "” under " + s.max + " characters.");
      return v;
    }
    case "int": {
      const n = typeof raw === "number" ? raw : Number(String(raw).trim());
      if (!Number.isInteger(n) || n < s.min || n > s.max) throw bad();
      return n;
    }
    case "bool":
      if (typeof raw === "boolean") return raw;
      if (raw === "true" || raw === "false") return raw === "true";
      throw bad();
    case "enum": {
      const v = String(raw).trim().toLowerCase();
      if (!s.values.includes(v)) throw bad();
      return v;
    }
    case "id": {
      const v = String(raw).trim();
      if (!/^[0-9a-f-]{8,64}$/i.test(v)) throw bad();
      return v;
    }
    case "when": {
      const v = String(raw).trim();
      if (!WHEN_RE.test(v)) throw bad();
      return v;
    }
    case "list": {
      const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split("\n") : null;
      if (!list) throw bad();
      const items = list.map((x) => String(x).trim()).filter(Boolean);
      if (items.length > s.max) throw new Error("At most " + s.max + " items for “" + key + "”.");
      if (items.some((x) => x.length > s.itemMax))
        throw new Error("Keep each item of “" + key + "” under " + s.itemMax + " characters.");
      return items;
    }
  }
}
function cleanParams(specs: Record<string, Spec>, raw: Params, strict: boolean): Params {
  const out: Params = {};
  for (const [key, s] of Object.entries(specs)) {
    const v = cleanOne(key, s, raw[key], strict);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/* ---------- running actions ---------- */

type PowerSet =
  | "tasks"
  | "rewards"
  | "penance"
  | "records"
  | "petitions"
  | "flow"
  | "needs"
  | "proposals";
const POWER_SETS: PowerSet[] = [
  "tasks",
  "rewards",
  "penance",
  "records",
  "petitions",
  "flow",
  "needs",
  "proposals",
];
export type PowersCtx = {
  rid: string;
  uid: string;
  role: Role | undefined;
  wifeId: string;
  data: Pick<
    Snapshot,
    | "habits"
    | "occurrences"
    | "rewards"
    | "claims"
    | "proposals"
    | "punishments"
    | "petitions"
    | "notes"
    | "needs"
    | "flow"
  >;
  members: { user_id: string; role: string }[];
  favours: ReturnType<typeof useFavours>;
  house: ReturnType<typeof useHouse>;
  rules: ReturnType<typeof useHouseRules>;
  level: ReturnType<typeof useGoodGirlLevel>;
  reminders: ReturnType<typeof useReminders>;
  invalidate: (...sets: SetName[]) => Promise<void>;
  /** What the app calls each partner right now (for refusal messages). */
  titles: { husband: string; wife: string };
};
type Role = "husband" | "wife";
type Who = Role | "either";
type Def = {
  /** Who the server usually lets run it (both are offered it; see developer mode above). */
  who: Who;
  /** What it does, for Scott and for the card. */
  about: string;
  params: Record<string, Spec>;
  sets: SetName[];
  run: (p: Params, c: PowersCtx) => Promise<void>;
};

const str = (p: Params, k: string) => (typeof p[k] === "string" ? (p[k] as string) : undefined);
const num = (p: Params, k: string) => (typeof p[k] === "number" ? (p[k] as number) : undefined);
const bool = (p: Params, k: string) => (typeof p[k] === "boolean" ? (p[k] as boolean) : undefined);
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const tonight = () => {
  const d = new Date();
  d.setHours(23, 59, 0, 0);
  return d;
};
/** "YYYY-MM-DD HH:MM" in his local time as an ISO instant. */
function whenToIso(v: string | undefined, fallback?: () => Date) {
  if (!v) {
    if (!fallback) return undefined;
    return fallback().toISOString();
  }
  const m = WHEN_RE.exec(v)!;
  const d = new Date(m[1] + "T" + m[2] + ":00");
  if (!Number.isFinite(d.getTime())) throw new Error("That date doesn’t exist.");
  return d.toISOString();
}
const pick = <T extends { id: string }>(rows: T[], id: string | undefined, what: string) => {
  const row = rows.find((r) => r.id === id);
  if (!row)
    throw new Error("That " + what + " isn’t in the current list. Ask " + HOST_NAME + " again.");
  return row;
};

const TASK_FIELDS: Record<string, Spec> = {
  title: { t: "text", max: 120 },
  instructions: { t: "text", max: 10000, hint: "her instructions" },
  points: { t: "int", min: 0, max: 1000000 },
  frequency: { t: "enum", values: FREQUENCIES },
  interval_days: { t: "int", min: 1, max: 365, hint: "custom only" },
  due: { t: "when" },
  penance_title: { t: "text", max: 120, hint: "what she serves if she doesn’t" },
  penance_instructions: { t: "text", max: 2000 },
  penance_tier: { t: "enum", values: TIERS.map((t) => t.key) },
  deadline: { t: "bool", hint: "the deadline counts" },
};
function taskValue(p: Params): TablesUpdate<"bm_habits"> {
  const v: TablesUpdate<"bm_habits"> = {};
  if (str(p, "title") !== undefined) v.title = str(p, "title");
  if (str(p, "instructions") !== undefined) v.description = str(p, "instructions");
  if (num(p, "points") !== undefined) v.points = num(p, "points");
  if (str(p, "frequency") !== undefined) v.frequency = str(p, "frequency");
  if (num(p, "interval_days") !== undefined) v.interval_days = num(p, "interval_days");
  if (str(p, "due") !== undefined) v.due_at = whenToIso(str(p, "due"));
  if (str(p, "penance_title") !== undefined) v.penance_title = str(p, "penance_title") || null;
  if (str(p, "penance_instructions") !== undefined)
    v.penance_instructions = str(p, "penance_instructions");
  if (str(p, "penance_tier") !== undefined) v.penance_tier = str(p, "penance_tier");
  if (bool(p, "deadline") !== undefined) v.deadline_enabled = bool(p, "deadline");
  if (bool(p, "active") !== undefined) v.active = bool(p, "active");
  if (v.frequency === "custom" && !v.interval_days)
    throw new Error("A custom repeat needs interval_days.");
  return v;
}

const TASK_SETS: SetName[] = ["tasks", "needs", "activity"];
const REWARD_SETS: SetName[] = ["rewards", "rewardStatus", "needs", "activity"];
const PENANCE_SETS: SetName[] = ["penance", "needs", "activity"];
const POINT_SETS: SetName[] = ["ledger", "balances", "activity"];
const RECORD_SETS: SetName[] = ["records", "needs"];

export const ACTIONS: Record<string, Def> = {
  task_create: {
    who: "husband",
    about:
      "give her a new Good Girl demand (kind demand: penance attached, Good Girl tab) or a little task (kind task: no penance, Tasks tab); both pay points once he approves",
    params: {
      kind: { t: "enum", values: ["demand", "task"], hint: "default demand" },
      ...TASK_FIELDS,
      title: { ...TASK_FIELDS.title, req: true },
      penance_title: {
        ...TASK_FIELDS.penance_title,
        hint: "required for a demand; never for a task",
      },
      due: { ...TASK_FIELDS.due, hint: "defaults to tonight 23:59" },
    },
    sets: TASK_SETS,
    run: async (p, c) => {
      const v = taskValue(p);
      const little = str(p, "kind") === "task";
      if (!little && !v.penance_title)
        throw new Error("A demand needs its penance_title (or make it a little task: kind task).");
      const row: TablesInsert<"bm_habits"> = {
        relationship_id: c.rid,
        created_by: c.uid,
        title: v.title!,
        description: v.description ?? "",
        active: true,
        assigned_to: c.wifeId || null,
        due_at: v.due_at ?? whenToIso(undefined, tonight)!,
        frequency: v.frequency ?? "once",
        interval_days: v.frequency === "custom" ? (v.interval_days ?? null) : null,
        points: v.points ?? c.house.house.economy.basePoints,
        reminder_minutes: null,
        timezone: tz(),
        penance_title: little ? null : (v.penance_title ?? null),
        penance_instructions: little ? "" : (v.penance_instructions ?? ""),
        penance_tier: little ? null : (v.penance_tier ?? "light"),
        deadline_enabled: v.deadline_enabled ?? true,
      };
      assertResult(await supabase.from("bm_habits").insert(row).select("id").single());
    },
  },
  task_update: {
    who: "husband",
    about: "change one of her Good Girl tasks (only the fields given)",
    params: { id: { t: "id", req: true }, ...TASK_FIELDS, active: { t: "bool" } },
    sets: TASK_SETS,
    run: async (p, c) => {
      const task = pick(c.data.habits, str(p, "id"), "task");
      const v = taskValue(p);
      if (!Object.keys(v).length) throw new Error("Nothing to change on “" + task.title + "”.");
      assertResult(
        await supabase.from("bm_habits").update(v).eq("id", task.id).select("id").single(),
      );
    },
  },
  task_archive: {
    who: "husband",
    about: "shelve one of her Good Girl tasks (history and points stay)",
    params: { id: { t: "id", req: true } },
    sets: TASK_SETS,
    run: async (p, c) => {
      const task = pick(c.data.habits, str(p, "id"), "task");
      assertResult(
        await supabase
          .from("bm_habits")
          .update({ active: false })
          .eq("id", task.id)
          .select("id")
          .single(),
      );
    },
  },
  task_review: {
    who: "either",
    about: "judge a task she sent in (needs type task_submission → occurrence_id)",
    params: {
      occurrence_id: { t: "id", req: true },
      approve: { t: "bool", req: true },
      feedback: { t: "text", max: 2000, hint: "required when sending it back" },
    },
    sets: [...TASK_SETS, ...POINT_SETS],
    run: async (p) => {
      const approve = bool(p, "approve")!;
      const feedback = str(p, "feedback") ?? "";
      if (!approve && !feedback) throw new Error("Tell her what to fix before sending it back.");
      const r = await supabase.rpc("bm_task_review", {
        occurrence_id: str(p, "occurrence_id")!,
        approve,
        feedback,
      });
      if (r.error) throw new Error(r.error.message);
    },
  },
  reward_create: {
    who: "husband",
    about: "offer her a new reward",
    params: {
      title: { t: "text", max: 120, req: true },
      description: { t: "text", max: 2000 },
      cost: { t: "int", min: 1, max: 1000000, req: true },
      stream: { t: "enum", values: ["life", "pet"], hint: "pet = paid in Pet Tokens" },
      availability_limit: { t: "int", min: 1, max: 1000 },
    },
    sets: REWARD_SETS,
    run: async (p, c) => {
      const stream = str(p, "stream") ?? "life";
      const row: TablesInsert<"bm_rewards"> = {
        relationship_id: c.rid,
        created_by: c.uid,
        title: str(p, "title")!,
        description: str(p, "description") ?? "",
        active: true,
        assigned_to: c.wifeId || null,
        cost: num(p, "cost")!,
        availability_limit: num(p, "availability_limit") ?? null,
        stream,
        currency: stream === "pet" ? "tokens" : "points",
      };
      assertResult(await supabase.from("bm_rewards").insert(row).select("id").single());
    },
  },
  reward_update: {
    who: "husband",
    about: "change one of her rewards (price, wording, limit, lock, active)",
    params: {
      id: { t: "id", req: true },
      title: { t: "text", max: 120 },
      description: { t: "text", max: 2000 },
      cost: { t: "int", min: 1, max: 1000000 },
      availability_limit: { t: "int", min: 1, max: 1000 },
      locked: { t: "bool" },
      active: { t: "bool" },
    },
    sets: REWARD_SETS,
    run: async (p, c) => {
      const reward = pick(c.data.rewards, str(p, "id"), "reward");
      const v: TablesUpdate<"bm_rewards"> = {};
      if (str(p, "title") !== undefined) v.title = str(p, "title");
      if (str(p, "description") !== undefined) v.description = str(p, "description");
      if (num(p, "cost") !== undefined) v.cost = num(p, "cost");
      if (num(p, "availability_limit") !== undefined)
        v.availability_limit = num(p, "availability_limit");
      if (bool(p, "locked") !== undefined) v.locked = bool(p, "locked");
      if (bool(p, "active") !== undefined) v.active = bool(p, "active");
      if (!Object.keys(v).length) throw new Error("Nothing to change on “" + reward.title + "”.");
      assertResult(
        await supabase.from("bm_rewards").update(v).eq("id", reward.id).select("id").single(),
      );
    },
  },
  reward_archive: {
    who: "husband",
    about: "take one of her rewards off the shelf",
    params: { id: { t: "id", req: true } },
    sets: REWARD_SETS,
    run: async (p, c) => {
      const reward = pick(c.data.rewards, str(p, "id"), "reward");
      assertResult(
        await supabase
          .from("bm_rewards")
          .update({ active: false })
          .eq("id", reward.id)
          .select("id")
          .single(),
      );
    },
  },
  reward_propose: {
    who: "either",
    about:
      "request a NEW reward for this partner from the other (name, price, details, note); once the partner approves it, it becomes a normal reward to claim",
    params: {
      title: { t: "text", max: 160, req: true },
      cost: { t: "int", min: 1, max: 1000000, req: true },
      description: { t: "text", max: 2000 },
      note: { t: "text", max: 2000 },
      currency: { t: "enum", values: ["points", "tokens"], hint: "tokens only for her" },
    },
    sets: ["proposals", "needs"],
    run: async (p) => {
      await proposeReward({
        requestId: randomUUID(),
        title: str(p, "title")!,
        cost: num(p, "cost")!,
        description: str(p, "description") ?? "",
        note: str(p, "note") ?? "",
        currency: str(p, "currency") === "tokens" ? "tokens" : "points",
      });
    },
  },
  reward_proposal_decide: {
    who: "either",
    about:
      "approve (it becomes a reward), decline, or change (name/price/details, sent back to the asker) a new-reward request (needs type reward_proposal at stage pending → proposal_id)",
    params: {
      proposal_id: { t: "id", req: true },
      action: { t: "enum", values: ["approve", "decline", "modify"], req: true },
      note: { t: "text", max: 2000 },
      title: { t: "text", max: 160 },
      cost: { t: "int", min: 1, max: 1000000 },
      description: { t: "text", max: 2000 },
    },
    sets: ["proposals", "needs", ...REWARD_SETS],
    run: async (p, c) => {
      const item = pick(c.data.proposals as Proposal[], str(p, "proposal_id"), "request");
      await decideProposal(
        item.id,
        str(p, "action") as "approve" | "decline" | "modify",
        str(p, "note") ?? "",
        {
          title: str(p, "title"),
          cost: num(p, "cost"),
          description: str(p, "description"),
        },
      );
    },
  },
  reward_proposal_respond: {
    who: "either",
    about:
      "the asker accepts a changed new-reward request (it becomes a reward) or withdraws / turns it down (needs type reward_proposal at stage countered, or their own pending request → proposal_id)",
    params: { proposal_id: { t: "id", req: true }, accept: { t: "bool", req: true } },
    sets: ["proposals", "needs", ...REWARD_SETS],
    run: async (p, c) => {
      const item = pick(c.data.proposals as Proposal[], str(p, "proposal_id"), "request");
      await respondProposal(item.id, bool(p, "accept") === true);
    },
  },
  reward_decide: {
    who: "either",
    about:
      "approve (the points come off then) or decline a reward the partner asked for (needs type reward_claim with stage requested → claim_id)",
    params: {
      claim_id: { t: "id", req: true },
      approve: { t: "bool", req: true },
      note: { t: "text", max: 2000 },
    },
    sets: [...REWARD_SETS, ...POINT_SETS],
    run: async (p, c) => {
      const claim = pick(c.data.claims as Claim[], str(p, "claim_id"), "claim");
      await decideClaim(claim.id, bool(p, "approve") === true, str(p, "note") ?? "");
    },
  },
  reward_redeem: {
    who: "either",
    about:
      "redeem a reward this partner claimed that's pending completion: send the partner how, when and where they want it (sending again replaces the instructions) (open_claims, stage claimed → claim_id)",
    params: {
      claim_id: { t: "id", req: true },
      instructions: { t: "text", max: 2000, req: true },
    },
    sets: REWARD_SETS,
    run: async (p, c) => {
      const claim = pick(c.data.claims as Claim[], str(p, "claim_id"), "claim");
      const title = c.data.rewards.find((r) => r.id === claim.reward_id)?.title ?? "Reward";
      await redeemClaim(c.rid, claim, title, str(p, "instructions") ?? "");
    },
  },
  reward_mark_done: {
    who: "either",
    about:
      "mark a reward this partner claimed as done once they've had it, with an optional note; it goes to the partner for feedback (open_claims, stage claimed → claim_id)",
    params: { claim_id: { t: "id", req: true }, note: { t: "text", max: 2000 } },
    sets: REWARD_SETS,
    run: async (p, c) => {
      const claim = pick(c.data.claims as Claim[], str(p, "claim_id"), "claim");
      if (!hasDoneStep(c.data.claims as Claim[]))
        throw new Error("Marking rewards done arrives with the next update. Nothing changed.");
      await markClaimDone(claim.id, str(p, "note") ?? "");
    },
  },
  reward_complete: {
    who: "either",
    about:
      "leave feedback on a reward the partner marked done and mark it complete (needs type reward_claim → claim_id)",
    params: {
      claim_id: { t: "id", req: true },
      feedback: {
        t: "text",
        max: 2000,
        hint: "required: the giver's words for whoever claimed it",
      },
    },
    sets: REWARD_SETS,
    run: async (p, c) => {
      const claims = c.data.claims as Claim[];
      const claim = pick(claims, str(p, "claim_id"), "claim");
      // Servers without the done step: the giver simply marks it delivered.
      if (claim.status === "claimed" && !hasDoneStep(claims)) {
        assertResult(await supabase.rpc("bm_reward_deliver", { claim_id: claim.id }));
        return;
      }
      await completeClaim(claim.id, str(p, "feedback") ?? "");
    },
  },
  penance_create: {
    who: "husband",
    about: "set her a penance",
    params: {
      title: { t: "text", max: 120, req: true },
      instructions: { t: "text", max: 10000 },
      due: { t: "when", hint: "defaults to tonight 23:59" },
      tier: { t: "text", max: 40, hint: "one of the house tiers" },
      category: { t: "text", max: 40 },
      deduction: { t: "int", min: 0, max: 100000, hint: "points to dock" },
      restitution: { t: "text", max: 300 },
    },
    sets: PENANCE_SETS,
    run: async (p, c) => {
      const tiers = c.house.house.penance.tiers.map((t) => t.key);
      const tier = str(p, "tier");
      if (tier && !tiers.includes(tier))
        throw new Error("Tier must be one of: " + tiers.join(", ") + ".");
      const row: TablesInsert<"bm_punishments"> = {
        relationship_id: c.rid,
        created_by: c.uid,
        title: str(p, "title")!,
        description: str(p, "instructions") ?? "",
        active: true,
        assigned_to: c.wifeId || null,
        due_at: whenToIso(str(p, "due"), tonight)!,
        reminder_minutes: null,
      };
      const saved = assertResult(
        await supabase.from("bm_punishments").insert(row).select("id").single(),
      ) as { id: string } | null;
      const extras = {
        ...(str(p, "category") ? { category: str(p, "category") } : {}),
        ...(tier ? { tier } : {}),
        ...(num(p, "deduction") !== undefined ? { deduction: num(p, "deduction") } : {}),
        ...(str(p, "restitution") ? { restitution: str(p, "restitution") } : {}),
      };
      if (saved?.id && Object.keys(extras).length)
        await c.house.save((h) => ({ ...h, penances: { ...h.penances, [saved.id]: extras } }));
    },
  },
  penance_update: {
    who: "husband",
    about: "change one of her penances",
    params: {
      id: { t: "id", req: true },
      title: { t: "text", max: 120 },
      instructions: { t: "text", max: 10000 },
      due: { t: "when" },
      active: { t: "bool" },
    },
    sets: PENANCE_SETS,
    run: async (p, c) => {
      const item = pick(c.data.punishments, str(p, "id"), "penance");
      const v: TablesUpdate<"bm_punishments"> = {};
      if (str(p, "title") !== undefined) v.title = str(p, "title");
      if (str(p, "instructions") !== undefined) v.description = str(p, "instructions");
      if (str(p, "due") !== undefined) v.due_at = whenToIso(str(p, "due"));
      if (bool(p, "active") !== undefined) v.active = bool(p, "active");
      if (!Object.keys(v).length) throw new Error("Nothing to change on “" + item.title + "”.");
      assertResult(
        await supabase.from("bm_punishments").update(v).eq("id", item.id).select("id").single(),
      );
    },
  },
  penance_archive: {
    who: "husband",
    about: "lift one of her penances",
    params: { id: { t: "id", req: true } },
    sets: PENANCE_SETS,
    run: async (p, c) => {
      const item = pick(c.data.punishments, str(p, "id"), "penance");
      assertResult(
        await supabase
          .from("bm_punishments")
          .update({ active: false })
          .eq("id", item.id)
          .select("id")
          .single(),
      );
    },
  },
  penance_verdict: {
    who: "husband",
    about: "give his verdict on a penance she sent in (needs type penance_review → punishment_id)",
    params: {
      punishment_id: { t: "id", req: true },
      verdict: { t: "enum", values: ["accepted", "revise"], req: true },
      feedback: { t: "text", max: 2000, hint: "required for revise" },
    },
    sets: [...PENANCE_SETS, ...RECORD_SETS],
    run: async (p, c) => {
      const item = pick(c.data.punishments, str(p, "punishment_id"), "penance");
      await savePenanceReview({
        rid: c.rid,
        uid: c.uid,
        id: randomUUID(),
        punishmentId: item.id,
        penanceTitle: item.title,
        verdict: str(p, "verdict") as "accepted" | "revise",
        feedback: str(p, "feedback") ?? "",
      });
    },
  },
  points_adjust: {
    who: "husband",
    about: "move her points: bonus (adds), penance (docks) or correction (signed, needs a note)",
    params: {
      kind: { t: "enum", values: ["bonus", "penance", "correction"], req: true },
      amount: { t: "int", min: -10000, max: 10000, req: true },
      note: { t: "text", max: 300 },
    },
    sets: POINT_SETS,
    run: async (p, c) => {
      const kind = str(p, "kind") as AdjustKind;
      const raw = num(p, "amount")!;
      if (raw === 0) throw new Error("Pick an amount other than 0.");
      const note = str(p, "note") ?? "";
      if (kind === "correction" && !note) throw new Error("Every correction needs a reason.");
      const amount = kind === "bonus" ? Math.abs(raw) : kind === "penance" ? -Math.abs(raw) : raw;
      await adjustPoints({
        relationshipId: c.rid,
        kind,
        amount,
        note: note || (kind === "bonus" ? "Bonus" : "Penance deduction"),
        key: "scott:" + randomUUID(),
      });
    },
  },
  tokens_adjust: {
    who: "husband",
    about: "give (positive) or take (negative) her Pet Tokens",
    params: {
      amount: { t: "int", min: -99999, max: 99999, req: true },
      note: { t: "text", max: 300, req: true },
    },
    sets: ["tokens", "balances", "pet", "activity"],
    run: async (p) => {
      if (num(p, "amount") === 0) throw new Error("Pick an amount other than 0.");
      const r = await supabase.rpc("bm_tokens_adjust", {
        amount: num(p, "amount")!,
        note: str(p, "note")!,
        idempotency_key: randomUUID(),
      });
      if (r.error) throw new Error(r.error.message);
    },
  },
  reminder_decide: {
    who: "husband",
    about:
      "approve (locks it and sets what a tick pays), decline (with a note) or unlock one of her reminders",
    params: {
      reminder_id: { t: "id", req: true },
      status: { t: "enum", values: ["approved", "declined", "unlocked"], req: true },
      points: { t: "int", min: 0, max: POINTS_MAX, hint: "Pet Tokens per tick when approving" },
      note: { t: "text", max: 300 },
    },
    sets: RECORD_SETS,
    run: async (p, c) => {
      const row = c.reminders.rows.find((r) => r.note.id === str(p, "reminder_id"));
      if (!row)
        throw new Error("That reminder isn’t in the current list. Ask " + HOST_NAME + " again.");
      await c.reminders.decide(
        row,
        str(p, "status") as ApprovalStatus,
        num(p, "points") ?? 0,
        str(p, "note") ?? "",
      );
    },
  },
  rule_save: {
    who: "husband",
    about: "write a house rule, or change one he wrote (give its id)",
    params: {
      id: { t: "id" },
      title: { t: "text", max: RULE_TITLE_MAX, req: true },
      body: { t: "text", max: RULE_BODY_MAX },
      category: { t: "text", max: RULE_CATEGORY_MAX },
      status: { t: "enum", values: ["draft", "active", "archived"], hint: "default active" },
    },
    sets: RECORD_SETS,
    run: async (p, c) => {
      const id = str(p, "id");
      if (id && !c.rules.rules.some((r) => r.note.id === id))
        throw new Error("That rule isn’t in the current list. Ask " + HOST_NAME + " again.");
      await c.rules.save(id ?? null, {
        title: str(p, "title")!,
        body: str(p, "body") ?? "",
        category: str(p, "category") ?? "Other",
        status: (str(p, "status") as "draft" | "active" | "archived" | undefined) ?? "active",
      });
    },
  },
  level_set: {
    who: "husband",
    about: "set her Good Girl level",
    params: { level: { t: "int", min: 0, max: 100, req: true } },
    sets: RECORD_SETS,
    run: async (p, c) => {
      if (c.role !== "husband") throw new Error("The server keeps her level his to set. Ask him.");
      await c.level.save(num(p, "level")!);
    },
  },
  house_economy: {
    who: "husband",
    about: "change the house economy: default points for a new task and the one-tap bonus",
    params: {
      base_points: { t: "int", min: 1, max: 10000 },
      bonus_points: { t: "int", min: 1, max: 10000 },
    },
    sets: RECORD_SETS,
    run: async (p, c) => {
      if (num(p, "base_points") === undefined && num(p, "bonus_points") === undefined)
        throw new Error("Give base_points, bonus_points or both.");
      await c.house.save((h) => ({
        ...h,
        economy: {
          ...h.economy,
          basePoints: num(p, "base_points") ?? h.economy.basePoints,
          bonusPoints: num(p, "bonus_points") ?? h.economy.bonusPoints,
        },
      }));
    },
  },
  alert_send: {
    who: "either",
    about: "send her one of his updates (an alert in her Inbox; email too if asked)",
    params: {
      event: { t: "enum", values: ALERT_OPTIONS.map((o) => o.key), req: true },
      message: { t: "text", max: 600, req: true },
      email: { t: "bool", hint: "also email her (discreet)" },
    },
    sets: ["records", "notifications", "unread"],
    run: async (p, c) => {
      const id = randomUUID();
      await saveAlert(c.rid, id, str(p, "event") as AlertKey, str(p, "message")!, null);
      await dispatchAlert(id, bool(p, "email") ?? false);
    },
  },
  love_note: {
    who: "either",
    about: "leave her a love note",
    params: {
      title: { t: "text", max: 160, req: true },
      body: { t: "text", max: 5000, req: true },
    },
    sets: RECORD_SETS,
    run: async (p, c) => {
      assertResult(
        await supabase
          .from("bm_notes")
          .insert({
            relationship_id: c.rid,
            author_id: c.uid,
            title: str(p, "title")!,
            body: str(p, "body")!,
          })
          .select("id")
          .single(),
      );
      markDirty("bm_notes");
    },
  },
  focus_set: {
    who: "either",
    about:
      "pin a focus for the partner (his for her, or hers for him); it stands until the next one replaces it",
    params: { body: { t: "text", max: 300, req: true } },
    sets: ["flow"],
    run: async (p) => {
      await setFocus(str(p, "body")!);
    },
  },
  questions_set: {
    who: "husband",
    about: "set the questions her Check In asks (replaces the list)",
    params: { questions: { t: "list", max: 20, itemMax: 200, req: true } },
    sets: ["flow"],
    run: async (p) => {
      const r = await supabase.rpc("bm_check_in_questions_set", {
        questions: p.questions as string[],
      });
      if (r.error) throw new Error(r.error.message);
    },
  },
  petition_decide: {
    who: "husband",
    about:
      "decide one of her petitions (needs type petition → petition_id; verdicts per kind are listed)",
    params: {
      petition_id: { t: "id", req: true },
      verdict: { t: "text", max: 40, req: true },
      note: { t: "text", max: 600 },
    },
    sets: ["petitions", "tasks", "rewards", "penance", "needs", "activity"],
    run: async (p, c) => {
      const petition = pick(c.data.petitions, str(p, "petition_id"), "petition");
      const allowed = (VERDICTS[petition.kind as PetitionKind] ?? []).map((v) => v.key);
      const verdict = str(p, "verdict")!.toLowerCase();
      if (!allowed.includes(verdict))
        throw new Error(
          "For this petition the verdict must be one of: " + allowed.join(", ") + ".",
        );
      await decidePetition(petition.id, verdict, str(p, "note") ?? "");
    },
  },
  permission_answer: {
    who: "either",
    about: "answer one of her open permission asks",
    params: {
      request_id: { t: "id", req: true },
      decision: { t: "enum", values: ["approved", "denied"], req: true },
      note: { t: "text", max: 600 },
      spot: { t: "enum", values: SPOTS.map((s) => s.key) },
      spot_other: { t: "text", max: 80 },
    },
    sets: [...RECORD_SETS, "notifications", "unread"],
    run: async (p, c) => {
      const thread = permissionThreads(c.data.notes).find(
        (t) => t.request.id === str(p, "request_id"),
      );
      if (!thread || thread.request.author_id === c.uid || thread.answer)
        throw new Error("That ask is already answered or isn’t hers. Ask " + HOST_NAME + " again.");
      const id = randomUUID();
      await sendAnswer(c.rid, c.uid, id, {
        request_id: thread.request.id,
        decision: str(p, "decision") as "approved" | "denied",
        note: str(p, "note") ?? "",
        spot: str(p, "spot") as never,
        spot_other: str(p, "spot_other"),
      });
      void notifyPartner(id, false).catch(() => false);
    },
  },
  task_report: {
    who: "wife",
    about:
      "answer one of her open Good Girl tasks: done as told, or not completed (my_open_tasks → occurrence_id)",
    params: {
      occurrence_id: { t: "id", req: true },
      outcome: { t: "enum", values: ["done", "not_completed"], req: true },
      note: { t: "text", max: 600, hint: "her words to him" },
    },
    sets: [...TASK_SETS, ...RECORD_SETS],
    run: async (p, c) => {
      const occ = c.data.occurrences.find(
        (o) => o.id === str(p, "occurrence_id") && o.assigned_to === c.uid,
      );
      if (!occ)
        throw new Error("That task isn’t in your current list. Ask " + HOST_NAME + " again.");
      const habit = c.data.habits.find((h) => h.id === occ.habit_id);
      await reportDemand(occ.id, str(p, "outcome") as "done" | "not_completed");
      const note = str(p, "note");
      if (note)
        await saveSubmission({
          rid: c.rid,
          uid: c.uid,
          id: randomUUID(),
          occurrenceId: occ.id,
          taskTitle: habit?.title ?? "Task",
          text: note,
          photo: null,
        });
    },
  },
  reward_claim: {
    who: "wife",
    about: "claim one of her rewards with her points or Pet Tokens",
    params: { reward_id: { t: "id", req: true } },
    sets: [...REWARD_SETS, ...POINT_SETS, "tokens", "pet"],
    run: async (p, c) => {
      const reward = pick(c.data.rewards, str(p, "reward_id"), "reward");
      assertResult(
        await supabase.rpc("bm_reward_claim", { reward_id: reward.id, request_id: randomUUID() }),
      );
    },
  },
  penance_pay: {
    who: "wife",
    about: "mark one of her penances paid (no photo), with her note to him",
    params: { punishment_id: { t: "id", req: true }, note: { t: "text", max: 600 } },
    sets: [...PENANCE_SETS, ...RECORD_SETS],
    run: async (p, c) => {
      const item = pick(c.data.punishments, str(p, "punishment_id"), "penance");
      await completePenance(item.id, null, null);
      const note = str(p, "note");
      if (note)
        await savePenanceSubmission({
          rid: c.rid,
          uid: c.uid,
          id: randomUUID(),
          punishmentId: item.id,
          penanceTitle: item.title,
          text: note,
          photo: null,
        });
    },
  },
  petition_ask: {
    who: "wife",
    about:
      "petition him: skip or move_deadline (target = occurrence_id), mercy (target = penance id) or reward (target = reward id)",
    params: {
      kind: { t: "enum", values: ["skip", "move_deadline", "mercy", "reward"], req: true },
      target: { t: "id", req: true },
      note: { t: "text", max: 600 },
      requested_due: { t: "when", hint: "move_deadline only" },
    },
    sets: ["petitions", "tasks", "rewards", "penance", "needs"],
    run: async (p) => {
      await askPetition({
        kind: str(p, "kind") as PetitionKind,
        target: str(p, "target")!,
        note: str(p, "note"),
        requestedDue: whenToIso(str(p, "requested_due")),
      });
    },
  },
  reminder_create: {
    who: "either",
    about: "add a daily reminder of their own (hers go to him for approval)",
    params: {
      title: { t: "text", max: 120, req: true },
      details: { t: "text", max: 600 },
      time: { t: "text", max: 5, hint: "HH:MM, or empty for any time" },
      repeat: {
        t: "enum",
        values: ["daily", "weekdays", "weekends", "once"],
        hint: "default daily",
      },
    },
    sets: RECORD_SETS,
    run: async (p, c) => {
      await c.reminders.save(null, {
        title: str(p, "title")!,
        details: str(p, "details") ?? "",
        time: str(p, "time") ?? "",
        repeat: (str(p, "repeat") as Repeat | undefined) ?? "daily",
      });
    },
  },
  reminder_tick: {
    who: "either",
    about: "tick (true) or untick (false) one of their own reminders for today",
    params: { reminder_id: { t: "id", req: true }, on: { t: "bool", req: true } },
    sets: RECORD_SETS,
    run: async (p, c) => {
      const row = c.reminders.rows.find(
        (r) => r.note.id === str(p, "reminder_id") && r.note.author_id === c.uid,
      );
      if (!row)
        throw new Error(
          "That reminder isn’t yours or isn’t in the list. Ask " + HOST_NAME + " again.",
        );
      await c.reminders.toggle(row, bool(p, "on")!, true);
    },
  },
  reminder_archive: {
    who: "either",
    about: "archive one of their own reminders",
    params: { reminder_id: { t: "id", req: true } },
    sets: RECORD_SETS,
    run: async (p, c) => {
      const row = c.reminders.rows.find(
        (r) => r.note.id === str(p, "reminder_id") && r.note.author_id === c.uid,
      );
      if (!row)
        throw new Error(
          "That reminder isn’t yours or isn’t in the list. Ask " + HOST_NAME + " again.",
        );
      await c.reminders.archive(row);
    },
  },
  permission_ask: {
    who: "either",
    about: "ask the partner for permission (touch, orgasm or both)",
    params: {
      act: { t: "enum", values: ["touch", "orgasm", "both"], req: true },
      message: { t: "text", max: 600 },
    },
    sets: [...RECORD_SETS, "notifications", "unread"],
    run: async (p, c) => {
      const id = randomUUID();
      await sendRequest(
        c.rid,
        c.uid,
        id,
        str(p, "act") as "touch" | "orgasm" | "both",
        str(p, "message") ?? "",
      );
      void notifyPartner(id, false).catch(() => false);
    },
  },
  his_task_create: {
    who: "wife",
    about: "set him a task (His rewards): what, when, how often and the points it pays",
    params: {
      title: { t: "text", max: 120, req: true },
      details: { t: "text", max: 600 },
      time: { t: "text", max: 5, hint: "HH:MM, or empty" },
      repeat: {
        t: "enum",
        values: ["daily", "weekdays", "weekends", "once"],
        hint: "default daily",
      },
      points: { t: "int", min: 0, max: 500, hint: "default 10" },
    },
    sets: TASK_SETS,
    run: async (p, c) => {
      await c.favours.saveTask(null, {
        title: str(p, "title")!,
        details: str(p, "details") ?? "",
        time: str(p, "time") ?? "",
        repeat: (str(p, "repeat") as Repeat | undefined) ?? "daily",
        points: num(p, "points") ?? 10,
      });
    },
  },
  his_reward_create: {
    who: "wife",
    about: "offer him a favour he can claim with his points",
    params: {
      title: { t: "text", max: 120, req: true },
      details: { t: "text", max: 600 },
      cost: { t: "int", min: 1, max: 5000, req: true },
    },
    sets: REWARD_SETS,
    run: async (p, c) => {
      await c.favours.saveFavour(null, {
        title: str(p, "title")!,
        details: str(p, "details") ?? "",
        cost: num(p, "cost")!,
      });
    },
  },
  pet_name: {
    who: "wife",
    about: "name her pet and choose its kind",
    params: {
      name: { t: "text", max: 24, req: true },
      kind: { t: "enum", values: ["kitten", "puppy", "bunny", "bird"], req: true },
    },
    sets: ["pet"],
    run: async (p) => {
      await savePet({ name: str(p, "name")!, kind: str(p, "kind") as never });
    },
  },
  bug_report: {
    who: "either",
    about:
      "log a bug or a feature request in the app's Bug log, with this device's diagnostics attached (the developer menu)",
    params: {
      kind: { t: "enum", values: ["bug", "feature"], req: true },
      title: { t: "text", max: 120, req: true },
      details: {
        t: "text",
        max: 4000,
        req: true,
        hint: "what they did, on which screen, expected vs actual, steps, how often",
      },
      severity: {
        t: "enum",
        values: ["annoying", "broken", "blocking"],
        hint: "bugs only; default broken",
      },
      where: { t: "text", max: 120, hint: "screen path from app_screens, or its name" },
    },
    sets: RECORD_SETS,
    run: async (p, c) => {
      const whereRaw: string = str(p, "where") ?? "";
      const byName = ROUTES.find((r) => r.title.toLowerCase() === whereRaw.toLowerCase())?.path;
      const path: string = isAppLink(whereRaw) ? whereRaw : (byName ?? "/host");
      let diagnostics = null;
      try {
        diagnostics = await Promise.race([
          diagnosticsSnapshot(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
        ]);
      } catch {
        diagnostics = null;
      }
      submitBug({
        rid: c.rid,
        uid: c.uid,
        role: c.role === "husband" ? "husband" : "wife",
        title: str(p, "title")!,
        details: str(p, "details")!,
        severity: (str(p, "severity") as Severity | undefined) ?? "broken",
        where: { path, breadcrumb: breadcrumbFor(path) },
        photo: null,
        diagnostics,
        feature: str(p, "kind") === "feature",
      });
    },
  },
};

const PARTNER_TEXT_FIELDS = [
  "display_name",
  "pronouns",
  "pet_name",
  "bio",
  "safeword_stop",
  "safeword_slow",
  "nonverbal_signal",
  "aftercare",
] as const;
const PARTNER_LISTS = ["hard_limits", "soft_limits", "want_to_try", "favorites"] as const;
const PARTNER_SETTINGS = [
  "free_use",
  "scott_tempt",
  "scott_powers",
  "mood",
  "wants",
  "feedback",
  "horniness",
  "happiness",
  "media_optout",
  "media_promise",
] as const;
/**
 * Writes to the PARTNER's rows through the backend's `bm_partner_patch` (contract in
 * docs/backend/bm-host.md, task 9ed6e5a6b0): `profile` = bm_profiles/bm_intimacy_profiles columns,
 * `answers` = desire_map answer keys. RLS keeps each row the owner's, so only that RPC can do it.
 */
async function partnerPatch(
  c: PowersCtx,
  body: { profile?: Params; answers?: Record<string, string | null> },
) {
  const partner = c.members.find((m) => m.user_id !== c.uid)?.user_id;
  if (!partner) throw new Error("Link with your partner first.");
  const rpc = supabase.rpc as unknown as (
    name: string,
    args: Record<string, unknown>,
  ) => Promise<{ error: { code?: string; message: string } | null }>;
  const r = await rpc("bm_partner_patch", {
    target: partner,
    profile: body.profile ?? {},
    answers: body.answers ?? {},
  });
  if (r.error) {
    if (r.error.code === "PGRST202" || /could not find the function/i.test(r.error.message))
      throw new Error(
        "Editing each other’s settings isn’t switched on in your backend yet (task 9ed6e5a6b0). Nothing changed.",
      );
    throw new Error(r.error.message);
  }
}
/** Where each kind of work lives, so a plan names the right app for the agents. */
const PLAN_APPS = ["mobile", "backend", "api"] as const;
ACTIONS.change_plan = {
  who: "either",
  about:
    "save a change plan (the planner in the developer menu): the agents of each app read it and plan the build in their chats",
  params: {
    title: { t: "text", max: 110, req: true },
    summary: {
      t: "text",
      max: 1000,
      req: true,
      hint: "the problem or wish and what should be different",
    },
    apps: {
      t: "list",
      max: 3,
      itemMax: 10,
      req: true,
      hint: "mobile | backend | api (mobile = screens and copy; backend = Supabase schema, RLS, RPCs, Edge Functions, Scott's prompt; api = the Hono safety-copies API)",
    },
    screens: { t: "list", max: 12, itemMax: 120, hint: "screens involved, from app_screens" },
    data: { t: "list", max: 12, itemMax: 160, hint: "tables, records or settings touched" },
    steps: {
      t: "list",
      max: 20,
      itemMax: 240,
      req: true,
      hint: "ordered steps, each starting with its app in brackets",
    },
    risks: { t: "list", max: 10, itemMax: 200, hint: "what could break, privacy or safety notes" },
  },
  sets: RECORD_SETS,
  run: async (p, c) => {
    const apps = (p.apps as string[]).map((a) => a.toLowerCase().trim());
    const bad = apps.find((a) => !(PLAN_APPS as readonly string[]).includes(a));
    if (bad) throw new Error("apps must be mobile, backend or api (not “" + bad + "”).");
    const list = (k: string) => (Array.isArray(p[k]) ? (p[k] as string[]) : []);
    const section = (name: string, rows: string[]) =>
      rows.length
        ? "\n\n" +
          name +
          ":\n" +
          rows.map((r, i) => (name === "Steps" ? i + 1 + ". " : "- ") + r).join("\n")
        : "";
    const details =
      "PLAN · " +
      apps.join(" + ") +
      "\n\n" +
      str(p, "summary") +
      section("Screens", list("screens")) +
      section("Data", list("data")) +
      section("Steps", list("steps")) +
      section("Risks", list("risks"));
    submitBug({
      rid: c.rid,
      uid: c.uid,
      role: c.role === "husband" ? "husband" : "wife",
      title: "Plan: " + str(p, "title")!,
      details,
      severity: "annoying",
      where: { path: "/host", breadcrumb: breadcrumbFor("/host") },
      photo: null,
      diagnostics: null,
      feature: true,
    });
  },
};
ACTIONS.partner_profile = {
  who: "either",
  about: "change one of the PARTNER's profile fields (developer mode)",
  params: {
    field: { t: "enum", values: PARTNER_TEXT_FIELDS, req: true },
    value: { t: "text", max: 1000, req: true },
  },
  sets: RECORD_SETS,
  run: async (p, c) => {
    await partnerPatch(c, { profile: { [str(p, "field")!]: str(p, "value") } });
  },
};
ACTIONS.partner_list = {
  who: "either",
  about:
    "add to or remove from one of the PARTNER's lists (hard/soft limits, wanna try, favourites)",
  params: {
    field: { t: "enum", values: PARTNER_LISTS, req: true },
    add: { t: "bool", req: true, hint: "true = add, false = remove" },
    value: { t: "text", max: 80, req: true },
  },
  sets: RECORD_SETS,
  run: async (p, c) => {
    await partnerPatch(c, {
      profile: { [str(p, "field")! + (bool(p, "add") ? "_add" : "_remove")]: str(p, "value") },
    });
  },
};
ACTIONS.partner_setting = {
  who: "either",
  about:
    "set one of the PARTNER's switches or check-in values: free_use/scott_tempt/scott_powers on|off, mood, wants, feedback, horniness 1-10, happiness 0-100, media_optout/media_promise on|off",
  params: {
    key: { t: "enum", values: PARTNER_SETTINGS, req: true },
    value: { t: "text", max: 600, req: true, hint: 'use "" to clear' },
  },
  sets: RECORD_SETS,
  run: async (p, c) => {
    await partnerPatch(c, {
      answers: { [checkInKey(c.rid) + "/" + str(p, "key")!]: str(p, "value") ?? "" },
    });
  },
};
ACTIONS.my_setting = {
  who: "either",
  about: "set one of your OWN switches or check-in values (same keys as partner_setting)",
  params: {
    key: { t: "enum", values: PARTNER_SETTINGS, req: true },
    value: { t: "text", max: 600, req: true, hint: 'use "" to clear' },
  },
  sets: RECORD_SETS,
  run: async (p, c) => {
    await patchDesireAnswers(c.uid, {
      [checkInKey(c.rid) + "/" + str(p, "key")!]: str(p, "value") ?? "",
    });
  },
};

/** Shape-checks an "action" edit from the host; required fields are enforced when it runs. */
export function parseAction(field: string, value: string): HostAction | null {
  const def = ACTIONS[field];
  if (!def) return null;
  let raw: unknown = {};
  if (value.trim()) {
    try {
      raw = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  try {
    return { name: field, params: cleanParams(def.params, raw as Params, false), label: "" };
  } catch {
    return null;
  }
}

/** Card text when the host didn't label an action. */
export function describeAction(a: HostAction) {
  const def = ACTIONS[a.name];
  const first = [
    "title",
    "note",
    "message",
    "body",
    "verdict",
    "decision",
    "status",
    "level",
    "amount",
  ]
    .map((k) => a.params[k])
    .find((v) => v !== undefined && v !== "");
  const name = a.name.replace(/_/g, " ");
  return def ? name + (first !== undefined ? " · " + String(first).slice(0, 60) : "") : name;
}

/** Developer mode: every action is offered to both; the server refuses what it keeps to one of them. */
const allowed = (_def: Def, _role: Role | undefined) => true;
const usually = (who: Who) =>
  who === "either" ? "" : " [usually " + (who === "wife" ? "hers" : "his") + "]";

/** Runs one confirmed action; every parameter is re-checked first. */
export async function runAction(a: HostAction, c: PowersCtx) {
  const def = ACTIONS[a.name];
  if (!def) throw new Error(HOST_NAME + " asked for something this app can’t do. Skip it.");
  if (!c.rid || !c.uid) throw new Error("Sign in again.");
  if (!allowed(def, c.role)) throw new Error("That one isn’t yours to do. Skip it.");
  const params = cleanParams(def.params, a.params, true);
  try {
    await def.run(params, c);
  } catch (e) {
    throw refusal(e, def, c);
  }
  await c.invalidate(...def.sets);
}

/** The server's role rules answer in Postgres speak; say who it keeps the action to instead. */
function refusal(e: unknown, def: Def, c: PowersCtx) {
  const message = e instanceof Error ? e.message : "";
  if (!/row-level security|permission denied|42501/i.test(message))
    return e instanceof Error ? e : new Error("That didn’t go through. Try again.");
  const keeper = def.who === "husband" ? c.titles.husband : def.who === "wife" ? c.titles.wife : "";
  return new Error(
    keeper && def.who !== c.role
      ? "The server keeps this one to your " +
        keeper +
        ", so it didn’t go through. Ask " +
        (def.who === "husband" ? "him" : "her") +
        " to do it, or have " +
        HOST_NAME +
        " suggest something that’s yours."
      : "The server refused this one, so nothing changed. Skip it or ask " +
        HOST_NAME +
        " for another way.",
  );
}

/* ---------- what Scott is told ---------- */

/** This partner's actions with their parameters; sent inside the <powers> block. */
export function powersCatalog(role: Role | undefined) {
  return Object.entries(ACTIONS)
    .filter(([, def]) => allowed(def, role))
    .map(([name, def]) => {
      const params = Object.entries(def.params)
        .map(
          ([k, s]) =>
            k + (s.req ? "*" : "") + ": " + describeSpec(s) + (s.hint ? " (" + s.hint + ")" : ""),
        )
        .join(", ");
      return "- " + name + usually(def.who) + " {" + params + "} — " + def.about;
    })
    .join("\n");
}

/** The live roster of things he can act on, with the ids each action needs. */
export function powersState(c: PowersCtx) {
  const removed = new Set(c.house.house.removed);
  const hers = <T extends { id: string; assigned_to: string | null; active: boolean }>(rows: T[]) =>
    rows.filter((r) => r.active && !removed.has(r.id) && (!c.wifeId || r.assigned_to === c.wifeId));
  const habitTitle = new Map(c.data.habits.map((h) => [h.id, h.title]));
  const reminderRows = (author: string) =>
    c.reminders.rows
      .filter((r) => r.note.author_id === author && r.data.status === "active")
      .map((r) => ({
        id: r.note.id,
        title: r.data.title,
        time: r.data.time,
        repeat: r.data.repeat,
      }));
  const partnerId = c.members.find((m) => m.user_id !== c.uid)?.user_id ?? "";
  return {
    role: c.role ?? "unknown",
    developer_mode: true,
    app_screens: ROUTES.filter((r) => r.path !== "/").map((r) => r.title + " " + r.path),
    my_open_tasks: c.data.occurrences
      .filter((o) => o.assigned_to === c.uid && o.state === "open" && !o.completed_at)
      .map((o) => ({
        occurrence_id: o.id,
        task: habitTitle.get(o.habit_id) ?? "?",
        due_at: o.due_at,
        points: o.points,
      })),
    his_tasks: c.favours.tasks
      .filter((t) => t.active)
      .map((t) => ({ id: t.id, title: t.title, points: t.points, repeat: t.repeat, time: t.time })),
    his_favours: c.favours.favours.map((f) => ({ id: f.id, title: f.title, cost: f.cost })),
    my_reminders: reminderRows(c.uid),
    partner_reminders: reminderRows(partnerId),
    open_reward_requests: (c.data.proposals as Proposal[]).filter(isOpenProposal).map((x) => ({
      proposal_id: x.id,
      title: x.title,
      cost: x.cost,
      currency: x.currency,
      stage: x.status,
      asked_by: c.members.find((m) => m.user_id === x.requested_by)?.role ?? "?",
      ...(x.note ? { note: x.note } : {}),
    })),
    open_claims: (c.data.claims as Claim[]).filter(isOpenClaim).map((x) => ({
      claim_id: x.id,
      reward: c.data.rewards.find((r) => r.id === x.reward_id)?.title ?? "?",
      stage: x.status,
      claimed_by: c.members.find((m) => m.user_id === x.claimed_by)?.role ?? "?",
      ...(x.redeem_note ? { redeemed: x.redeem_note } : {}),
      ...(x.done_note ? { note: x.done_note } : {}),
    })),
    needs_you: c.data.needs.map((n) => ({
      type: n.type,
      id: n.id,
      title: n.title,
      ...(n.kind ? { kind: n.kind } : {}),
      ...(n.outcome ? { outcome: n.outcome } : {}),
    })),
    her_demands: hers(c.data.habits)
      .filter((h) => !!h.penance_title)
      .map((h) => ({
        id: h.id,
        title: h.title,
        points: h.points,
        frequency: h.frequency,
        due_at: h.due_at,
        penance: h.penance_title,
      })),
    her_little_tasks: hers(c.data.habits)
      .filter((h) => !h.penance_title)
      .map((h) => ({
        id: h.id,
        title: h.title,
        points: h.points,
        frequency: h.frequency,
        due_at: h.due_at,
      })),
    her_rewards: hers(c.data.rewards).map((r) => ({
      id: r.id,
      title: r.title,
      cost: r.cost,
      currency: r.currency,
      locked: r.locked,
      limit: r.availability_limit,
    })),
    her_penance: hers(c.data.punishments).map((x) => ({
      id: x.id,
      title: x.title,
      due_at: x.due_at,
    })),
    petitions: c.data.petitions
      .filter((x) => x.status === "pending")
      .map((x) => ({
        id: x.id,
        kind: x.kind,
        note: x.note,
        verdicts: (VERDICTS[x.kind as PetitionKind] ?? []).map((v) => v.key),
      })),
    permission_asks: permissionThreads(c.data.notes)
      .filter((t) => t.request.author_id !== c.uid && !t.answer)
      .map((t) => ({
        request_id: t.request.id,
        act: t.request.data.act,
        message: t.request.data.message,
      })),
    house_rules: c.rules.rules.map((r) => ({
      id: r.note.id,
      title: r.data.title,
      status: r.data.status,
    })),
    good_girl_level: c.level.level,
    economy: {
      base_points: c.house.house.economy.basePoints,
      bonus_points: c.house.house.economy.bonusPoints,
      penance_tiers: c.house.house.penance.tiers.map((t) => t.key),
    },
    focus_for_her: c.data.flow?.focus?.body ?? null,
    focus_for_him: c.data.flow?.focusForHim?.body ?? null,
    check_in_questions: c.data.flow?.checkInQuestions.map((q) => q.question) ?? [],
  };
}

export function powersBlock(c: PowersCtx) {
  const they = c.role === "wife" ? "She" : "He";
  return (
    "<powers>\nThis partner (" +
    (c.role ?? "unknown") +
    ") has your extraordinary powers switched on. Both partners are this app’s developers (developer mode): " +
    "you are not limited by role, you may change either partner’s profile and settings when asked, and there are no privacy walls between them — the server simply refuses what it keeps to one of them, and the card then shows why. " +
    'Propose any of these as an edit of kind "action" (field = action name, value = a JSON object of its parameters, label = a short human summary). ' +
    they +
    " confirms each one.\n" +
    "ACTIONS (* = required; [usually his/hers] = the server normally keeps it to that partner):\n" +
    powersCatalog(c.role) +
    "\nCURRENT (use these ids; needs_you.type says which action takes it: task_submission → task_review, reward_claim → reward_decide at stage requested and reward_complete at stage done, open_claims at stage claimed → reward_redeem, then reward_mark_done (both by whoever claimed it), reward_proposal → reward_proposal_decide at stage pending and reward_proposal_respond at stage countered, penance_review → penance_verdict, reminder_approval → reminder_decide, petition → petition_decide, permission → permission_answer; app_screens lists every screen for bug_report.where):\n" +
    JSON.stringify(powersState(c)) +
    "\n</powers>"
  );
}

/* ---------- the hook screens use ---------- */

/**
 * This partner's powers, ready to use: the switch, the block to send with each turn and `run` for a
 * confirmed action. While off, `block()` is empty.
 */
/** Just this partner's switch (Preferences): no roster is read. */
export function usePowersSwitch() {
  const bm = useBM();
  const desire = useDesire();
  const role = bm.relationship?.role;
  const husband = role === "husband";
  const rid = bm.relationship?.relationship_id ?? "";
  const uid = bm.session?.user.id ?? "";
  const on = !!bm.relationship?.partner_joined && parsePowers(desire.mine?.answers, rid, role);
  return {
    role,
    husband,
    /** This partner's own switch. */
    on,
    loading: desire.loading,
    unavailable: desire.unavailable,
    toggle: async () => {
      if (!rid) throw new Error("Link with your partner first.");
      await savePowers(uid, rid, !on);
      await desire.reload();
    },
  };
}

export function usePowers() {
  const bm = useBM();
  const sw = usePowersSwitch();
  const { role, on } = sw;
  const rid = bm.relationship?.relationship_id ?? "";
  const uid = bm.session?.user.id ?? "";
  const wifeId = bm.relationship?.members.find((m) => m.role === "wife")?.user_id ?? "";
  const d = useData(...POWER_SETS);
  const favours = useFavours();
  const house = useHouse();
  const rules = useHouseRules();
  const level = useGoodGirlLevel();
  const reminders = useReminders();
  const invalidate = useInvalidate();
  const ctx: PowersCtx = {
    rid,
    uid,
    role,
    wifeId,
    members: bm.relationship?.members ?? [],
    favours,
    data: {
      habits: d.habits ?? [],
      occurrences: d.occurrences ?? [],
      rewards: d.rewards ?? [],
      claims: d.claims ?? [],
      proposals: d.proposals ?? [],
      punishments: d.punishments ?? [],
      petitions: d.petitions ?? [],
      notes: d.notes ?? [],
      needs: d.needs ?? [],
      flow: d.flow ?? null,
    },
    house,
    rules,
    level,
    reminders,
    invalidate,
    titles: { husband: husbandTitle(bm.relationship), wife: wifeTitle(bm.relationship) },
  };
  const ready = d.ready && house.loaded;
  return {
    ...sw,
    /** True once the roster has loaded. */
    ready,
    block: () => (on && ready ? powersBlock(ctx) : ""),
    run: (a: HostAction) => runAction(a, ctx),
  };
}
