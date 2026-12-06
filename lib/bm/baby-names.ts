import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "./client";
import { useBM } from "./provider";
import { dataKey, queryClient } from "./query";
import { usePoll } from "./poll";
import { HOST_NAME } from "./host-name";
import type { Json } from "../bm-database";
import type { Persona } from "./persona";

/**
 * Baby names (Family planning → Baby names; backend contract "baby names"): each of you adds
 * girl and boy names and hearts or passes every name in secret. A name you both heart is a match
 * and joins your catalog with Scott's name page, a numerology name stone and, once pregnancy
 * tracking has a due date, the baby's birthstone, flower and star sign. Each of you secretly crowns
 * one girl and one boy match; the same crown from both of you means it's decided.
 * Votes and crowns stay private. A personal duel deliberately shares only the selected hearted
 * candidates for that session; the board still never sends either partner's votes.
 * One board read per screen (polled while it's in front); realtime re-reads it on matches, names
 * and notes. Votes update the cached board straight away and save in order behind it.
 */
export type Gender = "girl" | "boy";
export type Vote = "heart" | "pass";
export type NameStone = {
  number: number;
  master: boolean;
  title: string;
  stone: string;
  colour: string;
  day: string;
  planet: string;
};
/** Scott's name page: exactly what bm-host writes and bm_baby_name_details_save keeps. */
export type NamePage = {
  meaning: string;
  origin: string;
  pronunciation: string;
  vibe: string;
  popularity: string;
  fun_fact: string;
  scott_says: string;
  nicknames: string[];
  famous: string[];
  personality: string[];
  middle_names: string[];
  sibling_names: string[];
};
export type NameMatch = {
  matched_at: string;
  first_matched_at: string;
  decided_at: string | null;
  has_details: boolean;
  /** Only on the name page (bm_baby_name_card), never on the board. */
  details: NamePage | null;
  details_at: string | null;
};
export type BabyName = {
  id: string;
  name: string;
  gender: Gender;
  origin: string;
  meaning: string;
  built_in: boolean;
  added_by: "me" | "partner" | null;
  /** Your own secret vote. The partner's is never sent. */
  mine: Vote | null;
  my_crown: boolean;
  match: NameMatch | null;
  notes: number;
  partner_note: boolean;
  numerology: NameStone | null;
  created_at: string;
};
export type BabyDue = {
  due_date: string;
  month: string;
  birthstone: string;
  also: string[];
  flower: string;
  zodiac: string;
  zodiac_symbol: string;
};
export type Board = {
  suggestions: { girls: boolean; boys: boolean };
  due: BabyDue | null;
  decided: Record<Gender, { id: string; name: string } | null>;
  /** Deck order: still to vote first, then the ones you voted on, newest vote first. */
  names: BabyName[];
};
export type NameNote = {
  id: string;
  mine: boolean;
  author_role: "husband" | "wife" | null;
  body: string;
  is_private: boolean;
  created_at: string;
  updated_at: string;
};
export type NameCard = { name: BabyName; notes: NameNote[]; due: BabyDue | null };

export const NOTE_MAX = 1000;
export const NAME_MAX = 40;
export const GENDER_LABEL: Record<Gender, string> = { girl: "Girl", boy: "Boy" };

/* ───────────────────────────── Reading the server's answers ───────────────────────────── */

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strs = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
const role = (v: unknown): NameNote["author_role"] => (v === "husband" || v === "wife" ? v : null);

export function parsePage(v: unknown): NamePage | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const x = obj(v);
  return {
    meaning: str(x.meaning),
    origin: str(x.origin),
    pronunciation: str(x.pronunciation),
    vibe: str(x.vibe),
    popularity: str(x.popularity),
    fun_fact: str(x.fun_fact),
    scott_says: str(x.scott_says),
    nicknames: strs(x.nicknames),
    famous: strs(x.famous),
    personality: strs(x.personality),
    middle_names: strs(x.middle_names),
    sibling_names: strs(x.sibling_names),
  };
}
function parseStone(v: unknown): NameStone | null {
  const x = obj(v);
  if (typeof x.number !== "number") return null;
  return {
    number: x.number,
    master: x.master === true,
    title: str(x.title),
    stone: str(x.stone),
    colour: str(x.colour),
    day: str(x.day),
    planet: str(x.planet),
  };
}
function parseMatch(v: unknown): NameMatch | null {
  const x = obj(v);
  const at = str(x.matched_at);
  if (!at) return null;
  const details = parsePage(x.details);
  return {
    matched_at: at,
    first_matched_at: str(x.first_matched_at) || at,
    decided_at: str(x.decided_at) || null,
    has_details: x.has_details === true || !!details,
    details,
    details_at: str(x.details_at) || null,
  };
}
export function parseName(v: unknown): BabyName | null {
  const x = obj(v);
  const id = str(x.id);
  const name = str(x.name);
  const gender = x.gender === "girl" || x.gender === "boy" ? x.gender : null;
  if (!id || !name || !gender) return null;
  return {
    id,
    name,
    gender,
    origin: str(x.origin),
    meaning: str(x.meaning),
    built_in: x.built_in === true,
    added_by: x.added_by === "me" || x.added_by === "partner" ? x.added_by : null,
    mine: x.mine === "heart" || x.mine === "pass" ? x.mine : null,
    my_crown: x.my_crown === true,
    match: parseMatch(x.match),
    notes: typeof x.notes === "number" ? x.notes : 0,
    partner_note: x.partner_note === true,
    numerology: parseStone(x.numerology),
    created_at: str(x.created_at),
  };
}
function parseDue(v: unknown): BabyDue | null {
  const x = obj(v);
  if (!str(x.due_date)) return null;
  return {
    due_date: str(x.due_date),
    month: str(x.month),
    birthstone: str(x.birthstone),
    also: strs(x.also),
    flower: str(x.flower),
    zodiac: str(x.zodiac),
    zodiac_symbol: str(x.zodiac_symbol),
  };
}
const pick = (v: unknown) => {
  const x = obj(v);
  return str(x.id) && str(x.name) ? { id: str(x.id), name: str(x.name) } : null;
};
export function parseBoard(v: unknown): Board {
  const x = obj(v);
  if (!Array.isArray(x.names)) throw new Error("Your baby names didn’t load. Try again.");
  const decided = obj(x.decided);
  return {
    suggestions: {
      girls: obj(x.suggestions).girls === true,
      boys: obj(x.suggestions).boys === true,
    },
    due: parseDue(x.due),
    decided: { girl: pick(decided.girl), boy: pick(decided.boy) },
    names: x.names.map(parseName).filter((n): n is BabyName => !!n),
  };
}
function parseCard(v: unknown): NameCard {
  const x = obj(v);
  const name = parseName(x.name);
  if (!name) throw new Error("That name didn’t open. Try again.");
  return {
    name,
    notes: (Array.isArray(x.notes) ? x.notes : [])
      .map((raw) => {
        const n = obj(raw);
        return {
          id: str(n.id),
          mine: n.mine === true,
          author_role: role(n.author_role),
          body: str(n.body),
          is_private: n.is_private === true,
          created_at: str(n.created_at),
          updated_at: str(n.updated_at),
        };
      })
      .filter((n) => !!n.id),
    due: parseDue(x.due),
  };
}

/* ───────────────────────────── Talking to the server ───────────────────────────── */

const NOT_READY = "Baby names arrives with the next update — check back soon.";
/** Staging and production get the game with the next backend Publish. */
function notReady(error: { code?: string; message?: string }) {
  return (
    error.code === "PGRST202" || /could not find the function.*bm_baby/i.test(error.message ?? "")
  );
}
/** The server's own words (they're written for people). */
async function rpc<T>(
  p: PromiseLike<{ data: T; error: { message: string; code?: string } | null }>,
): Promise<T> {
  const r = await p;
  if (r.error) throw new Error(notReady(r.error) ? NOT_READY : r.error.message);
  return r.data;
}

export async function addName(name: string, gender: Gender) {
  const x = obj(await rpc(supabase.rpc("bm_baby_name_add", { name: name.trim(), gender })));
  const n = parseName(x.name);
  if (!n) throw new Error("That name wasn’t confirmed. Pull your list again before retrying.");
  return { name: n, created: x.created === true, just_matched: x.just_matched === true };
}
/** `null` takes your vote back. */
export async function voteName(id: string, vote: Vote | null) {
  const x = obj(
    await rpc(supabase.rpc("bm_baby_name_vote", { name_id: id, vote: vote as unknown as string })),
  );
  const n = parseName(x.name);
  if (!n) throw new Error("Your vote wasn’t confirmed. Try again.");
  return { name: n, just_matched: x.just_matched === true };
}
export async function crownName(id: string, crowned: boolean) {
  const x = obj(await rpc(supabase.rpc("bm_baby_name_crown", { name_id: id, crowned })));
  const n = parseName(x.name);
  if (!n) throw new Error("Your crown wasn’t confirmed. Try again.");
  return { name: n, just_decided: x.just_decided === true };
}
export async function removeName(id: string) {
  await rpc(supabase.rpc("bm_baby_name_remove", { name_id: id }));
}
/** Built-in ideas, per person and per gender. Leave one out to keep it as it is. */
export async function suggestNames(change: { girls?: boolean; boys?: boolean }) {
  await rpc(supabase.rpc("bm_baby_names_suggest", change));
}
export async function saveNote(
  noteId: string | null,
  nameId: string,
  body: string,
  isPrivate: boolean,
) {
  await rpc(
    supabase.rpc("bm_baby_name_note_save", {
      note_id: noteId as unknown as string,
      name_id: nameId,
      body: body.trim(),
      private_note: isPrivate,
    }),
  );
}
export async function deleteNote(noteId: string) {
  await rpc(supabase.rpc("bm_baby_name_note_delete", { note_id: noteId }));
}

/** The name is no longer a match (one of you took a heart back while Scott was writing). */
export class NoLongerMatchError extends Error {}
/**
 * Scott writes a name page (bm-host mode "baby_name"); the app saves it. `cached` = a page was
 * already saved (fresh pages under 5 minutes old always come back cached).
 */
export async function askScott(nameId: string, refresh = false, persona?: Persona) {
  const result = await supabase.functions.invoke("bm-host", {
    body: {
      mode: "baby_name",
      name_id: nameId,
      ...(refresh ? { refresh: true } : {}),
      // Isabel writes it when that's the user's pick (bm-host persona).
      ...(persona === "isabel" ? { persona } : {}),
    },
  });
  if (result.error) {
    const err = result.error as { name?: string; context?: unknown };
    if (err.context instanceof Response) {
      const status = err.context.status;
      let detail = "";
      try {
        detail = ((await err.context.json()) as { error?: string })?.error ?? "";
      } catch {
        // Not JSON.
      }
      if (status === 409)
        throw new NoLongerMatchError("You’re not both hearting this one any more.");
      if (status === 403) throw new Error("That name isn’t in your game any more.");
      if (status === 429) throw new Error(HOST_NAME + " is busy. Try again in a minute.");
      if (status === 404 || status === 503)
        throw new Error(
          HOST_NAME + " can’t write name pages yet — the rest of the name is all here.",
        );
      throw new Error(detail || HOST_NAME + " couldn’t answer. Try again.");
    }
    throw new Error(HOST_NAME + " couldn’t be reached. Check your connection and try again.");
  }
  const data = obj(result.data);
  return {
    details: parsePage(data.details),
    cached: data.cached === true,
    refused: data.refused === true,
  };
}
export async function savePage(nameId: string, details: NamePage) {
  const n = parseName(
    await rpc(
      supabase.rpc("bm_baby_name_details_save", {
        name_id: nameId,
        details: details as unknown as Json,
      }),
    ),
  );
  if (!n) throw new Error("The name page wasn’t saved. Try again.");
  return n;
}

/* ───────────────────────────── Hooks and the cached board ───────────────────────────── */

function useScope() {
  const bm = useBM();
  return { uid: bm.session?.user.id ?? "", rid: bm.relationship?.relationship_id ?? "" };
}
const boardKey = (uid: string, rid: string) => dataKey(uid, rid, "babyNames");
const cardKey = (uid: string, rid: string, id: string) => dataKey(uid, rid, "babyName:" + id);
const isCardKey = (uid: string, rid: string) => (key: readonly unknown[]) =>
  key[0] === "bm" &&
  key[1] === uid &&
  key[2] === rid &&
  typeof key[3] === "string" &&
  key[3].startsWith("babyName:");

/** Realtime keeps the board fresh between reconciliation reads. */
export function useBabyNames(active = true, live = false) {
  const s = useScope();
  const key = boardKey(s.uid, s.rid);
  const poll = usePoll(live ? 120_000 : 30_000, () => {
    if (!active) return;
    // Coming back to the screen: catch up if the board is 45 s old or something marked it dirty.
    void queryClient.refetchQueries(
      {
        queryKey: key,
        exact: true,
        predicate: (q) => q.state.isInvalidated || q.state.dataUpdatedAt < Date.now() - 45_000,
      },
      { cancelRefetch: false },
    );
  });
  return useQuery({
    queryKey: key,
    enabled: !!s.uid && !!s.rid && active,
    refetchInterval: poll,
    queryFn: async () => parseBoard(await rpc(supabase.rpc("bm_baby_names_board"))),
  });
}

/** One name page with its notes. Read each time it opens; realtime keeps it current. */
export function useNameCard(id: string | null) {
  const s = useScope();
  return useQuery({
    queryKey: cardKey(s.uid, s.rid, id ?? ""),
    enabled: !!s.uid && !!s.rid && !!id,
    staleTime: 0,
    refetchInterval: false,
    queryFn: async () => parseCard(await rpc(supabase.rpc("bm_baby_name_card", { name_id: id! }))),
  });
}

/** Cache tools for the screen: patch the board, re-read it, re-read open name pages. */
export function useBabyNamesCache() {
  const s = useScope();
  const key = boardKey(s.uid, s.rid);
  return {
    /** Put a name the server just answered with in its deck position. */
    place(n: BabyName) {
      queryClient.setQueryData<Board>(key, (b) => (b ? { ...b, names: placeName(b.names, n) } : b));
    },
    setSuggestions(next: Board["suggestions"]) {
      queryClient.setQueryData<Board>(key, (b) => (b ? { ...b, suggestions: next } : b));
    },
    /** Stop a poll that started before a vote from overwriting it. */
    hold: () => queryClient.cancelQueries({ queryKey: key, exact: true }),
    reload: () => queryClient.invalidateQueries({ queryKey: key, exact: true }),
    reloadCard: (id: string) =>
      queryClient.invalidateQueries({ queryKey: cardKey(s.uid, s.rid, id), exact: true }),
    setCard(id: string, fn: (c: NameCard) => NameCard) {
      queryClient.setQueryData<NameCard>(cardKey(s.uid, s.rid, id), (c) => (c ? fn(c) : c));
    },
  };
}

/** The server's deck order: unvoted names first, then voted ones with the newest vote first. */
export function placeName(names: BabyName[], n: BabyName): BabyName[] {
  const rest = names.filter((x) => x.id !== n.id);
  if (n.mine === null) return [n, ...rest];
  const firstVoted = rest.findIndex((x) => x.mine !== null);
  const at = firstVoted < 0 ? rest.length : firstVoted;
  return [...rest.slice(0, at), n, ...rest.slice(at)];
}

/**
 * While the game is on screen: a new match, a new or removed name or a partner's note re-reads
 * the board (and any open name page). Your own adds and notes are already re-read, so their echoes
 * are skipped.
 */
export function useBabyNamesLive() {
  const s = useScope();
  const [connected, setConnected] = useState("");
  const key = s.uid + ":" + s.rid;
  useEffect(() => {
    if (!s.uid || !s.rid) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let joined = false;
    let active = true;
    const bump = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        void queryClient.invalidateQueries({ queryKey: boardKey(s.uid, s.rid), exact: true });
        void queryClient.invalidateQueries({
          predicate: (q) => isCardKey(s.uid, s.rid)(q.queryKey),
        });
      }, 400);
    };
    const mine = (row: unknown, key: string) => !!row && (row as Obj)[key] === s.uid;
    const filter = "relationship_id=eq." + s.rid;
    const channel = supabase
      .channel("bm-baby-names:" + s.rid + ":" + Math.random().toString(36).slice(2))
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "bm_baby_name_matches", filter },
        bump,
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "bm_baby_names", filter },
        (e) => {
          if (e.eventType !== "DELETE" && mine(e.new, "added_by")) return;
          bump();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "bm_baby_name_notes", filter },
        (e) => {
          if (e.eventType !== "DELETE" && mine(e.new, "author_id")) return;
          bump();
        },
      )
      .subscribe((status) => {
        if (!active) return;
        const live = status === "SUBSCRIBED";
        setConnected(live ? key : "");
        if (!live) return;
        if (joined) bump();
        joined = true;
      });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [s.uid, s.rid, key]);
  return !!s.uid && !!s.rid && connected === key;
}

/* ───────────────────────────── Small helpers for the screens ───────────────────────────── */

/** Matched within the last two days: worth a "New" tag in the catalog. */
export const isNewMatch = (n: BabyName) =>
  !!n.match && Date.now() - new Date(n.match.first_matched_at).getTime() < 2 * 864e5;

/** Big names get a smaller size so they stay on one line of the card. */
export function nameSize(name: string, big = 54) {
  const len = name.length;
  if (len <= 6) return big;
  if (len <= 9) return Math.round(big * 0.86);
  if (len <= 13) return Math.round(big * 0.7);
  if (len <= 20) return Math.round(big * 0.55);
  return Math.round(big * 0.45);
}
