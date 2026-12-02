import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "../bm-database";
import { assertResult, errorMessage, supabase } from "./client";

/**
 * Fantasy journal, notes board, post-sex recaps and comments (backend migrations
 * 20261010140000_brazenmallice_fantasy_journal and 20261010150000_brazenmallice_journal_recaps).
 * The drop-down options are NOT copied here — they come from bm_journal_menu() so they always
 * match the backend. Every write goes through an RPC; the tables are read-only for members.
 */
export type Role = "husband" | "wife";
export type MenuKey = "location" | "people" | "words" | "acts" | "positions" | "toys" | "extras";
export type MenuOption = { id: string | null; label: string; custom: boolean };
export type MenuCategory = {
  key: MenuKey;
  label: string;
  emoji: string;
  multi: boolean;
  entries: boolean;
  recaps: boolean;
  options: MenuOption[];
};
export type JournalMenu = {
  my_role: Role;
  inks: Record<Role, string>;
  ink_palette: string[];
  categories: MenuCategory[];
};
/** Location is a single pick; every other menu is a list. */
export type Scene = {
  location: string | null;
  people: string[];
  words: string[];
  acts: string[];
  positions: string[];
  toys: string[];
  extras: string[];
};
type Authored = {
  id: string;
  relationship_id: string;
  author_id: string | null;
  author_role: Role;
  created_at: string;
};
export type FantasyEntry = Authored &
  Omit<Scene, "toys" | "extras"> & { title: string; body: string; updated_at: string };
export type JournalNote = Authored & { body: string; updated_at: string };
export type RecapStatus = "pending" | "approved" | "changes_requested";
export type Recap = Authored &
  Scene & {
    happened_on: string;
    title: string;
    story: string;
    author_rating: number | null;
    duration_minutes: number | null;
    status: RecapStatus;
    revision: number;
    reviewer_id: string | null;
    reviewer_rating: number | null;
    reviewer_feedback: string;
    reviewed_at: string | null;
    updated_at: string;
  };
export type JournalComment = Authored & {
  entry_id: string | null;
  recap_id: string | null;
  note_id: string | null;
  body: string;
};
export type CommentTarget = { type: "entry" | "recap" | "note"; id: string };

type Row<R> = { Row: R; Insert: never; Update: never; Relationships: [] };
/** Replace (not intersect) the generated entries: generated RPC args can't express SQL nulls. */
type FantasyFunctions = {
  bm_journal_menu: { Args: Record<string, never>; Returns: Json };
  bm_journal_set_ink: { Args: { color: string }; Returns: Json };
  bm_journal_add_option: { Args: { category: MenuKey; label: string }; Returns: Json };
  bm_journal_delete_option: { Args: { option_id: string }; Returns: undefined };
  bm_journal_save_entry: {
    Args: { entry_id: string | null; title: string; body: string } & Omit<Scene, "toys" | "extras">;
    Returns: FantasyEntry;
  };
  bm_journal_delete_entry: { Args: { entry_id: string }; Returns: undefined };
  bm_journal_save_note: {
    Args: { note_id: string | null; body: string };
    Returns: JournalNote;
  };
  bm_journal_delete_note: { Args: { note_id: string }; Returns: undefined };
  bm_journal_save_recap: {
    Args: {
      recap_id: string | null;
      happened_on: string;
      title: string;
      story: string;
      rating: number | null;
      duration_minutes: number | null;
    } & Scene;
    Returns: Recap;
  };
  bm_journal_review_recap: {
    Args: {
      recap_id: string;
      approve: boolean;
      rating: number | null;
      feedback: string;
      expected_revision: number;
    };
    Returns: Recap;
  };
  bm_journal_delete_recap: { Args: { recap_id: string }; Returns: undefined };
  bm_journal_add_comment: {
    Args: { target_type: CommentTarget["type"]; target_id: string; body: string };
    Returns: JournalComment;
  };
  bm_journal_delete_comment: { Args: { comment_id: string }; Returns: undefined };
};
type FantasyDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      bm_journal_entries: Row<FantasyEntry>;
      bm_journal_notes: Row<JournalNote>;
      bm_journal_recaps: Row<Recap>;
      bm_journal_comments: Row<JournalComment>;
    };
    Functions: Omit<Database["public"]["Functions"], keyof FantasyFunctions> & FantasyFunctions;
  };
};
const client = supabase as unknown as SupabaseClient<FantasyDatabase>;

export const EMPTY_SCENE: Scene = {
  location: null,
  people: [],
  words: [],
  acts: [],
  positions: [],
  toys: [],
  extras: [],
};
export const LIMITS = { title: 160, body: 20000, note: 5000, comment: 2000, feedback: 5000 };

export async function journalMenu(): Promise<JournalMenu> {
  const raw = assertResult(await client.rpc("bm_journal_menu")) as unknown as JournalMenu | null;
  if (!raw || !raw.inks || !Array.isArray(raw.categories))
    throw new Error("The journal menu couldn’t be loaded. Pull to refresh and try again.");
  return { ...raw, ink_palette: raw.ink_palette ?? [] };
}
export async function setInk(color: string) {
  assertResult(await client.rpc("bm_journal_set_ink", { color }));
}
export async function addOption(category: MenuKey, label: string) {
  assertResult(await client.rpc("bm_journal_add_option", { category, label }));
}
export async function deleteOption(optionId: string) {
  assertResult(await client.rpc("bm_journal_delete_option", { option_id: optionId }));
}
export async function saveEntry(
  entryId: string | null,
  fields: { title: string; body: string },
  scene: Scene,
) {
  // Fantasies have no Toys/Extras menus; those are recap-only.
  const { location, people, words, acts, positions } = scene;
  return assertResult(
    await client.rpc("bm_journal_save_entry", {
      entry_id: entryId,
      ...fields,
      location,
      people,
      words,
      acts,
      positions,
    }),
  );
}
export async function deleteEntry(entryId: string) {
  assertResult(await client.rpc("bm_journal_delete_entry", { entry_id: entryId }));
}
export async function saveNote(noteId: string | null, body: string) {
  return assertResult(await client.rpc("bm_journal_save_note", { note_id: noteId, body }));
}
export async function deleteNote(noteId: string) {
  assertResult(await client.rpc("bm_journal_delete_note", { note_id: noteId }));
}
export async function saveRecap(
  recapId: string | null,
  fields: {
    happened_on: string;
    title: string;
    story: string;
    rating: number | null;
    duration_minutes: number | null;
  },
  scene: Scene,
) {
  return assertResult(
    await client.rpc("bm_journal_save_recap", { recap_id: recapId, ...fields, ...scene }),
  );
}
export async function reviewRecap(
  recapId: string,
  approve: boolean,
  rating: number | null,
  feedback: string,
  /** The revision the reviewer is looking at; the backend refuses if the author changed it since. */
  revision: number,
) {
  return assertResult(
    await client.rpc("bm_journal_review_recap", {
      recap_id: recapId,
      approve,
      rating,
      feedback,
      expected_revision: revision,
    }),
  );
}
export async function deleteRecap(recapId: string) {
  assertResult(await client.rpc("bm_journal_delete_recap", { recap_id: recapId }));
}
export async function addComment(target: CommentTarget, body: string) {
  return assertResult(
    await client.rpc("bm_journal_add_comment", {
      target_type: target.type,
      target_id: target.id,
      body,
    }),
  );
}
export async function deleteComment(commentId: string) {
  assertResult(await client.rpc("bm_journal_delete_comment", { comment_id: commentId }));
}

export type JournalData = {
  menu: JournalMenu | null;
  entries: FantasyEntry[];
  notes: JournalNote[];
  recaps: Recap[];
  comments: JournalComment[];
};
const EMPTY: JournalData = { menu: null, entries: [], notes: [], recaps: [], comments: [] };

/** Loads the whole journal for the current relationship. RLS already limits rows to the couple. */
export function useFantasyJournal(relationshipId: string | undefined) {
  const [data, setData] = useState<JournalData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const reload = useCallback(async () => {
    if (!relationshipId) return;
    const call = ++latest.current;
    try {
      const [menu, entries, notes, recaps, comments] = await Promise.all([
        journalMenu(),
        client
          .from("bm_journal_entries")
          .select("*")
          .eq("relationship_id", relationshipId)
          .order("created_at", { ascending: false })
          .limit(200),
        client
          .from("bm_journal_notes")
          .select("*")
          .eq("relationship_id", relationshipId)
          .order("created_at", { ascending: false })
          .limit(200),
        client
          .from("bm_journal_recaps")
          .select("*")
          .eq("relationship_id", relationshipId)
          .order("happened_on", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(200),
        client
          .from("bm_journal_comments")
          .select("*")
          .eq("relationship_id", relationshipId)
          .order("created_at", { ascending: true })
          .limit(1000),
      ]);
      if (call !== latest.current) return;
      setData({
        menu,
        entries: assertResult(entries) ?? [],
        notes: assertResult(notes) ?? [],
        recaps: assertResult(recaps) ?? [],
        comments: assertResult(comments) ?? [],
      });
      setError("");
    } catch (e) {
      if (call === latest.current) setError(errorMessage(e));
    } finally {
      if (call === latest.current) setLoading(false);
    }
  }, [relationshipId]);
  useEffect(() => {
    setData(EMPTY);
    setLoading(true);
  }, [relationshipId]);
  return { data, loading, error, reload };
}

export function commentsFor(comments: JournalComment[], target: CommentTarget) {
  return comments.filter((c) =>
    target.type === "entry"
      ? c.entry_id === target.id
      : target.type === "recap"
        ? c.recap_id === target.id
        : c.note_id === target.id,
  );
}
export function sceneOf(x: Partial<Scene>): Scene {
  return {
    location: x.location ?? null,
    people: x.people ?? [],
    words: x.words ?? [],
    acts: x.acts ?? [],
    positions: x.positions ?? [],
    toys: x.toys ?? [],
    extras: x.extras ?? [],
  };
}
export function picksIn(scene: Scene, key: MenuKey): string[] {
  return key === "location" ? (scene.location ? [scene.location] : []) : scene[key];
}
export function localToday() {
  return new Date().toLocaleDateString("en-CA");
}
export function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(value + "T12:00:00Z").toISOString().slice(0, 10) === value
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Ink: each partner's colour, nudged only as far as needed to stay readable on the card.      */
/* ------------------------------------------------------------------------------------------ */
type RGB = [number, number, number];
function hexToRgb(hex: string): RGB | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Theme colours are stored as "hsl(345 28% 8%)". */
function hslToRgb(value: string): RGB | null {
  const m = /hsla?\(\s*([\d.]+)\s*,?\s*([\d.]+)%\s*,?\s*([\d.]+)%/i.exec(value);
  if (!m) return null;
  const h = Number(m[1]) / 360,
    s = Number(m[2]) / 100,
    l = Number(m[3]) / 100;
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}
function luminance([r, g, b]: RGB) {
  const c = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}
function contrast(a: RGB, b: RGB) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const toHex = (rgb: RGB) =>
  "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** Returns the ink as-is when it reads well on `surface`, otherwise blends it toward white or black. */
export function readableInk(ink: string, surface: string, minContrast = 4.5) {
  const fg = hexToRgb(ink),
    bg = hslToRgb(surface) ?? hexToRgb(surface);
  if (!fg || !bg) return ink;
  if (contrast(fg, bg) >= minContrast) return ink;
  const toward: RGB = luminance(bg) < 0.5 ? [255, 255, 255] : [0, 0, 0];
  for (let t = 0.1; t <= 1; t += 0.1) {
    const mixed = fg.map((v, i) => v + (toward[i] - v) * t) as RGB;
    if (contrast(mixed, bg) >= minContrast) return toHex(mixed);
  }
  return toHex(toward);
}
