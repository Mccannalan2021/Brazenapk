import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { assertResult, errorMessage, supabase } from "./client";
import { type Note, insertNote, noteJson } from "./notes";

/**
 * Position library — "the circle" under Us (backend migration 20261017120000_brazenmallice_position_library).
 * 100 built-in positions plus the couple's own. Built-ins only appear once the wheel has drawn
 * them (see UNLOCK_NOTE below). Each partner marks a position wishlist / tried / no.
 * The backend never reveals a partner's "no": it arrives as an unsorted (null) partner mark.
 * Categories, colours and limits come from bm_positions_library() so they always match the backend.
 */
export type Role = "husband" | "wife";
export type Status = "wishlist" | "tried" | "no";
export type CategoryKey =
  | "restraint"
  | "impact"
  | "power"
  | "sensory"
  | "furniture"
  | "service"
  | "primal"
  | "tease";
export type Category = { key: CategoryKey; label: string; emoji: string; color: string };
export type Mark = { status: Status; rating: number | null; tried_on: string | null };
export type Position = {
  id: string;
  rank: number | null;
  name: string;
  category: CategoryKey;
  intensity: number;
  summary: string;
  safety: string;
  gear: string[];
  custom: boolean;
  created_by_me: boolean;
  mine: (Mark & { updated_at: string }) | null;
  partner: Mark | null;
  match: "both_wishlist" | "both_tried" | null;
  note_count: number;
};
export type PositionNote = {
  id: string;
  author_role: Role;
  mine: boolean;
  body: string;
  is_private: boolean;
  created_at: string;
  updated_at: string;
};
export type PositionDetail = Position & { notes: PositionNote[] };
export type Counts = {
  total: number;
  wishlist: number;
  tried: number;
  no: number;
  unsorted: number;
  matches: number;
  tried_together: number;
};
export type Library = {
  my_role: Role;
  inks: Record<Role, string>;
  categories: Category[];
  counts: Counts;
  positions: Position[];
};
export type CustomDraft = {
  name: string;
  category: CategoryKey;
  intensity: number;
  summary: string;
  safety: string;
  gear: string[];
};

export const STATUS_LABEL: Record<Status, string> = {
  wishlist: "Wishlist",
  tried: "Tried",
  no: "Not for me",
};
export const LIMITS = { name: 80, summary: 600, safety: 600, note: 2000, gear: 12 };

type PositionsDatabase = {
  public: {
    Tables: Record<string, never>;
    Views: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
    Functions: {
      bm_positions_library: { Args: Record<string, never>; Returns: unknown };
      bm_position_detail: { Args: { pos_id: string }; Returns: unknown };
      bm_position_set_status: {
        Args: {
          pos_id: string;
          new_status: Status | null;
          rating: number | null;
          tried_on: string | null;
        };
        Returns: unknown;
      };
      bm_position_save_note: {
        Args: { note_id: string | null; pos_id: string; note_text: string; private_note: boolean };
        Returns: unknown;
      };
      bm_position_delete_note: { Args: { note_id: string }; Returns: undefined };
      bm_position_save_custom: {
        Args: {
          pos_id: string | null;
          name: string;
          category: CategoryKey;
          intensity: number;
          summary: string;
          safety: string;
          gear: string[];
        };
        Returns: unknown;
      };
      bm_position_delete_custom: { Args: { pos_id: string }; Returns: undefined };
    };
  };
};
const client = supabase as unknown as SupabaseClient<PositionsDatabase>;

export async function loadLibrary(): Promise<Library> {
  const raw = assertResult(await client.rpc("bm_positions_library")) as Library | null;
  if (!raw || !Array.isArray(raw.positions) || !Array.isArray(raw.categories))
    throw new Error("The circle couldn’t be loaded. Pull to refresh and try again.");
  return raw;
}
export async function loadDetail(id: string): Promise<PositionDetail> {
  const raw = assertResult(
    await client.rpc("bm_position_detail", { pos_id: id }),
  ) as PositionDetail | null;
  if (!raw?.id) throw new Error("That position couldn’t be opened. Try again.");
  return { ...raw, notes: raw.notes ?? [] };
}
export async function setStatus(
  id: string,
  status: Status | null,
  rating: number | null = null,
  triedOn: string | null = null,
): Promise<Position> {
  return assertResult(
    await client.rpc("bm_position_set_status", {
      pos_id: id,
      new_status: status,
      rating,
      tried_on: triedOn,
    }),
  ) as Position;
}
export async function saveNote(
  noteId: string | null,
  positionId: string,
  text: string,
  isPrivate: boolean,
) {
  if (!text.trim()) throw new Error("Write something first.");
  assertResult(
    await client.rpc("bm_position_save_note", {
      note_id: noteId,
      pos_id: positionId,
      note_text: text,
      private_note: isPrivate,
    }),
  );
}
export async function deleteNote(noteId: string) {
  assertResult(await client.rpc("bm_position_delete_note", { note_id: noteId }));
}
export async function saveCustom(id: string | null, d: CustomDraft) {
  if (!d.name.trim()) throw new Error("Give it a name first.");
  assertResult(
    await client.rpc("bm_position_save_custom", {
      pos_id: id,
      name: d.name,
      category: d.category,
      intensity: d.intensity,
      summary: d.summary,
      safety: d.safety,
      gear: d.gear,
    }),
  );
}
export async function deleteCustom(id: string) {
  assertResult(await client.rpc("bm_position_delete_custom", { pos_id: id }));
}

/** Library state with an optimistic status update that rolls back if the server refuses. */
export function usePositions() {
  const [lib, setLib] = useState<Library | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const reload = useCallback(async () => {
    try {
      const next = await loadLibrary();
      if (!alive.current) return;
      setLib(next);
      setError("");
    } catch (e) {
      if (alive.current) setError(errorMessage(e));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  /** Replace one position (e.g. with the server's answer) and recount. */
  const put = useCallback((p: Position) => {
    setLib((cur) =>
      cur
        ? withCounts({ ...cur, positions: cur.positions.map((x) => (x.id === p.id ? p : x)) })
        : cur,
    );
  }, []);

  const mark = useCallback(
    async (
      p: Position,
      status: Status | null,
      rating: number | null = null,
      triedOn: string | null = null,
    ) => {
      const optimistic: Position = {
        ...p,
        mine: status
          ? {
              status,
              rating: status === "tried" ? rating : null,
              tried_on: status === "tried" ? triedOn : null,
              updated_at: new Date().toISOString(),
            }
          : null,
      };
      optimistic.match = matchOf(optimistic);
      put(optimistic);
      try {
        const saved = await setStatus(p.id, status, rating, triedOn);
        put(saved);
        return saved;
      } catch (e) {
        put(p);
        throw e;
      }
    },
    [put],
  );
  return { lib, error, loading, reload, put, mark };
}

/**
 * The wheel: built-in positions stay hidden until a spin draws them, then they're unlocked for
 * both partners for good. Each unlock is one bm_notes row
 * {type:"position-unlock", version:1, position_id, name, category}. Its id is derived from
 * relationship + position, so a retry, a second device or both partners drawing the same one
 * land on the same row (23505 = already unlocked). bm_notes has no delete policy, so unlocks
 * are permanent. Positions the couple added themselves are always unlocked.
 */
export const UNLOCK_NOTE = "position-unlock";
export type Unlock = { at: string; by: string | null };

export function unlockData(body: string | null | undefined) {
  const x = noteJson(body);
  if (x?.type !== UNLOCK_NOTE || typeof x.position_id !== "string") return null;
  return { position_id: x.position_id, name: typeof x.name === "string" ? x.name : "" };
}

/** Every unlock in the shared notes, keyed by position (the earliest draw wins). */
export function unlocksFrom(notes: Note[]) {
  const out = new Map<string, Unlock>();
  for (const n of notes) {
    const d = unlockData(n.body);
    if (!d) continue;
    const prev = out.get(d.position_id);
    if (!prev || n.created_at < prev.at)
      out.set(d.position_id, { at: n.created_at, by: n.author_id });
  }
  return out;
}

/** A UUID derived from relationship + position (SHA-256, version/variant bits set). */
async function unlockId(rid: string, positionId: string) {
  const hex = await digestStringAsync(
    CryptoDigestAlgorithm.SHA256,
    UNLOCK_NOTE + "|" + rid + "|" + positionId,
  );
  const s = hex.slice(0, 32).split("");
  s[12] = "5";
  s[16] = ((parseInt(s[16], 16) & 0x3) | 0x8).toString(16);
  const j = s.join("");
  return `${j.slice(0, 8)}-${j.slice(8, 12)}-${j.slice(12, 16)}-${j.slice(16, 20)}-${j.slice(20)}`;
}

export async function saveUnlock(rid: string, uid: string, p: Position) {
  await insertNote(rid, uid, await unlockId(rid, p.id), p.name, {
    type: UNLOCK_NOTE,
    version: 1,
    position_id: p.id,
    name: p.name,
    category: p.category,
  });
}

/** What's unlocked (custom ones always), what the wheel can still draw, and counts over the unlocked. */
export function circleOf(lib: Library, unlocks: Map<string, Unlock>) {
  const unlocked = lib.positions.filter((p) => p.custom || unlocks.has(p.id));
  const pool = lib.positions.filter((p) => !p.custom && !unlocks.has(p.id));
  const builtIns = lib.positions.filter((p) => !p.custom).length;
  const n = (f: (p: Position) => boolean) => unlocked.filter(f).length;
  return {
    unlocked,
    pool,
    builtIns,
    drawn: builtIns - pool.length,
    counts: {
      wishlist: n((p) => p.mine?.status === "wishlist"),
      tried: n((p) => p.mine?.status === "tried"),
      unsorted: n((p) => !p.mine),
      matches: n((p) => p.match === "both_wishlist"),
    },
  };
}

function matchOf(p: Position): Position["match"] {
  const a = p.mine?.status;
  const b = p.partner?.status;
  if (a && a === b && a === "wishlist") return "both_wishlist";
  if (a && a === b && a === "tried") return "both_tried";
  return null;
}
function withCounts(l: Library): Library {
  const ps = l.positions;
  const n = (f: (p: Position) => boolean) => ps.filter(f).length;
  return {
    ...l,
    counts: {
      total: ps.length,
      wishlist: n((p) => p.mine?.status === "wishlist"),
      tried: n((p) => p.mine?.status === "tried"),
      no: n((p) => p.mine?.status === "no"),
      unsorted: n((p) => !p.mine),
      matches: n((p) => p.match === "both_wishlist"),
      tried_together: n((p) => p.match === "both_tried"),
    },
  };
}
