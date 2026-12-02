import { cleanText } from "./text";

/**
 * Safewords, the 3-tier limits matrix and the aftercare protocol. The core columns
 * (safeword_stop/slow, hard_limits, soft_limits, aftercare) stay in bm_intimacy_profiles; the
 * richer structure lives as small JSON strings in the owner's desire_map.answers
 * (partner-readable via the row's RLS, each value ≤ 600 characters):
 *
 *   cfg_safewords          → [{word, color, meaning, emergency}]   (≤ 6)
 *   cfg_limit_cond:<uuid>  → {text, note, updated_at}              (one key per conditional limit)
 *   cfg_aftercare          → {holdMinutes, comfortItems, hydration, praise, checkInMinutes}
 */
export const ANSWER_LIMIT = 600;

// ── Safewords ────────────────────────────────────────────────────────────────────────────────
export const SAFEWORDS_KEY = "cfg_safewords";
export const SAFEWORDS_MAX = 6;
export const WORD_MAX = 40;
export const COLOR_MAX = 20;
export const MEANING_MAX = 120;
export const SAFEWORD_COLORS = ["Red", "Yellow", "Green"] as const;

export type Safeword = { word: string; color: string; meaning: string; emergency: boolean };

export const SAFEWORD_PRESETS: Safeword[] = [
  { word: "Red", color: "Red", meaning: "Stop everything, right now.", emergency: true },
  { word: "Yellow", color: "Yellow", meaning: "Slow down and check in with me.", emergency: false },
  { word: "Green", color: "Green", meaning: "All good — keep going.", emergency: false },
];

/** Theme classes for a safeword colour; custom labels use gold. */
export function colorTone(color: string): { text: string; dot: string } {
  const c = color.trim().toLowerCase();
  if (c === "red") return { text: "text-destructive", dot: "bg-destructive" };
  if (c === "yellow" || c === "amber" || c === "orange")
    return { text: "text-warning", dot: "bg-warning" };
  if (c === "green") return { text: "text-success", dot: "bg-success" };
  return { text: "text-tertiary", dot: "bg-tertiary" };
}

function parseJson(value: string | undefined): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** Display-safe and length-capped (fixes "ÿellow" → "Yellow"). */
export function cleanSafeword(s: Safeword): Safeword {
  return {
    word: cleanText(s.word).slice(0, WORD_MAX),
    color: cleanText(s.color).slice(0, COLOR_MAX),
    meaning: cleanText(s.meaning).slice(0, MEANING_MAX),
    emergency: !!s.emergency,
  };
}

/**
 * My safeword list. Uses cfg_safewords when present; otherwise builds it from the legacy
 * safeword_stop / safeword_slow columns so nothing that was set before disappears.
 */
export function parseSafewords(
  answers: Record<string, string> | undefined | null,
  columns?: { safeword_stop?: string | null; safeword_slow?: string | null } | null,
): Safeword[] {
  const raw = parseJson(answers?.[SAFEWORDS_KEY]);
  if (Array.isArray(raw)) {
    return raw
      .map(obj)
      .map((x) =>
        cleanSafeword({
          word: typeof x.word === "string" ? x.word : "",
          color: typeof x.color === "string" ? x.color : "",
          meaning: typeof x.meaning === "string" ? x.meaning : "",
          emergency: x.emergency === true,
        }),
      )
      .filter((x) => !!x.word)
      .slice(0, SAFEWORDS_MAX);
  }
  const out: Safeword[] = [];
  const stop = cleanText(columns?.safeword_stop);
  const slow = cleanText(columns?.safeword_slow);
  if (stop) out.push({ ...SAFEWORD_PRESETS[0], word: stop });
  if (slow) out.push({ ...SAFEWORD_PRESETS[1], word: slow });
  return out;
}

/** Empty string when the list can be saved, otherwise what to fix. */
export function validateSafewords(list: Safeword[]): string {
  if (list.length > SAFEWORDS_MAX) return "Keep it to " + SAFEWORDS_MAX + " safewords.";
  const seen = new Set<string>();
  for (const s of list) {
    const word = cleanText(s.word);
    if (!word) return "Every safeword needs a word. Remove the empty one.";
    if (word.length > WORD_MAX) return "Keep each safeword under " + WORD_MAX + " characters.";
    if (!cleanText(s.color)) return "Give “" + word + "” a colour or label.";
    if (cleanText(s.color).length > COLOR_MAX)
      return "Keep colour labels under " + COLOR_MAX + " characters.";
    if (cleanText(s.meaning).length > MEANING_MAX)
      return "Keep each meaning under " + MEANING_MAX + " characters.";
    if (seen.has(word.toLowerCase())) return "“" + word + "” is on the list twice.";
    seen.add(word.toLowerCase());
  }
  if (serializeSafewords(list).length > ANSWER_LIMIT)
    return "That’s a lot to remember — shorten a meaning or two.";
  return "";
}

export function serializeSafewords(list: Safeword[]): string {
  return JSON.stringify(list.map(cleanSafeword));
}

/** Keeps the legacy columns in sync: stop = first emergency word, slow = first other word. */
export function safewordColumns(list: Safeword[]) {
  const clean = list.map(cleanSafeword).filter((s) => !!s.word);
  return {
    safeword_stop: clean.find((s) => s.emergency)?.word ?? "",
    safeword_slow: clean.find((s) => !s.emergency)?.word ?? "",
  };
}

// ── Conditional limits ───────────────────────────────────────────────────────────────────────
export const LIMIT_COND_PREFIX = "cfg_limit_cond:";
export const COND_TEXT_MAX = 80;
export const COND_NOTE_MAX = 300;
export const COND_MAX = 30;
export type ConditionalLimit = { id: string; text: string; note: string; updated_at: string };

/** Newest first. */
export function parseConditionalLimits(
  answers: Record<string, string> | undefined | null,
): ConditionalLimit[] {
  const out: ConditionalLimit[] = [];
  for (const [key, value] of Object.entries(answers ?? {})) {
    if (!key.startsWith(LIMIT_COND_PREFIX)) continue;
    const x = obj(parseJson(value));
    const text = cleanText(x.text).slice(0, COND_TEXT_MAX);
    if (!text) continue;
    out.push({
      id: key.slice(LIMIT_COND_PREFIX.length),
      text,
      note: cleanText(x.note).slice(0, COND_NOTE_MAX),
      updated_at: typeof x.updated_at === "string" ? x.updated_at : "",
    });
  }
  return out.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export function serializeConditional(limit: ConditionalLimit): string {
  return JSON.stringify({
    text: cleanText(limit.text).slice(0, COND_TEXT_MAX),
    note: cleanText(limit.note).slice(0, COND_NOTE_MAX),
    updated_at: limit.updated_at,
  });
}

// ── Aftercare protocol ───────────────────────────────────────────────────────────────────────
export const AFTERCARE_KEY = "cfg_aftercare";
export const COMFORT_MAX = 8;
export const COMFORT_ITEM_MAX = 30;
export const PRAISE_MAX = 150;
export type AftercarePlan = {
  holdMinutes: number;
  comfortItems: string[];
  hydration: boolean;
  praise: string;
  checkInMinutes: number;
};
export const BLANK_AFTERCARE: AftercarePlan = {
  holdMinutes: 0,
  comfortItems: [],
  hydration: false,
  praise: "",
  checkInMinutes: 0,
};
export const HOLD_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 0, label: "No need" },
  { minutes: 5, label: "5 min" },
  { minutes: 10, label: "10 min" },
  { minutes: 15, label: "15 min" },
  { minutes: 30, label: "30 min" },
  { minutes: 60, label: "An hour" },
];
export const CHECK_IN_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 0, label: "No need" },
  { minutes: 30, label: "30 min later" },
  { minutes: 120, label: "A few hours later" },
  { minutes: 1440, label: "The next day" },
];
export const COMFORT_SUGGESTIONS = [
  "Cuddles",
  "A warm blanket",
  "A snack",
  "Quiet",
  "Soft music",
  "A shower together",
  "Your hoodie",
  "Gentle massage",
  "Lotion on marks",
  "Talk it through",
];

const minutes = (v: unknown, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : 0;

export function parseAftercare(answers: Record<string, string> | undefined | null): AftercarePlan {
  const raw = parseJson(answers?.[AFTERCARE_KEY]);
  if (!raw) return BLANK_AFTERCARE;
  const x = obj(raw);
  return {
    holdMinutes: minutes(x.holdMinutes, 600),
    comfortItems: Array.isArray(x.comfortItems)
      ? x.comfortItems
          .map((c) => cleanText(c).slice(0, COMFORT_ITEM_MAX))
          .filter(Boolean)
          .slice(0, COMFORT_MAX)
      : [],
    hydration: x.hydration === true,
    praise: cleanText(x.praise).slice(0, PRAISE_MAX),
    checkInMinutes: minutes(x.checkInMinutes, 10080),
  };
}

export function isBlankAftercare(p: AftercarePlan) {
  return (
    !p.holdMinutes &&
    !p.comfortItems.length &&
    !p.hydration &&
    !p.praise.trim() &&
    !p.checkInMinutes
  );
}

export function serializeAftercare(p: AftercarePlan): string {
  return JSON.stringify({
    holdMinutes: p.holdMinutes,
    comfortItems: p.comfortItems
      .map((c) => cleanText(c).slice(0, COMFORT_ITEM_MAX))
      .filter(Boolean),
    hydration: p.hydration,
    praise: cleanText(p.praise).slice(0, PRAISE_MAX),
    checkInMinutes: p.checkInMinutes,
  });
}

export function validateAftercare(p: AftercarePlan): string {
  if (p.comfortItems.length > COMFORT_MAX) return "Pick up to " + COMFORT_MAX + " comforts.";
  if (p.praise.trim().length > PRAISE_MAX)
    return "Keep what you need to hear under " + PRAISE_MAX + " characters.";
  if (serializeAftercare(p).length > ANSWER_LIMIT)
    return "Your aftercare plan is a little long — trim a comfort or the words you need.";
  return "";
}

export function holdLabel(m: number) {
  return HOLD_OPTIONS.find((o) => o.minutes === m)?.label ?? m + " min";
}
export function checkInLabel(m: number) {
  return CHECK_IN_OPTIONS.find((o) => o.minutes === m)?.label ?? m + " min later";
}

/** "Hold 15 min · water · 3 comforts" — for one-line summaries. */
export function aftercareSummary(p: AftercarePlan) {
  return [
    p.holdMinutes ? "Hold " + holdLabel(p.holdMinutes) : "",
    p.hydration ? "water" : "",
    p.comfortItems.length
      ? p.comfortItems.length + (p.comfortItems.length === 1 ? " comfort" : " comforts")
      : "",
    p.checkInMinutes ? "check-in " + checkInLabel(p.checkInMinutes).toLowerCase() : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
