import { type Note, insertNote, notesOfType, notifyAboutNote, updateNote } from "./notes";
import { type Photo, uploadPhoto, validPhotoPath } from "./photos";

/**
 * Her words and photos attached to Good Girl tasks and penance, plus his penance verdicts.
 * All of them are structured bm_notes rows (both members read, author-only edit, no deletes):
 *
 * - "submission"         {occurrence_id, text, photo?}  — her note on one Good Girl occurrence,
 *                         saved right after bm_complete_habit succeeds.
 * - "penance-submission" {punishment_id, text, photo?}  — her note on a penance; she can add
 *                         another after he asks for a revision.
 * - "penance-review"     {punishment_id, verdict, feedback} — his verdict. The backend has no
 *                         penance review, so this note is the only record of it.
 *
 * Photos are optional everywhere and are uploaded AFTER the completion succeeds; a failed
 * upload never undoes the completion — the UI offers a retry that updates the same note.
 */
export const SUBMISSION_TEXT_MAX = 600;
export const FEEDBACK_MAX = 2000;

export type Submission = {
  type: "submission";
  version: 1;
  occurrence_id: string;
  text: string;
  photo?: string;
};
export type PenanceSubmission = {
  type: "penance-submission";
  version: 1;
  punishment_id: string;
  text: string;
  photo?: string;
};
export type PenanceVerdict = "accepted" | "revise";
export type PenanceReview = {
  type: "penance-review";
  version: 1;
  punishment_id: string;
  verdict: PenanceVerdict;
  feedback: string;
};

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const photo = (v: unknown) => (typeof v === "string" && v ? v : undefined);

function parseSubmission(x: Record<string, unknown>): Submission | null {
  if (x.version !== 1 || typeof x.occurrence_id !== "string") return null;
  return {
    type: "submission",
    version: 1,
    occurrence_id: x.occurrence_id,
    text: text(x.text, SUBMISSION_TEXT_MAX),
    photo: photo(x.photo),
  };
}
function parsePenanceSubmission(x: Record<string, unknown>): PenanceSubmission | null {
  if (x.version !== 1 || typeof x.punishment_id !== "string") return null;
  return {
    type: "penance-submission",
    version: 1,
    punishment_id: x.punishment_id,
    text: text(x.text, SUBMISSION_TEXT_MAX),
    photo: photo(x.photo),
  };
}
function parsePenanceReview(x: Record<string, unknown>): PenanceReview | null {
  if (x.version !== 1 || typeof x.punishment_id !== "string") return null;
  if (x.verdict !== "accepted" && x.verdict !== "revise") return null;
  return {
    type: "penance-review",
    version: 1,
    punishment_id: x.punishment_id,
    verdict: x.verdict,
    feedback: text(x.feedback, FEEDBACK_MAX),
  };
}

/** A stored photo path is only shown when it sits under this relationship's folder. */
export function trustedPhoto(path: string | undefined, rid: string | undefined) {
  return rid && validPhotoPath(path, rid) ? path : null;
}

/**
 * Her notes on one Good Girl occurrence, newest first. `since` (the occurrence's completed_at)
 * keeps a note from an earlier, sent-back attempt off the current submission; `authorId` keeps
 * only the assignee's own notes.
 */
export function submissionsFor(
  notes: Note[],
  occurrenceId: string,
  opts: { since?: string | null; authorId?: string | null } = {},
) {
  // Both timestamps are server times and the note is always written after the completion.
  const since = opts.since ? new Date(opts.since).getTime() : 0;
  return notesOfType(notes, "submission", parseSubmission).filter(
    (s) =>
      s.data.occurrence_id === occurrenceId &&
      (!opts.authorId || s.note.author_id === opts.authorId) &&
      new Date(s.note.created_at).getTime() >= since,
  );
}

/** Her latest note on one Good Girl occurrence, or null. */
export function submissionFor(
  notes: Note[],
  occurrenceId: string,
  opts: { since?: string | null; authorId?: string | null } = {},
) {
  return submissionsFor(notes, occurrenceId, opts)[0] ?? null;
}

/** Her notes on one penance, newest first. */
export function penanceSubmissions(notes: Note[], punishmentId: string, authorId?: string | null) {
  return notesOfType(notes, "penance-submission", parsePenanceSubmission).filter(
    (s) => s.data.punishment_id === punishmentId && (!authorId || s.note.author_id === authorId),
  );
}

/** His verdicts on one penance, newest first. Only the Husband's notes count. */
export function penanceReviews(notes: Note[], punishmentId: string, husbandId?: string | null) {
  return notesOfType(notes, "penance-review", parsePenanceReview).filter(
    (r) => r.data.punishment_id === punishmentId && (!husbandId || r.note.author_id === husbandId),
  );
}

/**
 * Where a penance stands:
 * - open      — not paid yet
 * - awaiting  — paid (or added to after a revision) and waiting on his verdict
 * - revise    — he asked for more; she owes him another note
 * - accepted  — he accepted it; done
 * Paid penance without an accepted latest verdict is awaiting review.
 */
export type PenanceState = "open" | "awaiting" | "revise" | "accepted";

/** Home only needs a status per assignment. Parse each relevant record once, rather than
 * scanning and sorting the entire note history twice for each assignment. */
export function indexPenanceStates(notes:Note[],ids:{wifeId?:string|null;husbandId?:string|null}){
  const latestReview=new Map<string,ReturnType<typeof penanceReviews>[number]>();
  const latestSubmission=new Map<string,string>();
  for(const r of notesOfType(notes,"penance-review",parsePenanceReview)){
    if(ids.husbandId&&r.note.author_id!==ids.husbandId)continue;
    if(!latestReview.has(r.data.punishment_id))latestReview.set(r.data.punishment_id,r);
  }
  for(const r of notesOfType(notes,"penance-submission",parsePenanceSubmission)){
    if(ids.wifeId&&r.note.author_id!==ids.wifeId)continue;
    const old=latestSubmission.get(r.data.punishment_id);
    if(!old||r.note.created_at>old)latestSubmission.set(r.data.punishment_id,r.note.created_at);
  }
  return (id:string,completed:boolean):PenanceState=>{
    if(!completed)return "open";
    const review=latestReview.get(id);
    if(!review)return "awaiting";
    if(review.data.verdict==="accepted")return "accepted";
    return (latestSubmission.get(id)??"")>review.note.created_at?"awaiting":"revise";
  };
}
export function penanceState(
  notes: Note[],
  punishmentId: string,
  completed: boolean,
  ids: { wifeId?: string | null; husbandId?: string | null },
) {
  const submissions = penanceSubmissions(notes, punishmentId, ids.wifeId);
  const review = penanceReviews(notes, punishmentId, ids.husbandId)[0] ?? null;
  let state: PenanceState = "open";
  if (completed) {
    if (!review) state = "awaiting";
    else if (review.data.verdict === "accepted") state = "accepted";
    else
      state = submissions.some((s) => s.note.created_at > review.note.created_at)
        ? "awaiting"
        : "revise";
  }
  return { state, review, submissions };
}

/**
 * Saves (or updates) a note that may carry a photo. The photo uploads first; if that fails the
 * words still save and `photoError` explains, so the caller can offer [Retry photo] with
 * `exists: saved`. Throws only when the note itself couldn't be written.
 */
export async function savePhotoNote(args: {
  rid: string;
  uid: string;
  id: string;
  title: string;
  data: Record<string, unknown> & { text: string };
  photo: Photo | null;
  /** True when this id was already inserted (a retry): update instead of insert. */
  exists: boolean;
}): Promise<{ saved: boolean; photoError: string; noteId: string }> {
  let path: string | undefined;
  let photoError = "";
  if (args.photo) {
    try {
      path = await uploadPhoto(args.rid, args.uid, args.photo);
    } catch (e) {
      photoError =
        (e instanceof Error ? e.message : "The photo didn’t upload.") + " Your words are safe.";
    }
  }
  const words = args.data.text.trim().slice(0, SUBMISSION_TEXT_MAX);
  const keepPhoto = path ?? photo(args.data.photo);
  if (!words && !keepPhoto) return { saved: args.exists, photoError, noteId: args.id };
  const body = { ...args.data, text: words, ...(keepPhoto ? { photo: keepPhoto } : {}) };
  if (args.exists) await updateNote(args.id, args.title, body);
  else await insertNote(args.rid, args.uid, args.id, args.title, body);
  return { saved: true, photoError, noteId: args.id };
}

/** Her optional words/photo on a Good Girl occurrence she just completed. */
export function saveSubmission(args: {
  rid: string;
  uid: string;
  id: string;
  occurrenceId: string;
  taskTitle: string;
  text: string;
  photo: Photo | null;
  exists?: boolean;
}) {
  return savePhotoNote({
    rid: args.rid,
    uid: args.uid,
    id: args.id,
    title: "Good Girl · " + args.taskTitle,
    data: { type: "submission", version: 1, occurrence_id: args.occurrenceId, text: args.text },
    photo: args.photo,
    exists: !!args.exists,
  });
}

/** Her note on a penance (first payment or a later addition after he asked for more). */
export async function savePenanceSubmission(args: {
  rid: string;
  uid: string;
  id: string;
  punishmentId: string;
  penanceTitle: string;
  text: string;
  photo: Photo | null;
  exists?: boolean;
}) {
  const r = await savePhotoNote({
    rid: args.rid,
    uid: args.uid,
    id: args.id,
    title: "Penance · " + args.penanceTitle,
    data: {
      type: "penance-submission",
      version: 1,
      punishment_id: args.punishmentId,
      text: args.text,
    },
    photo: args.photo,
    exists: !!args.exists,
  });
  // Best effort: the backend only relays note types it knows; she still sees it in-app.
  if (r.saved && !args.exists) void notifyAboutNote(args.id).catch(() => false);
  return r;
}

/** His verdict on a penance. Revisions need feedback; acceptance gets a default line. */
export async function savePenanceReview(args: {
  rid: string;
  uid: string;
  id: string;
  punishmentId: string;
  penanceTitle: string;
  verdict: PenanceVerdict;
  feedback: string;
}) {
  const feedback = args.feedback.trim().slice(0, FEEDBACK_MAX);
  if (args.verdict === "revise" && !feedback)
    throw new Error("Tell her what you want before you send it back.");
  await insertNote(args.rid, args.uid, args.id, "Penance verdict · " + args.penanceTitle, {
    type: "penance-review",
    version: 1,
    punishment_id: args.punishmentId,
    verdict: args.verdict,
    feedback: feedback || "Accepted. Slate wiped clean.",
  } satisfies PenanceReview);
  void notifyAboutNote(args.id).catch(() => false);
}

