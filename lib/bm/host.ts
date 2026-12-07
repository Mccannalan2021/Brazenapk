import { useState } from "react";
import type { TablesInsert } from "../bm-database";
import { saveOwnProfile, supabase } from "./client";
import { type IntimacyProfile, ITEM_MAX as LIST_ITEM_MAX, LIST_MAX, isNotSetUp } from "./intimacy";
import { type DesireChanges, parseDesire, patchDesire, patchDesireAnswers } from "./desire";
import {
  ANSWER_MAX,
  CUSTOM_MAX,
  type DesireMap,
  ITEM_MAX as DESIRE_ITEM_MAX,
  NOTE_MAX,
  RATINGS,
  type Rating,
  SECTIONS,
  compactDesire,
  itemKey,
} from "./desire";
import { HUSBAND_TITLES, WIFE_TITLES } from "./titles";
import {
  ACT_GROUPS,
  ACT_MAX,
  ACTS_PER_PART_MAX,
  type Body,
  type BodyMap,
  type Level,
  compactBodyMap,
  parseBodyMap,
  regionsFor,
  saveBodyMap,
} from "./body";
import { authStorage } from "./storage";
import { MOODS, checkInKey, parseCheckIn, saveCheckIn } from "./check-in";
import { parseFreeUse, saveFreeUse } from "./free-use";
import { CATEGORIES, saveJournal } from "./journal";
import { HOST_NAME, HOST_PAUSED_IN_DEVELOPMENT } from "./host-name";
import type { Persona } from "./persona";
import { type HostAction, describeAction, parseAction } from "./powers";

export { HOST_NAME } from "./host-name";

/**
 * The AI host lives in the Supabase Edge Function `bm-host` (Backend task). The function holds
 * the AI key; this app only sends the conversation and applies edits the user confirms.
 */
export type HostEdit = {
  kind:
    | "field"
    | "list_add"
    | "list_remove"
    | "title"
    | "desire_rating"
    | "desire_answer"
    | "desire_note"
    | "body_act"
    | "body_off_limits"
    | "check_in"
    | "free_use"
    | "journal_add"
    /** His powers (lib/bm/powers.ts): field = action name, value = JSON parameters. */
    | "action";
  field: string;
  value: string;
  label: string;
};
export type ChatLine = {
  id: string;
  from: "host" | "me";
  text: string;
  /** `error`: why the last tap didn't go through, shown on the card itself. */
  edits?: { edit: HostEdit; state: "pending" | "saved" | "skipped"; error?: string }[];
  quick?: string[];
};
type Turn = unknown; // opaque Messages API turns returned by the function; never edited here

const TEXT_FIELDS = [
  "pronouns",
  "pet_name",
  "bio",
  "safeword_stop",
  "safeword_slow",
  "nonverbal_signal",
  "aftercare",
] as const;
type TextField = (typeof TEXT_FIELDS)[number];
const LISTS = ["hard_limits", "soft_limits", "want_to_try", "favorites"] as const;
type ListField = (typeof LISTS)[number];

export class HostUnavailableError extends Error {}

/* ---------- conversation store (memory only, per signed-in user, cleared on reload) ---------- */

type Conversation = { lines: ChatLine[]; turns: Turn[]; lastContext: string };
const conversations = new Map<string, Conversation>();
export function useConversation(uid: string) {
  const [state, setState] = useState<Conversation>(
    () => conversations.get(uid) ?? { lines: [], turns: [], lastContext: "" },
  );
  function update(next: Conversation | ((c: Conversation) => Conversation)) {
    setState((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      conversations.set(uid, value);
      return value;
    });
  }
  return [state, update] as const;
}
export function forgetConversation(uid: string) {
  conversations.delete(uid);
}

/* ---------- "Let Scott tempt me" (Wife only, her own opt-in) ---------- */

/**
 * When she switches this on, Scott plays the forbidden-flirt game with her (see the v7 prompt
 * patch on the bm-host Backend task). Stored on HER partner-readable desire_map answers under the
 * relationship-scoped check-in prefix, so He can see it's on and a new partner starts with it off.
 */
export function parseTempt(answers: Record<string, string> | undefined, rid: string) {
  return !!rid && answers?.[checkInKey(rid) + "/scott_tempt"] === "on";
}
export async function saveTempt(me: string, rid: string, on: boolean) {
  if (!me || !rid) throw new Error("Link with your partner first.");
  await patchDesireAnswers(me, { [checkInKey(rid) + "/scott_tempt"]: on ? "on" : "off" });
}

/* ---------- consent (18+ and AI privacy), remembered on this device ---------- */

const consentKey = (uid: string) => "bm-host-consent-" + uid;
export async function hasConsented(uid: string) {
  try {
    return (await authStorage.getItem(consentKey(uid))) === "yes";
  } catch {
    return false;
  }
}
export async function saveConsent(uid: string) {
  try {
    await authStorage.setItem(consentKey(uid), "yes");
  } catch {
    // Storage blocked: consent still applies for this session.
  }
}

/** "Scott sees everything" — told once to each partner before their first advice question. */
const adviceKey = (uid: string) => "bm-advice-told-" + uid;
export async function adviceTold(uid: string) {
  try {
    return (await authStorage.getItem(adviceKey(uid))) === "yes";
  } catch {
    return false;
  }
}
export async function saveAdviceTold(uid: string) {
  try {
    await authStorage.setItem(adviceKey(uid), "yes");
  } catch {
    // Storage blocked: shown again next time, which is harmless.
  }
}

/* ---------- what the host knows about you ---------- */

const bodyFor = (role: "husband" | "wife" | undefined): Body =>
  role === "husband" ? "male" : "female";

type SnapshotInput = {
  role: "husband" | "wife" | undefined;
  wifeTitle: string;
  husbandTitle: string;
  displayName: string;
  profile: IntimacyProfile | null;
  desire: DesireMap | null;
  desireAvailable: boolean;
  /** Present once in a relationship; enables check-in, free use and diary edits. */
  relationshipId?: string;
};

/** Every area of a complete profile and whether it has anything in it yet. */
export function coverage(input: SnapshotInput) {
  const p = input.profile;
  const d = input.desire;
  const body = parseBodyMap(p?.body_map);
  const areas: { area: string; done: boolean }[] = [
    { area: "Name", done: !!input.displayName.trim() },
    ...(input.role === "wife"
      ? [
          {
            area: "Titles (hers and his)",
            done: input.wifeTitle !== "Wife" || input.husbandTitle !== "Husband",
          },
        ]
      : []),
    { area: "Safewords", done: !!p?.safeword_stop.trim() && !!p?.safeword_slow.trim() },
    { area: "Non-verbal signal", done: !!p?.nonverbal_signal.trim() },
    { area: "Favorites", done: !!p?.favorites.length },
    { area: "Wanna try", done: !!p?.want_to_try.length },
    // Hard nos ("Stay away from") are asked once, never chased as "missing".
    ...SECTIONS.filter((sec) => sec.key !== "away").map((sec) => ({
      area: "Desire · " + sec.title,
      done:
        !!d &&
        (Object.keys(d.ratings).some((k) => k.startsWith(sec.key + ":")) ||
          (sec.prompts ?? []).some((q) => !!d.answers[q.key]?.trim())),
    })),
    ...regionsFor(bodyFor(input.role)).map((r) => ({
      area: "Body · " + r.title,
      done: r.parts.some((pt) => body[pt.key]?.off_limits || !!body[pt.key]?.acts.length),
    })),
    { area: "Aftercare", done: !!p?.aftercare.trim() },
  ];
  const done = areas.filter((a) => a.done).length;
  return { areas, percent: Math.round((done / areas.length) * 100) };
}

/** Everything Scott may ask about, for this partner's body. Sent once, at the start of a chat. */
export function catalog(role: "husband" | "wife" | undefined) {
  const lines = [
    "DESIRE SECTIONS (desire_rating field = <section key>:<item>; desire_answer field = prompt key):",
  ];
  for (const sec of SECTIONS) {
    lines.push("- " + sec.title + " [" + sec.key + "]");
    if (sec.items) lines.push("  items: " + sec.items.join(" | "));
    for (const q of sec.prompts ?? []) lines.push("  prompt " + q.key + ": " + q.label);
  }
  lines.push(
    "BODY PARTS for a " +
      bodyFor(role) +
      " body (body_act field = <part key>:<act>; body_off_limits field = part key):",
  );
  for (const r of regionsFor(bodyFor(role)))
    lines.push(
      "- " + r.title + ": " + r.parts.map((pt) => pt.key + " (" + pt.label + ")").join(", "),
    );
  lines.push("ACTS (use these names where they fit; a short custom act is fine):");
  for (const g of ACT_GROUPS) lines.push("- " + g.title + ": " + g.acts.join(" | "));
  lines.push("CHECK-IN (check_in field = mood | wants | feedback | horniness | happiness):");
  lines.push(
    "- moods: " + MOODS.join(" | ") + "; horniness 1–10; happiness 0–100 in tens (Husband only)",
  );
  lines.push("DIARY CATEGORIES (journal_add field): " + CATEGORIES.join(" | "));
  return lines.join("\n");
}

export function snapshot(input: SnapshotInput) {
  const p = input.profile;
  const fields: Record<string, string> = {};
  if (p) for (const f of TEXT_FIELDS) if (p[f]?.trim()) fields[f] = p[f];
  const lists: Record<string, string[]> = {};
  if (p) for (const l of LISTS) if (p[l]?.length) lists[l] = p[l];
  // Live state first, then the profile. Internal bookkeeping (presence stamps, check-in keys already shown
  // under right_now) is left out so Scott gets a lean, complete picture.
  const desire = input.desire ? compactDesire(input.desire) : null;
  if (desire)
    desire.answers = Object.fromEntries(
      Object.entries(desire.answers).filter(
        ([k]) => !k.startsWith("seen_") && !k.startsWith("check_in:"),
      ),
    );
  return JSON.stringify({
    right_now: input.relationshipId
      ? {
          check_in: parseCheckIn(input.desire?.answers, input.relationshipId),
          ...(input.role === "wife"
            ? {
                free_use: parseFreeUse(input.desire?.answers, input.relationshipId).on
                  ? "on"
                  : "off",
                tempt_me: parseTempt(input.desire?.answers, input.relationshipId),
              }
            : {}),
        }
      : null,
    still_missing: coverage(input)
      .areas.filter((a) => !a.done)
      .map((a) => a.area),
    role: input.role ?? "unknown",
    wife_title: input.wifeTitle,
    husband_title: input.husbandTitle,
    display_name: input.displayName || "",
    fields,
    lists,
    desire_saving_available: input.desireAvailable,
    desire: desire ?? {},
    body: compactBodyMap(parseBodyMap(p?.body_map)),
  });
}

/* ---------- talking to the host ---------- */

export async function askHost(
  turns: Turn[],
  text: string,
  /** Catalog, profile snapshot and, with his powers on, the <powers> block. */
  context: string,
  /** "advice": Scott's Relationship Advice — reads everything; edits only his confirmed actions. */
  mode?: "advice",
  /** Who answers (lib/bm/persona.ts); left out for Scott so older servers see the same request. */
  persona?: Persona,
) {
  if (HOST_PAUSED_IN_DEVELOPMENT) throw new HostUnavailableError("Scott.AI is temporarily paused.");
  const result = await supabase.functions.invoke("bm-host", {
    body: {
      ...(mode ? { mode } : {}),
      ...(persona && persona !== "scott" ? { persona } : {}),
      messages: turns,
      input: text,
      context,
    },
  });
  if (result.error) {
    const err = result.error as { name?: string; context?: unknown };
    if (err.context instanceof Response) {
      const status = err.context.status;
      let detail = "";
      try {
        detail = ((await err.context.json()) as { error?: string })?.error ?? "";
      } catch {
        // not JSON
      }
      if (status === 404 || (status === 503 && !detail.includes("busy")))
        throw new HostUnavailableError(detail || HOST_NAME + " hasn’t moved in yet.");
      throw new Error(detail || HOST_NAME + " couldn’t answer. Try again.");
    }
    if (err.name === "FunctionsFetchError")
      throw new HostUnavailableError(HOST_NAME + " hasn’t moved in yet.");
    throw new Error(HOST_NAME + " couldn’t answer. Try again.");
  }
  const data = result.data as {
    turn?: Turn[];
    reply?: string;
    quick_replies?: string[];
    edits?: unknown[];
    persona?: unknown;
  };
  return {
    /** The voice that actually answered; servers without personas leave it out (= Scott). */
    persona: (data?.persona === "isabel" ? "isabel" : "scott") as Persona,
    turn: Array.isArray(data?.turn) ? data.turn : [],
    reply: typeof data?.reply === "string" ? data.reply : "",
    quick: (data?.quick_replies ?? [])
      .filter((q): q is string => typeof q === "string")
      .slice(0, 5),
    edits: (data?.edits ?? []).map(asEdit).filter((e): e is HostEdit => !!e),
  };
}

/* ---------- validating proposals (never trust the model's output blindly) ---------- */

function asEdit(raw: unknown): HostEdit | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.kind !== "string" || typeof r.field !== "string" || typeof r.value !== "string")
    return null;
  const label = typeof r.label === "string" ? r.label.trim().slice(0, 120) : "";
  if (r.kind === "action") {
    // Shape-checked here; required parameters are enforced when he confirms it.
    const action = parseAction(r.field.trim(), r.value);
    return action
      ? { kind: "action", field: action.name, value: JSON.stringify(action.params), label }
      : null;
  }
  const edit = { kind: r.kind, field: r.field.trim(), value: r.value.trim(), label } as HostEdit;
  return checkEdit(edit) ? edit : null;
}

function resolveDesireKey(field: string) {
  const i = field.indexOf(":");
  if (i < 1) return null;
  const section = SECTIONS.find((s) => s.key === field.slice(0, i));
  const raw = field
    .slice(i + 1)
    .trim()
    .replace(/\s+/g, " ");
  if (!section?.items || !raw || raw.length > DESIRE_ITEM_MAX) return null;
  const known = section.items.find((x) => x.toLowerCase() === raw.toLowerCase());
  return { section, item: known ?? raw, custom: !known };
}

const ALL_PART_KEYS = new Set(
  [...regionsFor("male"), ...regionsFor("female")].flatMap((r) => r.parts.map((p) => p.key)),
);
const KNOWN_ACTS = ACT_GROUPS.flatMap((g) => g.acts);

function resolveBodyKey(field: string) {
  const i = field.indexOf(":");
  if (i < 1) return null;
  const part = field.slice(0, i).trim();
  const raw = field
    .slice(i + 1)
    .trim()
    .replace(/\s+/g, " ");
  if (!ALL_PART_KEYS.has(part) || !raw || raw.length > ACT_MAX) return null;
  return { part, act: KNOWN_ACTS.find((a) => a.toLowerCase() === raw.toLowerCase()) ?? raw };
}

function checkEdit(e: HostEdit): boolean {
  switch (e.kind) {
    case "field":
      if (e.field === "display_name") return !!e.value && e.value.length <= 80;
      return (TEXT_FIELDS as readonly string[]).includes(e.field) && e.value.length <= ANSWER_MAX;
    case "list_add":
    case "list_remove":
      return (
        (LISTS as readonly string[]).includes(e.field) &&
        !!e.value &&
        e.value.length <= LIST_ITEM_MAX
      );
    case "title":
      return (
        (e.field === "role_title" && (WIFE_TITLES as readonly string[]).includes(e.value)) ||
        (e.field === "husband_title" && (HUSBAND_TITLES as readonly string[]).includes(e.value))
      );
    case "desire_rating":
      return !!resolveDesireKey(e.field) && RATINGS.some((r) => r.key === e.value);
    case "desire_answer":
      return (
        SECTIONS.some((s) => s.prompts?.some((p) => p.key === e.field)) &&
        !!e.value &&
        e.value.length <= ANSWER_MAX
      );
    case "desire_note":
      return !!resolveDesireKey(e.field) && !!e.value && e.value.length <= NOTE_MAX;
    case "body_act": {
      const hit = resolveBodyKey(e.field);
      return !!hit && ["yes", "ask", "no", "clear"].includes(e.value);
    }
    case "body_off_limits":
      return ALL_PART_KEYS.has(e.field) && (e.value === "true" || e.value === "false");
    case "check_in":
      if (e.field === "mood") return e.value === "" || MOODS.includes(e.value);
      if (e.field === "wants" || e.field === "feedback") return e.value.length <= ANSWER_MAX;
      if (e.field === "horniness") return e.value === "" || /^(10|[1-9])$/.test(e.value);
      if (e.field === "happiness") return e.value === "" || /^(100|[1-9]0|0)$/.test(e.value);
      return false;
    case "free_use":
      return e.field === "free_use" && (e.value === "on" || e.value === "off");
    case "journal_add":
      return CATEGORIES.includes(e.field) && !!e.value && e.value.length <= 80;
    case "action":
      return !!parseAction(e.field, e.value);
    default:
      return false;
  }
}

/** Fallback card text when the host didn't label an edit. */
export function describe(e: HostEdit) {
  if (e.label) return e.label;
  if (e.kind === "action") return describeAction(actionOf(e));
  if (e.kind === "desire_rating") {
    const r = RATINGS.find((x) => x.key === e.value)?.long ?? e.value;
    return e.field.replace(":", " · ") + " → " + r;
  }
  if (e.kind === "body_act") {
    const lvl = { yes: "Yes please", ask: "Ask first", no: "Hard no", clear: "cleared" }[e.value];
    return e.field.replace(/_/g, " ").replace(":", " · ") + " → " + (lvl ?? e.value);
  }
  if (e.kind === "body_off_limits")
    return (
      e.field.replace(/_/g, " ") +
      (e.value === "true" ? " → completely off-limits" : " → open to play")
    );
  if (e.kind === "check_in") return "Check-in · " + e.field + " → " + (e.value || "cleared");
  if (e.kind === "free_use") return "Free use → " + e.value;
  if (e.kind === "journal_add") return "Diary · " + e.field + " · " + e.value + " → want to try";
  return e.field.replace(/_/g, " ") + (e.kind === "list_remove" ? " − " : ": ") + e.value;
}

/** The action inside an "action" edit (its value is the JSON the host sent, already shape-checked). */
export function actionOf(e: HostEdit): HostAction {
  let params: Record<string, unknown> = {};
  try {
    const parsed: unknown = e.value ? JSON.parse(e.value) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
      params = parsed as Record<string, unknown>;
  } catch {
    // Treated as no parameters; the run re-checks what's required.
  }
  return { name: e.field, params, label: e.label };
}

/* ---------- saving confirmed edits ---------- */

async function upsertIntimacy(uid: string, fields: Record<string, unknown>) {
  const { error } = await supabase
    .from("bm_intimacy_profiles")
    .upsert({ user_id: uid, ...fields } as TablesInsert<"bm_intimacy_profiles">, {
      onConflict: "user_id",
    })
    .select("user_id")
    .single();
  if (error)
    throw new Error(
      isNotSetUp(error.message)
        ? "That part of your profile can’t be saved yet — it’s still being set up in your backend."
        : error.message,
    );
}

/** Reads one column of my own row fresh from the database (null when the row doesn't exist). */
async function readOwn(uid: string, column: string): Promise<unknown> {
  const { data, error } = await supabase
    .from("bm_intimacy_profiles")
    .select(column as "user_id")
    .eq("user_id", uid)
    .maybeSingle();
  if (error)
    throw new Error(
      isNotSetUp(error.message)
        ? "That part of your profile can’t be saved yet — it’s still being set up in your backend."
        : error.message,
    );
  return data ? (data as unknown as Record<string, unknown>)[column] : null;
}

/**
 * Applies one confirmed edit against freshly read data. Only the touched column is sent,
 * so nothing else in the profile can be overwritten by a stale copy.
 */
export async function applyEdit(
  e: HostEdit,
  ctx: { uid: string; role: "husband" | "wife" | undefined; rid?: string },
) {
  if (!checkEdit(e)) throw new Error("That suggestion doesn’t fit your profile. Skip it.");
  // Actions run through his powers (usePowers().run), never through the profile path.
  if (e.kind === "action") throw new Error(HOST_NAME + "’s actions need his powers switched on.");
  if (e.kind === "check_in" || e.kind === "free_use" || e.kind === "journal_add") {
    if (!ctx.rid) throw new Error("Link with your partner first.");
    if (e.kind === "free_use") {
      if (ctx.role !== "wife") throw new Error("Only the Wife switches free use.");
      return saveFreeUse(ctx.uid, ctx.rid, e.value === "on");
    }
    if (e.kind === "journal_add")
      return saveJournal(ctx.rid, ctx.uid, e.value, {
        type: "experience",
        version: 1,
        category: e.field,
        status: "Want to try",
        date: "",
        notes: "",
      });
    if (e.field === "happiness" && ctx.role !== "husband")
      throw new Error("Only he shares a happiness level — that one’s his to give.");
    const answers = parseDesire(await readOwn(ctx.uid, "desire_map")).answers;
    const now = parseCheckIn(answers, ctx.rid);
    const next = {
      ...now,
      [e.field]:
        e.field === "horniness" || e.field === "happiness"
          ? e.value === ""
            ? null
            : Number(e.value)
          : e.value,
    };
    return saveCheckIn(ctx.uid, ctx.rid, next, ctx.role === "husband");
  }
  if (e.kind === "field") {
    if (e.field === "display_name") return saveOwnProfile(ctx.uid, { display_name: e.value });
    return upsertIntimacy(ctx.uid, { [e.field as TextField]: e.value });
  }
  if (e.kind === "list_add" || e.kind === "list_remove") {
    const field = e.field as ListField;
    const raw = await readOwn(ctx.uid, field);
    const current = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
    const has = current.some((x) => x.toLowerCase() === e.value.toLowerCase());
    let next = current;
    if (e.kind === "list_add") {
      if (has) return;
      if (current.length >= LIST_MAX) throw new Error("That list is full. Remove something first.");
      next = [...current, e.value];
    } else next = current.filter((x) => x.toLowerCase() !== e.value.toLowerCase());
    return upsertIntimacy(ctx.uid, { [field]: next });
  }
  if (e.kind === "title") {
    if (ctx.role !== "wife") throw new Error("Only the Wife chooses the titles.");
    return upsertIntimacy(ctx.uid, { [e.field]: e.value });
  }
  if (e.kind === "body_act" || e.kind === "body_off_limits") {
    const part = e.kind === "body_act" ? resolveBodyKey(e.field)!.part : e.field;
    if (!regionsFor(bodyFor(ctx.role)).some((r) => r.parts.some((p) => p.key === part)))
      throw new Error("That body part isn’t on your list. Skip it.");
    const map: BodyMap = parseBodyMap((await readOwn(ctx.uid, "body_map")) as never);
    const entry = map[part] ?? { off_limits: false, acts: [] };
    if (e.kind === "body_off_limits") map[part] = { ...entry, off_limits: e.value === "true" };
    else {
      const { act } = resolveBodyKey(e.field)!;
      const rest = entry.acts.filter((a) => a.act.toLowerCase() !== act.toLowerCase());
      if (e.value !== "clear" && rest.length >= ACTS_PER_PART_MAX)
        throw new Error("That spot has plenty already. Remove one first.");
      map[part] = {
        ...entry,
        acts: e.value === "clear" ? rest : [...rest, { act, level: e.value as Level }],
      };
    }
    return saveBodyMap(ctx.uid, map);
  }
  // Only the touched keys go to the server, which merges them into the latest map.
  if (e.kind === "desire_answer") return patchDesire(ctx.uid, { answers: { [e.field]: e.value } });
  const hit = resolveDesireKey(e.field)!;
  const changes: DesireChanges = {};
  if (hit.custom) {
    const list = parseDesire(await readOwn(ctx.uid, "desire_map")).custom[hit.section.key] ?? [];
    if (!list.some((x) => x.toLowerCase() === hit.item.toLowerCase())) {
      if (list.length >= CUSTOM_MAX) throw new Error("That section has enough extras already.");
      changes.custom = { [hit.section.key]: [...list, hit.item] };
    }
  }
  const item = itemKey(hit.section.key, hit.item);
  if (e.kind === "desire_note") changes.notes = { [item]: e.value };
  else changes.ratings = { [item]: e.value as Rating };
  return patchDesire(ctx.uid, changes);
}
