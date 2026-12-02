import { useCallback, useRef, useState } from "react";
import { randomUUID } from "expo-crypto";
import { useBM } from "./provider";
import { useData } from "./data";
import { type Note, insertNote, noteJson, updateNote } from "./notes";

/**
 * Good Girl level: a 0–100 bar on her side of Us that ONLY He sets, with a slider.
 * One Husband-authored record {type:"good-girl-level", version:1, level, updated_at} (table
 * bm_good_girl_levels; author-only edits, both read). The provider's realtime channel re-reads it
 * on every change, so her bar moves about a second after he lets go of the slider.
 */
export const LEVEL_TYPE = "good-girl-level";
export type Level = { id: string; level: number; updated_at: string };

function parse(note: Pick<Note, "id" | "body" | "updated_at"> | undefined): Level | null {
  const x = noteJson(note?.body);
  if (!note || x?.type !== LEVEL_TYPE || typeof x.level !== "number") return null;
  return {
    id: note.id,
    level: Math.min(100, Math.max(0, Math.round(x.level))),
    updated_at: typeof x.updated_at === "string" ? x.updated_at : note.updated_at,
  };
}

/** His one level row (oldest wins if two devices ever raced to create it). */
function fromNotes(notes: Note[], husbandId: string | undefined) {
  const n = notes
    .filter((x) => x.author_id === husbandId && noteJson(x.body)?.type === LEVEL_TYPE)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  return parse(n);
}

export function levelTitle(level: number) {
  if (level >= 95) return "Flawless. Utterly his.";
  if (level >= 80) return "His perfect good girl";
  if (level >= 60) return "Very good girl";
  if (level >= 40) return "Good girl";
  if (level >= 20) return "Minding her manners";
  return "Brat in training";
}

export function useGoodGirlLevel() {
  const bm = useBM();
  const rid = bm.relationship?.relationship_id;
  const husbandId = bm.relationship?.members.find((m) => m.role === "husband")?.user_id;
  const canSet = bm.relationship?.role === "husband";
  const d = useData("records");
  const stored = fromNotes(d.notes, husbandId);
  const [live, setLive] = useState<Level | null>(null);
  const [error, setError] = useState("");
  // Whichever copy is newest wins: the shared snapshot or his own unsaved slider position.
  const current = live && (!stored || live.updated_at >= stored.updated_at) ? live : stored;

  // Saves are serialised; a newer value queued during a save is written right after it.
  const saving = useRef(false);
  const queued = useRef<number | null>(null);
  const createdId = useRef<string | null>(null);
  const currentRef = useRef(current);
  currentRef.current = current;
  // Never create a second level row before the stored one has been read.
  const readyRef = useRef(d.ready);
  readyRef.current = d.ready;
  const save = useCallback(
    async (level: number) => {
      const value = Math.min(100, Math.max(0, Math.round(level)));
      const uid = bm.session?.user.id;
      if (!canSet || !rid || !uid || !readyRef.current) return;
      const at = new Date().toISOString();
      setLive({
        id: currentRef.current?.id ?? createdId.current ?? "",
        level: value,
        updated_at: at,
      });
      if (saving.current) {
        queued.current = value;
        return;
      }
      saving.current = true;
      setError("");
      try {
        let next: number | null = value;
        while (next !== null) {
          const data = {
            type: LEVEL_TYPE,
            version: 1,
            level: next,
            updated_at: new Date().toISOString(),
          };
          const id = currentRef.current?.id || createdId.current;
          if (id) await updateNote(id, "Good Girl level", data);
          else {
            const fresh = randomUUID();
            await insertNote(rid, uid, fresh, "Good Girl level", data);
            createdId.current = fresh;
          }
          next = queued.current;
          queued.current = null;
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn’t save her level. Try again.");
      } finally {
        saving.current = false;
      }
    },
    [canSet, rid, bm.session?.user.id],
  );

  return {
    level: current?.level ?? null,
    updatedAt: current?.updated_at ?? null,
    canSet,
    save,
    error,
    loaded: d.ready,
  };
}
