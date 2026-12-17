import { useCallback, useEffect } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "./client";
import { memberName, useBM } from "./provider";
import { queryClient } from "./query";

/**
 * The BDSM library (contract B8, every couple): eleven sections of ideas with steps, safety
 * notes and softer/harder variants; the couple's own entries, favourites, Our Toy Box, dice,
 * one-tap prefilled editors and "send to partner". Positions are the ones won in the Circle.
 * Reads are cached per couple without polling; writes and realtime (favourites, toy box) re-read.
 */
export type Section = {
  key: string;
  label: string;
  blurb: string;
  count: number;
  locked: number | null;
};
export type ForWhom = "her" | "him" | "both";
export type Card = {
  id: string;
  section: string;
  category: string;
  name: string;
  description: string;
  intensity: number;
  for_whom: ForWhom;
  time_needed: string;
  gear: string[];
  custom: boolean;
  mine: boolean;
  favourite: boolean;
  partner_favourite: boolean;
  in_toy_box: boolean;
};
export type Entry = Card & {
  steps: string[];
  safety: string;
  softer: string;
  harder: string;
  suggested_points: number | null;
  suggested_repeat: string | null;
  toy_box: { id: string; notes: string } | null;
};
/** A row of Our Toy Box as read from the table (`added_by` is a user id). */
export type Toy = {
  id: string;
  entry_id: string | null;
  name: string;
  notes: string;
  added_by: string | null;
  created_at: string;
};
export type Roll = { die: string; from_toy_box: boolean; entry: Card | null };
export type Show = "" | "favourites" | "partner_favourites" | "toy_box" | "custom";
export type Term = { term: string; meaning: string };
export type Filters = {
  /** One section key, or "" for every section. */
  section: string;
  search: string;
  /** 1–5. */
  maxIntensity: number;
  forWhom: "" | "her" | "him";
  show: Show;
};
export type PrefillTarget = "demand" | "task" | "reward" | "favour" | "penance" | "fantasy";

export const PAGE = 40;
export const HEAT = ["", "Gentle", "Playful", "Spicy", "Intense", "Wicked"];
export const FOR_WHOM: Record<string, string> = {
  her: "For her",
  him: "For him",
  both: "For both",
};
/** Sections that can't hold the couple's own entries here (their own positions live in the Circle). */
export const NO_CUSTOM = new Set(["positions"]);
/** The dice the server rolls (contract B8), the first three by default. */
export const DICE = [
  { key: "acts", label: "Act" },
  { key: "toys_gear", label: "Toy" },
  { key: "positions", label: "Position" },
  { key: "dom_scenes", label: "Scene" },
  { key: "sub_plays", label: "Sub play" },
  { key: "rituals", label: "Ritual" },
  { key: "aftercare", label: "Aftercare" },
];
export const DEFAULT_DICE = ["acts", "toys_gear", "positions"];

/** Aftercare and Safety & Consent call their variants Lighter / Fuller. */
export const variantLabels = (section: string) =>
  section === "aftercare" || section === "safety"
    ? { softer: "Lighter", harder: "Fuller" }
    : { softer: "Softer", harder: "Harder" };

// The generated types don't list the library yet; these calls are typed here instead.
const untyped = supabase as unknown as SupabaseClient;
async function call<T>(name: string, args?: Record<string, unknown>) {
  const r = await untyped.rpc(name, args);
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export const sections = () => call<Section[]>("bm_library_sections");
async function browse(f: Partial<Filters>, offset: number, rows = PAGE) {
  const r = await call<{ total: number; entries: Card[] } | null>("bm_library", {
    section: f.section || null,
    search: f.search?.trim() || null,
    max_intensity: f.maxIntensity ?? 5,
    for_whom: f.forWhom || null,
    show: f.show || null,
    offset_rows: offset,
    max_rows: rows,
  });
  // An empty answer is an empty page, never a crash.
  return { total: r?.total ?? 0, entries: r?.entries ?? [] };
}
export const entry = (id: string) => call<Entry>("bm_library_entry", { entry_id: id });
export const favourite = (id: string, on: boolean) =>
  call<boolean>("bm_library_favourite", { entry_id: id, favourite: on });
/** Adds (owned) or takes out a library toy (`entry_id`) or a toy of their own (`name`). */
export const toyBoxSet = (args: {
  entry_id?: string;
  name?: string;
  owned: boolean;
  notes?: string;
}) =>
  call<unknown>("bm_toy_box_set", {
    entry_id: args.entry_id ?? null,
    name: args.name ?? null,
    owned: args.owned,
    notes: args.notes ?? "",
  });
export const prefill = (id: string, target: PrefillTarget) =>
  call<Record<string, unknown>>("bm_library_prefill", { entry_id: id, target });
export const send = (id: string, note: string) =>
  call<boolean>("bm_library_send", { entry_id: id, note: note.trim() });
export const roll = (dice: string[], maxIntensity: number) =>
  call<Roll[]>("bm_library_roll", { dice, max_intensity: maxIntensity });
export const saveCustom = (e: {
  entry_id: string;
  section: string;
  category: string;
  name: string;
  description: string;
  intensity: number;
  for_whom: ForWhom;
  time_needed: string;
  gear: string[];
  steps: string[];
  safety: string;
  softer: string;
  harder: string;
}) => call<Card>("bm_library_save_custom", e);
export const deleteCustom = (id: string) =>
  call<boolean>("bm_library_delete_custom", { entry_id: id });

/** Every query of this couple's library starts with this key. */
function useScope() {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  return { uid, rid, key: ["bm", uid, rid, "library"] as const, enabled: !!uid && !!rid };
}
// The library changes only when someone writes to it: no polling, re-read after writes.
const CACHED = { staleTime: 5 * 60_000, refetchInterval: false as const };
// "That idea is gone." / "Spin the wheel…" won't change on a retry.
const retry = (n: number, e: Error) =>
  n < 2 && !/gone|spin the wheel|not authorized/i.test(e.message);

/** Custom library cards expose server-computed ownership within a two-person space. */
export function useLibraryAuthors() {
  const { relationship, session } = useBM();
  const uid = session?.user.id ?? "";
  const partner = relationship?.members.find(m => m.user_id !== uid);
  return {
    mine: memberName(relationship, uid),
    partner: partner ? memberName(relationship, partner.user_id) : "Partner",
  };
}

export function useGuidedLibrary(browsing: boolean) {
  const s = useScope();
  return useQuery({
    queryKey: [...s.key, "guided"],
    enabled: s.enabled && browsing,
    retry,
    queryFn: async () => {
      const cards: Card[] = [];
      while (cards.length < 500) {
        const page = await browse({ section: "rituals", show: "custom", search: "Guided Play" }, cards.length, 200);
        cards.push(...page.entries);
        if (!page.entries.length || cards.length >= page.total) break;
      }
      return cards;
    },
  });
}

export function useSections() {
  const s = useScope();
  return useQuery({
    queryKey: [...s.key, "sections"],
    queryFn: sections,
    enabled: s.enabled,
    ...CACHED,
  });
}

/** One filtered list, paged as it scrolls. */
export function useBrowse(f: Filters, enabled = true) {
  const s = useScope();
  return useInfiniteQuery({
    queryKey: [...s.key, "browse", f],
    queryFn: ({ pageParam }) => browse(f, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const n = pages.reduce((sum, p) => sum + p.entries.length, 0);
      return last.entries.length && n < last.total ? n : undefined;
    },
    enabled: s.enabled && enabled,
    ...CACHED,
  });
}

/** Every entry of one section in one read (up to 200), for pickers that draw from it. */
export function useSectionEntries(section: string, enabled = true) {
  const s = useScope();
  return useQuery({
    queryKey: [...s.key, "section-all", section],
    queryFn: async () => (await browse({ section }, 0, 200)).entries,
    enabled: s.enabled && enabled,
    retry,
    ...CACHED,
  });
}

export function useEntry(id: string | null) {
  const s = useScope();
  return useQuery({
    queryKey: [...s.key, "entry", id],
    queryFn: () => entry(id!),
    enabled: s.enabled && !!id,
    retry,
    ...CACHED,
  });
}

export function useToyBox(enabled = true) {
  const s = useScope();
  return useQuery({
    queryKey: [...s.key, "toy-box"],
    queryFn: async () => {
      const r = await untyped
        .from("bm_toy_box")
        .select("id, entry_id, name, notes, added_by, created_at")
        .eq("relationship_id", s.rid)
        .order("name");
      if (r.error) throw new Error(r.error.message);
      return (r.data ?? []) as Toy[];
    },
    enabled: s.enabled && enabled,
    ...CACHED,
  });
}

/** The 277 kink terms, in plain words (the same for everyone). */
export function useGlossary(enabled: boolean) {
  const s = useScope();
  return useQuery({
    queryKey: ["bm", s.uid, "glossary"],
    queryFn: async () => {
      const r = await supabase.from("bm_library_glossary").select("term, meaning").order("term");
      if (r.error) throw new Error(r.error.message);
      return (r.data ?? []) as Term[];
    },
    enabled: !!s.uid && enabled,
    staleTime: Infinity,
    refetchInterval: false,
  });
}

/**
 * Every idea of one section for her or him (the editors' "Need ideas?" sheet filters these on the
 * device). Kept under its own key so library writes don't re-read hundreds of ideas.
 */
export function useIdeas(section: string, forWhom: "her" | "him", enabled: boolean) {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  return useQuery({
    queryKey: ["bm", uid, rid, "ideas", section, forWhom],
    queryFn: async () => {
      const all: Card[] = [];
      for (let page = 0; page < 10; page++) {
        const r = await browse({ section, forWhom }, all.length, 200);
        all.push(...r.entries);
        if (!r.entries.length || all.length >= r.total) break;
      }
      return all;
    },
    enabled: !!uid && !!rid && enabled,
    ...CACHED,
  });
}

/** Re-reads whatever library data is on screen (after a write). */
export type LibraryPart = "sections" | "browse" | "entry" | "toy-box";
/**
 * Re-reads the library data a write touched (all of it by default). Favourites need only lists and
 * the open idea; the section counts change only with their own ideas.
 */
export function useRefreshLibrary() {
  const s = useScope();
  return useCallback(
    (parts?: LibraryPart[]) =>
      parts
        ? Promise.all(
            parts.map((p) =>
              queryClient.invalidateQueries({ queryKey: ["bm", s.uid, s.rid, "library", p] }),
            ),
          )
        : queryClient.invalidateQueries({ queryKey: ["bm", s.uid, s.rid, "library"] }),
    [s.uid, s.rid],
  );
}

/**
 * While the library is open: the partner's favourites and toy box changes show up live. Our own
 * writes already re-read what they touched, so their echoes are skipped.
 */
export function useLibraryLive() {
  const s = useScope();
  const refresh = useRefreshLibrary();
  useEffect(() => {
    if (!s.enabled) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const pending = new Set<LibraryPart>();
    const bump = (parts: LibraryPart[]) => {
      parts.forEach((p) => pending.add(p));
      if (!timer)
        timer = setTimeout(() => {
          timer = null;
          const next = [...pending];
          pending.clear();
          void refresh(next);
        }, 400);
    };
    const mine = (row: unknown, key: string) =>
      !!row && (row as Record<string, unknown>)[key] === s.uid;
    const filter = "relationship_id=eq." + s.rid;
    const channel = supabase
      .channel("bm-library:" + s.rid + ":" + Math.random().toString(36).slice(2))
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "bm_library_favourites", filter },
        (e) => {
          if (!mine(e.new, "user_id") && !mine(e.old, "user_id")) bump(["browse", "entry"]);
        },
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "bm_toy_box", filter }, (e) => {
        if (!mine(e.new, "added_by")) bump(["browse", "entry", "toy-box"]);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [s.enabled, s.uid, s.rid, refresh]);
}
