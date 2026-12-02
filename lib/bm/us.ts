import { randomUUID } from "expo-crypto";
import { supabase } from "./client";
import { type Note, insertNote, notesOfType, notifyAboutNote, updateNote } from "./notes";
import { calendarData } from "./calendar";
import { journalData } from "./journal";
import type { CheckIn } from "./check-in";
import { HOST_NAME, HostUnavailableError } from "./host";
import type { Persona } from "./persona";
import { validPhotoPath } from "./photos";

/**
 * "Us": each partner's own raw entries (bm_notes JSON `us-entry`), plus Scott's marital
 * synthesis reports (bm_notes JSON `scott-report`, authored by the Husband only).
 * Entries are stored and shown exactly as written; nothing here summarises or rewrites them.
 */
export type Role = "husband" | "wife";
export const US_TEXT_MAX = 2000;
export const HUSBAND_CATEGORIES = ["Reflection", "Family thoughts", "Readiness", "Priorities"];
export const WIFE_CATEGORIES = ["Reflection", "Emotional check-in", "Desire", "Journal response"];
/** Either partner may add a goal; goals show under Together → Combined goals. */
export const GOAL = "Goal";
const ALL_CATEGORIES = new Set([...HUSBAND_CATEGORIES, ...WIFE_CATEGORIES, GOAL]);
export const categoriesFor = (role: Role) =>
  role === "husband" ? HUSBAND_CATEGORIES : WIFE_CATEGORIES;

export type UsEntry = {
  type: "us-entry";
  version: 1;
  category: string;
  text: string;
  photo?: string;
};
export function parseUsEntry(x: Record<string, unknown>): UsEntry | null {
  if (
    x.type !== "us-entry" ||
    x.version !== 1 ||
    typeof x.category !== "string" ||
    !ALL_CATEGORIES.has(x.category) ||
    typeof x.text !== "string"
  )
    return null;
  return {
    type: "us-entry",
    version: 1,
    category: x.category,
    text: x.text,
    ...(typeof x.photo === "string" && x.photo ? { photo: x.photo } : {}),
  };
}

/** Create (stable client id, retry-safe) or edit (author-only via RLS) one entry. */
export async function saveUsEntry(opts: {
  rid: string;
  uid: string;
  role: Role;
  id: string;
  existing: boolean;
  category: string;
  text: string;
  photo: string | null;
}) {
  const text = opts.text.trim();
  if (!text) throw new Error("Write something first — even one honest line.");
  if (text.length > US_TEXT_MAX)
    throw new Error("Keep it under " + US_TEXT_MAX + " characters, or split it into two entries.");
  if (opts.category !== GOAL && !categoriesFor(opts.role).includes(opts.category))
    throw new Error("Choose what kind of entry this is.");
  const data: UsEntry = {
    type: "us-entry",
    version: 1,
    category: opts.category,
    text,
    ...(opts.photo && validPhotoPath(opts.photo, opts.rid) ? { photo: opts.photo } : {}),
  };
  const title = "Us · " + opts.category;
  if (opts.existing) await updateNote(opts.id, title, data);
  else {
    await insertNote(opts.rid, opts.uid, opts.id, title, data);
    // Best effort: an inbox item (and push/email per their settings) for the partner.
    void notifyAboutNote(opts.id).catch(() => false);
  }
}

/* ---------- the raw feed: every original entry, verbatim ---------- */

export type RawSource =
  | "entry"
  | "goal"
  | "calendar"
  | "experience"
  | "experience-review"
  | "check-in";
export type RawField = { label: string; value: string };
export type RawItem = {
  key: string;
  source: RawSource;
  /** The bm_notes row, when the item is a note (check-ins live on the profile instead). */
  note: Note | null;
  authorId: string | null;
  role: Role | null;
  /** "Reflection", "Calendar day", "Experience", "Check-in"… */
  kind: string;
  /** Experience name or YYYY-MM-DD calendar day; empty for plain entries. */
  title: string;
  /** The main words exactly as written (may be empty when everything is in fields). */
  text: string;
  /** Other fields exactly as written, in the order they were asked. */
  fields: RawField[];
  photo: string | null;
  created: string;
  /** Last edit time, only when it differs from creation. */
  updated: string | null;
  /** For us-entries, the parsed entry (used for editing). */
  entry?: UsEntry;
};

const CALENDAR_FIELDS = [
  ["positions", "Positions"],
  ["toys", "Toys used"],
  ["acts", "Acts & experiences"],
  ["orgasm", "Orgasm notes"],
  ["liked", "Things I liked"],
  ["disliked", "Things I didn’t like"],
  ["notes", "Notes"],
] as const;

function edited(n: Note) {
  const a = new Date(n.created_at).getTime(),
    b = new Date(n.updated_at).getTime();
  return Number.isFinite(a) && Number.isFinite(b) && b - a > 2000 ? n.updated_at : null;
}

/** Every raw item for the Us screen, newest first. */
export function rawItems(
  notes: Note[],
  roleOf: (uid: string | null) => Role | null,
  checkIns: { uid: string; role: Role; checkIn: CheckIn }[],
): RawItem[] {
  const out: RawItem[] = [];
  const base = (n: Note) => ({
    note: n,
    authorId: n.author_id,
    role: roleOf(n.author_id),
    created: n.created_at,
    updated: edited(n),
  });
  for (const { note, data } of notesOfType(notes, "us-entry", parseUsEntry))
    out.push({
      ...base(note),
      key: note.id,
      source: data.category === GOAL ? "goal" : "entry",
      kind: data.category,
      title: "",
      text: data.text,
      fields: [],
      photo: data.photo ?? null,
      entry: data,
    });
  const titles = new Map(notes.map((n) => [n.id, n.title]));
  for (const n of notes) {
    if (n.body[0] !== "{") continue;
    const cal = calendarData(n.body);
    if (cal) {
      const fields: RawField[] = [];
      for (const [k, label] of CALENDAR_FIELDS)
        if (cal[k].trim()) fields.push({ label, value: cal[k] });
      if (cal.stress !== null) fields.push({ label: "Stress", value: cal.stress + "/10" });
      if (cal.loved !== null) fields.push({ label: "Felt loved", value: cal.loved + "/10" });
      if (cal.period !== "Not shared") fields.push({ label: "Period", value: cal.period });
      out.push({
        ...base(n),
        key: n.id,
        source: "calendar",
        kind: "Calendar day",
        title: cal.date,
        text: "",
        fields,
        photo: null,
      });
      continue;
    }
    const j = journalData(n.body);
    if (j?.type === "experience") {
      const fields: RawField[] = [
        { label: "Category", value: j.category },
        { label: "Status", value: j.status },
      ];
      if (j.date.trim()) fields.push({ label: "Date", value: j.date });
      out.push({
        ...base(n),
        key: n.id,
        source: "experience",
        kind: "Experience",
        title: n.title,
        text: j.notes,
        fields,
        photo: null,
      });
    } else if (j?.type === "experience-review")
      out.push({
        ...base(n),
        key: n.id,
        source: "experience-review",
        kind: "Experience feedback",
        title: titles.get(j.entry_id) ?? "",
        text: j.notes,
        fields: j.feeling.trim() ? [{ label: "Feeling", value: j.feeling }] : [],
        photo: null,
      });
  }
  for (const c of checkIns) {
    const x = c.checkIn;
    if (!x.updated) continue;
    const fields: RawField[] = [];
    if (x.mood) fields.push({ label: "Mood", value: x.mood });
    if (x.horniness !== null) fields.push({ label: "Horniness", value: x.horniness + "/10" });
    if (x.wants) fields.push({ label: "Wants right now", value: x.wants });
    if (x.feedback) fields.push({ label: "Feedback", value: x.feedback });
    if (c.role === "husband" && x.happiness !== null)
      fields.push({ label: "Happiness", value: x.happiness + "%" });
    if (!fields.length) continue;
    out.push({
      key: "check-in:" + c.uid,
      source: "check-in",
      note: null,
      authorId: c.uid,
      role: c.role,
      kind: "Check-in",
      title: "",
      text: "",
      fields,
      photo: null,
      created: x.updated,
      updated: null,
    });
  }
  return out.sort((a, b) => b.created.localeCompare(a.created));
}

/** One-line preview: the main text, else the fields joined. Never reworded. */
export function excerpt(item: RawItem) {
  return item.text.trim() || item.fields.map((f) => f.label + ": " + f.value).join(" · ");
}

/* ---------- Scott's marital synthesis ---------- */

export type ScottReport = {
  type: "scott-report";
  version: 1;
  report: string;
  generated_at: string;
  entry_count: number;
};
export function parseScottReport(x: Record<string, unknown>): ScottReport | null {
  if (
    x.type !== "scott-report" ||
    x.version !== 1 ||
    typeof x.report !== "string" ||
    !x.report.trim() ||
    typeof x.generated_at !== "string" ||
    typeof x.entry_count !== "number"
  )
    return null;
  return x as unknown as ScottReport;
}
/** Saved reports, newest first. Only the Husband's rows count — he alone runs Scott. */
export function scottReports(notes: Note[], husbandId: string | null | undefined) {
  if (!husbandId) return [];
  return notesOfType(notes, "scott-report", parseScottReport).filter(
    (r) => r.note.author_id === husbandId,
  );
}

const CONTEXT_MAX = 24000;
const SECTIONS = [
  "Dynamic equilibrium",
  "Emotional wellness",
  "Key discussion points",
  "Dominant leadership suggestions",
];
export const SYNTHESIS_INSTRUCTION =
  "Husband requests the marital alignment synthesis. Write the report only: sections " +
  SECTIONS.join(", ") +
  ". No questions, no edits, no quick replies. Work only from the raw entries in the context, " +
  "and start each section with a line beginning with ## followed by the section name.";

const stamp = (iso: string) => iso.replace("T", " ").slice(0, 16);

/**
 * Both partners' raw words for Scott, labelled by role, newest first. Check-ins go first
 * (they describe right now); the rest is added until the function's 24,000-character limit.
 */
export function synthesisContext(
  items: RawItem[],
  titles: { husband: string; wife: string },
): { context: string; count: number } {
  const head =
    "<raw_entries>\nThe Husband is called “" +
    titles.husband +
    "”; the Wife is called “" +
    titles.wife +
    "”. Everything below is verbatim, exactly as each partner wrote it, newest first.\n";
  const tail = "</raw_entries>";
  const ordered = [
    ...items.filter((i) => i.source === "check-in"),
    ...items.filter((i) => i.source !== "check-in"),
  ];
  let body = "";
  let count = 0;
  for (const i of ordered) {
    const who = i.role === "husband" ? "Husband" : i.role === "wife" ? "Wife" : "Partner";
    const lines = [
      "[" +
        who +
        " · " +
        i.kind +
        (i.title ? " · " + i.title : "") +
        " · " +
        stamp(i.created) +
        (i.updated ? " (edited " + stamp(i.updated) + ")" : "") +
        "]",
      ...i.fields.map((f) => f.label + ": " + f.value),
      ...(i.text.trim() ? [i.text.trim()] : []),
    ];
    const block = lines.join("\n") + "\n\n";
    if (head.length + body.length + block.length + tail.length > CONTEXT_MAX) continue;
    body += block;
    count++;
  }
  return { context: head + body + tail, count };
}

/** Asks Scott, or Isabel when that's the user's pick (bm-host), for the report. Never returns an empty report. */
export async function requestSynthesis(context: string, persona?: Persona): Promise<string> {
  const result = await supabase.functions.invoke("bm-host", {
    body: {
      messages: [],
      mode: "synthesis",
      input: SYNTHESIS_INSTRUCTION,
      context,
      ...(persona === "isabel" ? { persona } : {}),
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
        throw new HostUnavailableError(HOST_NAME + " hasn’t moved in yet.");
      throw new Error(detail || HOST_NAME + " couldn’t write the report. Try again.");
    }
    if (err.name === "FunctionsFetchError")
      throw new HostUnavailableError(HOST_NAME + " hasn’t moved in yet.");
    throw new Error(HOST_NAME + " couldn’t write the report. Try again.");
  }
  const data = result.data as { refused?: boolean; reply?: unknown } | null;
  if (data?.refused)
    throw new Error(
      HOST_NAME +
        " couldn’t write this one. Keep a few entries in your own words, then ask him again.",
    );
  const reply = typeof data?.reply === "string" ? data.reply.trim() : "";
  if (!reply) throw new Error(HOST_NAME + " came back empty-handed. Try again in a moment.");
  return reply.slice(0, 15000);
}

/** Saves a finished report as the Husband's note. Empty reports are never saved. */
export async function saveScottReport(rid: string, uid: string, report: string, count: number) {
  if (!report.trim()) throw new Error(HOST_NAME + " came back empty-handed. Try again.");
  const data: ScottReport = {
    type: "scott-report",
    version: 1,
    report: report.trim(),
    generated_at: new Date().toISOString(),
    entry_count: count,
  };
  const id = randomUUID();
  await insertNote(
    rid,
    uid,
    id,
    HOST_NAME + " synthesis · " + data.generated_at.slice(0, 10),
    data,
  );
  void notifyAboutNote(id).catch(() => false);
  return { id, data };
}

export type ReportBlock = { kind: "heading" | "bullet" | "paragraph"; text: string };
const unbold = (s: string) =>
  s
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .trim();
/** Light markdown: "#" or whole-line bold → heading, "-"/"*"/"•" → bullet, else paragraph. */
export function reportBlocks(report: string): ReportBlock[] {
  const out: ReportBlock[] = [];
  for (const raw of report.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^[-*_]{3,}$/.test(line)) continue;
    if (/^#{1,6}\s*/.test(line)) {
      const text = unbold(line.replace(/^#{1,6}\s*/, ""));
      if (text) out.push({ kind: "heading", text });
      continue;
    }
    const bold = /^(?:\*\*|__)(.+?)(?:\*\*|__):?$/.exec(line);
    const plain = line.replace(/:$/, "");
    if (bold || SECTIONS.some((s) => s.toLowerCase() === plain.toLowerCase())) {
      out.push({ kind: "heading", text: unbold(bold ? bold[1] : plain).replace(/:$/, "") });
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      out.push({ kind: "bullet", text: unbold(line.replace(/^[-*•]\s+/, "")) });
      continue;
    }
    out.push({ kind: "paragraph", text: unbold(line) });
  }
  return out;
}
