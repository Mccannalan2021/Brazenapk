import { supabase } from "./client";
import type { Tables } from "../bm-database";
import { insertRecord, updateRecord } from "./records";

/**
 * Structured records (calendar entries, experiences, alerts, permission, bug reports, quotes,
 * house rules…) are versioned JSON objects with a string `type`; ordinary love notes are plain
 * text. The provider reads each type from its real table and hands it to screens in this note
 * shape (lib/bm/records.ts), so the parsers below serve every couple.
 * Both members read, only the author edits, nobody deletes.
 */
export type Note = Tables<"bm_notes">;

export function noteJson(body: string | null | undefined): Record<string, unknown> | null {
  if (!body || body[0] !== "{") return null;
  try {
    const x = JSON.parse(body) as unknown;
    return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function noteType(body: string | null | undefined): string | null {
  const x = noteJson(body);
  return typeof x?.type === "string" ? x.type : null;
}

/** True for every structured (JSON) record; plain love notes are not. */
export function isStructuredNote(body: string | null | undefined) {
  return noteType(body) !== null;
}

// Many screens scan the same record snapshot for different types. Remember only the
// classification of each row, not the parsed payload. Weak keys cannot retain an old
// account's rows; checking body also handles edits to a reused row object.
const classifications = new WeakMap<Note, { body: Note["body"]; type: string | null }>();

/** Notes of one structured type, parsed, newest first. */
export function notesOfType<T>(
  notes: Note[],
  type: string,
  parse: (x: Record<string, unknown>) => T | null,
) {
  const out: { note: Note; data: T }[] = [];
  let ordered = true;
  for (const note of notes) {
    const cached = classifications.get(note);
    if (cached && cached.body === note.body && cached.type !== type) continue;
    const x = noteJson(note.body);
    if (!cached || cached.body !== note.body) {
      classifications.set(note, { body: note.body, type: typeof x?.type === "string" ? x.type : null });
    }
    if (x?.type !== type) continue;
    // Give callers fresh JSON, as before: a parser cannot mutate another caller's data.
    const data = parse(x);
    if (data) {
      const previous = out[out.length - 1];
      if (previous && previous.note.created_at.localeCompare(note.created_at) < 0) ordered = false;
      out.push({ note, data });
    }
  }
  // Most record snapshots arrive newest-first. Avoid a redundant sort when they do;
  // still support mutable inputs, mixed snapshots and arbitrary caller ordering.
  return ordered ? out : out.sort((a, b) => b.note.created_at.localeCompare(a.note.created_at));
}

/**
 * Insert with a client id; a retry after an interrupted response finds the row already saved.
 * Structured records go to bm_notes or their real table, whichever the couple's engine uses
 * (lib/bm/records.ts); plain love notes always stay in bm_notes.
 */
export const insertNote = insertRecord;

/** Author-only update (the server rejects anyone else). */
export const updateNote = updateRecord;

/**
 * Ask the backend to drop an inbox item (and push/email per preferences) for the partner.
 * Only note types the backend knows are accepted; anything else resolves to false and the
 * partner still sees the note in-app on their next refresh.
 */
export async function notifyAboutNote(noteId: string): Promise<boolean> {
  const r = await supabase.functions.invoke("notify-partner", { body: { note_id: noteId } });
  return !r.error;
}
