import type { Tables } from "../bm-database";
import { randomUUID } from "expo-crypto";
import { insertNote, updateNote } from "./notes";
export const CATEGORIES = ["Positions", "Toys", "Acts", "Places", "Connection", "Other"];
export const STATUSES = ["Want to try", "Tried", "Try again", "Not for us"];
export type JournalEntry = {
  type: "experience";
  version: 1;
  category: string;
  status: string;
  date: string;
  notes: string;
  /** Optional private photo (storage path from lib/bm/photos). */
  photo?: string;
};
export type JournalReview = {
  type: "experience-review";
  version: 1;
  entry_id: string;
  feeling: string;
  notes: string;
};
export type JournalData = JournalEntry | JournalReview;
export function journalData(body: string): JournalData | null {
  try {
    const x = JSON.parse(body);
    if (x?.version !== 1 || typeof x.notes !== "string") return null;
    if (
      x.type === "experience" &&
      CATEGORIES.includes(x.category) &&
      STATUSES.includes(x.status) &&
      typeof x.date === "string"
    ) {
      // Photos are optional and read leniently: anything that isn't a path string is dropped.
      const entry = { ...x } as JournalEntry;
      if (typeof entry.photo !== "string" || !entry.photo) delete entry.photo;
      return entry;
    }
    if (
      x.type === "experience-review" &&
      typeof x.entry_id === "string" &&
      typeof x.feeling === "string"
    )
      return x as JournalReview;
  } catch {
    /* Ordinary love note. */
  }
  return null;
}
export async function saveJournal(
  relationshipId: string,
  userId: string,
  title: string,
  data: JournalData,
  id?: string,
  newId?: string,
) {
  const clean = { ...data };
  if (clean.type === "experience" && !clean.photo) delete clean.photo;
  const name = title.trim();
  if (!name) throw new Error("Give this experience a name first.");
  // Only the author edits (the server refuses anyone else).
  if (id) await updateNote(id, name, clean);
  else await insertNote(relationshipId, userId, newId ?? randomUUID(), name, clean);
}
export type Note = Tables<"bm_notes">;
