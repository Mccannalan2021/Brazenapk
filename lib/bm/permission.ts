import type { Tables } from "../bm-database";
import { supabase } from "./client";
import { alertCapabilities } from "./alerts";
import { insertNote } from "./notes";

/**
 * Permission requests live in existing relationship-scoped bm_notes rows as versioned JSON,
 * one row per step, each authored by the partner taking that step (existing note RLS keeps
 * edits author-only):
 *   permission-request  (requester)  — asks the partner before touching themselves / orgasming
 *   permission-answer   (partner)    — approves or denies; when he asked, she picks where he finishes
 *   permission-report   (Husband)    — after an approved request: where he finished + written
 *                                      proof; a photo is always optional
 * Email to the partner goes through the notify-partner Edge Function when the backend reports
 * email_available (email is configured and the partner can receive it); otherwise requests show
 * in the app only.
 */
export const MESSAGE_MAX = 600;

export const ACTS = ["touch", "orgasm", "both"] as const;
export type Act = (typeof ACTS)[number];
export function actLabel(act: Act, husband: boolean) {
  if (act === "touch") return husband ? "Stroke myself" : "Touch myself";
  if (act === "orgasm") return husband ? "Cum" : "Orgasm";
  return husband ? "Stroke myself and cum" : "Touch myself and orgasm";
}

/** Where she wants his load. "his_choice" leaves it to him; "other" uses free text. */
export const SPOTS = [
  { key: "inside", label: "Inside me", his: "Inside her" },
  { key: "mouth", label: "In my mouth", his: "In her mouth" },
  { key: "face", label: "On my face", his: "On her face" },
  { key: "chest", label: "On my chest", his: "On her chest" },
  { key: "tummy", label: "On my tummy", his: "On her tummy" },
  { key: "back", label: "On my back", his: "On her back" },
  { key: "bum", label: "On my bum", his: "On her bum" },
  { key: "thighs", label: "On my thighs", his: "On her thighs" },
  { key: "feet", label: "On my feet", his: "On her feet" },
  { key: "tissue", label: "In a tissue — no mess", his: "In a tissue" },
  { key: "his_choice", label: "Wherever he likes", his: "Wherever I liked" },
  { key: "other", label: "Somewhere else", his: "Somewhere else" },
] as const;
export type Spot = (typeof SPOTS)[number]["key"];
/**
 * "her" speaks as the Wife ("On my chest"); "his" as the Husband ("On her chest");
 * "about" describes her choice to either of them ("On her chest", "Wherever he likes").
 */
export function spotLabel(key: string, voice: "her" | "his" | "about", other?: string) {
  if (key === "other" && other?.trim()) return other.trim();
  const s = SPOTS.find((x) => x.key === key);
  if (!s) return key;
  if (voice === "about") return s.key === "his_choice" ? s.label : s.his;
  return voice === "her" ? s.label : s.his;
}

export type PermissionRequest = {
  type: "permission-request";
  version: 1;
  act: Act;
  message: string;
};
export type PermissionAnswer = {
  type: "permission-answer";
  version: 1;
  request_id: string;
  decision: "approved" | "denied";
  note: string;
  spot?: Spot;
  spot_other?: string;
};
export type PermissionReport = {
  type: "permission-report";
  version: 1;
  request_id: string;
  spot: Spot;
  spot_other?: string;
  description: string;
  proof?: { path: string };
};
export type PermissionData = PermissionRequest | PermissionAnswer | PermissionReport;

export function permissionData(body: string): PermissionData | null {
  try {
    const x = JSON.parse(body);
    if (x?.version !== 1) return null;
    if (x.type === "permission-request" && ACTS.includes(x.act) && typeof x.message === "string")
      return x as PermissionRequest;
    if (
      x.type === "permission-answer" &&
      typeof x.request_id === "string" &&
      (x.decision === "approved" || x.decision === "denied") &&
      typeof x.note === "string"
    )
      return x as PermissionAnswer;
    if (
      x.type === "permission-report" &&
      typeof x.request_id === "string" &&
      SPOTS.some((s) => s.key === x.spot) &&
      typeof x.description === "string"
    )
      return x as PermissionReport;
  } catch {
    /* Ordinary love note. */
  }
  return null;
}

type Note = Tables<"bm_notes">;
export type PermissionThread = {
  request: Note & { data: PermissionRequest };
  answer?: Note & { data: PermissionAnswer };
  report?: Note & { data: PermissionReport };
};

/** Groups notes into request threads, newest first. Answers/reports must come from the right author. */
export function permissionThreads(notes: Note[]): PermissionThread[] {
  const parsed = notes
    .map((n) => ({ ...n, data: permissionData(n.body) }))
    .filter((n): n is Note & { data: PermissionData } => !!n.data);
  const threads = parsed
    .filter(
      (n): n is Note & { data: PermissionRequest } =>
        n.data.type === "permission-request" && !!n.author_id,
    )
    .map((request) => {
      const answer = parsed
        .filter(
          (n): n is Note & { data: PermissionAnswer } =>
            n.data.type === "permission-answer" &&
            n.data.request_id === request.id &&
            n.author_id !== request.author_id,
        )
        .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
      const report = parsed
        .filter(
          (n): n is Note & { data: PermissionReport } =>
            n.data.type === "permission-report" &&
            n.data.request_id === request.id &&
            n.author_id === request.author_id,
        )
        .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
      return { request, answer, report };
    });
  return threads.sort((a, b) => b.request.created_at.localeCompare(a.request.created_at));
}

/** How many threads need this user's action: answering their partner, or reporting (Husband). */
export function permissionTodo(notes: Note[], me: string | undefined, husband: boolean) {
  if (!me) return 0;
  return permissionThreads(notes).filter(
    (t) =>
      (t.request.author_id !== me && !t.answer) ||
      (husband &&
        t.request.author_id === me &&
        t.answer?.data.decision === "approved" &&
        t.request.data.act !== "touch" &&
        !t.report),
  ).length;
}

/** A retry with the same id after an interrupted response is already saved. */
const insert = (rid: string, uid: string, id: string, title: string, data: PermissionData) =>
  insertNote(rid, uid, id, title, data);

export async function sendRequest(rid: string, uid: string, id: string, act: Act, message: string) {
  if (!ACTS.includes(act)) throw new Error("Choose what you’re asking for.");
  if (message.trim().length > MESSAGE_MAX)
    throw new Error("Keep your message under 600 characters.");
  await insert(rid, uid, id, "Permission request", {
    type: "permission-request",
    version: 1,
    act,
    message: message.trim(),
  });
}

export async function sendAnswer(
  rid: string,
  uid: string,
  id: string,
  answer: Omit<PermissionAnswer, "type" | "version">,
) {
  if (answer.note.trim().length > MESSAGE_MAX)
    throw new Error("Keep your note under 600 characters.");
  if (answer.spot === "other" && !answer.spot_other?.trim())
    throw new Error("Tell him where you want it.");
  await insert(rid, uid, id, "Permission answer", {
    type: "permission-answer",
    version: 1,
    ...answer,
    note: answer.note.trim(),
    spot_other: answer.spot === "other" ? answer.spot_other?.trim().slice(0, 80) : undefined,
  });
}

export async function sendReport(
  rid: string,
  uid: string,
  id: string,
  report: Omit<PermissionReport, "type" | "version">,
) {
  if (!report.description.trim()) throw new Error("Describe what you did as proof.");
  if (report.description.trim().length > MESSAGE_MAX)
    throw new Error("Keep your proof under 600 characters.");
  if (report.spot === "other" && !report.spot_other?.trim())
    throw new Error("Say where you finished.");
  await insert(rid, uid, id, "Permission report", {
    type: "permission-report",
    version: 1,
    ...report,
    description: report.description.trim(),
    spot_other: report.spot === "other" ? report.spot_other?.trim().slice(0, 80) : undefined,
  });
}

/**
 * Photo proof needs its private bucket; email needs the backend mailer. Both come from the
 * backend capability RPC — storage `list` can't tell a missing bucket from an empty one.
 */
export async function permissionCapabilities(rid: string) {
  const caps = await alertCapabilities(rid).catch(() => ({ email: false, permissionProof: false }));
  return { email: caps.email, photo: caps.permissionProof };
}

/**
 * Asks the backend to drop one note into the partner's inbox (and email it when `email` is on).
 * Never claims delivery on its own.
 */
/** Tells the partner (inbox, plus email when on). Retries twice; the same note never notifies twice. */
export async function notifyPartner(noteId: string, email: boolean) {
  for (let attempt = 0; ; attempt++) {
    const r = await supabase.functions.invoke("notify-partner", {
      body: { note_id: noteId, email },
    });
    const x = r.data as { logged?: boolean; email_status?: string } | null;
    if (!r.error && x?.logged === true) return x.email_status ?? "unknown";
    if (attempt >= 2) throw new Error("Saved — but we couldn’t reach your partner’s inbox.");
    await new Promise((done) => setTimeout(done, attempt ? 2500 : 800));
  }
}
