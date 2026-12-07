import type { Tables } from "../bm-database";
import { randomUUID } from "expo-crypto";
import { insertNote, updateNote } from "./notes";
import { assertResult, supabase } from "./client";
import { markDirty } from "./records";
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
  else if(!newId) await insertNote(relationshipId,userId,randomUUID(),name,clean);
  else {
    const base={id:newId,relationship_id:relationshipId,author_id:userId,note_title:name.slice(0,160)};
    // Confirm a duplicate is exactly the original intended record, never treat a
    // conflicting record as a successful retry or overwrite it.
    if(clean.type==="experience"){
      const intended={...base,category:clean.category,status:clean.status,date_text:clean.date,notes:clean.notes,photo:clean.photo??null};
      const result=await supabase.from("bm_experiences").insert(intended).select("id").single();
      if(result.error?.code==="23505"){
        const row=assertResult(await supabase.from("bm_experiences").select("*").eq("id",newId).eq("relationship_id",relationshipId).eq("author_id",userId).maybeSingle());
        if(!row||row.note_title!==intended.note_title||row.category!==intended.category||row.status!==intended.status||(row.date_text??"")!==intended.date_text||(row.notes??"")!==intended.notes||(row.photo??null)!==intended.photo)throw new Error("This experience may already have saved with different details. Reopen it before retrying.");
      }else assertResult(result);
      markDirty("bm_experiences");
    }else{
      const intended={...base,entry_id:clean.entry_id,feeling:clean.feeling,notes:clean.notes};
      const result=await supabase.from("bm_experience_reviews").insert(intended).select("id").single();
      if(result.error?.code==="23505"){
        const row=assertResult(await supabase.from("bm_experience_reviews").select("*").eq("id",newId).eq("relationship_id",relationshipId).eq("author_id",userId).maybeSingle());
        if(!row||row.note_title!==intended.note_title||row.entry_id!==intended.entry_id||row.feeling!==intended.feeling||(row.notes??"")!==intended.notes)throw new Error("Feedback may already have saved. Reopen it before retrying.");
      }else assertResult(result);
      markDirty("bm_experience_reviews");
    }
  }
}
export type Note = Tables<"bm_notes">;
