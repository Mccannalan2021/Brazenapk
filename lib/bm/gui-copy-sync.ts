import { supabase, assertResult } from "./client";
import { parseGuiCopy } from "./gui-copy-rules";
export type GuiCopy = Record<string, string>;
export type GuiCopyDraft = { copy: GuiCopy; dirty: boolean };
export function decodeGuiCopyDraft(raw: string | null): GuiCopyDraft {
  if (!raw) return { copy: {}, dirty: false };
  try {
    const obj = JSON.parse(raw);
    if (obj?.version === 1 && typeof obj.dirty === "boolean")
      return { copy: parseGuiCopy(JSON.stringify(obj.copy)), dirty: obj.dirty };
  } catch { /* fall back to the legacy format */ }
  return { copy: parseGuiCopy(raw), dirty: true };
}
export const encodeGuiCopyDraft = (draft: GuiCopyDraft) => JSON.stringify({ version: 1, ...draft });
export async function fetchGuiCopy(uid: string, rid: string): Promise<GuiCopy | null> {
  const row = assertResult(await supabase.from("bm_gui_copy").select("overrides")
    .eq("user_id", uid).eq("relationship_id", rid).maybeSingle());
  return row ? parseGuiCopy(JSON.stringify(row.overrides)) : null;
}
export async function uploadGuiCopy(uid: string, rid: string, copy: GuiCopy) {
  const row = assertResult(await supabase.from("bm_gui_copy").upsert({
    user_id: uid, relationship_id: rid, overrides: copy,
  }, { onConflict: "user_id,relationship_id" }).select("user_id").single());
  if (!row || row.user_id !== uid) throw new Error("Supabase did not confirm the save.");
}
