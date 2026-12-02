import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import type { IconName } from "~/lib/icons/LucideIcon";
import { assertResult, supabase } from "./client";
import { type DesireMap, itemKey, patchDesireAnswers, sharedDesires } from "./desire";
import type { Card } from "./library";
import { MOVIES } from "./date-night-movies";
import * as L from "./date-night-lists";

/**
 * Date night (Us → Together): positions come from the BDSM library. You pick which pieces are in tonight (position, scene, toy, foreplay,
 * setting, outfits, dinner, drinks, dessert, music, movie, game, aftercare, a task each); each piece
 * gets one spin. Each partner gets one veto per night to re-spin one piece, until either of you
 * says "I'm in". Saying "I'm in" adds the task you give to your partner's list. Both in = locked in.
 *
 * Spontaneous: one partner builds a scene for right now (spin or choose each piece, add a note) and
 * sends it; the other gets an alert and answers On my way / Give me 10 / Rain check.
 *
 * Shared without a table of its own: each partner writes small `dn:{rid}:…` keys in their own
 * desire_map.answers (each ≤ 600 chars, patched key by key) and both read both maps (useDesire).
 * - `dn:{rid}:night` {id, at}             the night this partner is on (the later start wins)
 * - `dn:{rid}:menu` {n, o, at}            which pieces are in tonight (the latest choice wins)
 * - `dn:{rid}:{piece}` {n, t, d, w, at, v} a spin (v = 1 when it's this partner's veto)
 * - `dn:{rid}:in` {n, at, task}           "I'm in" and the task it created
 * - `dn:{rid}:spont` {i, a, s, p, m}      my latest Spontaneous scene (p = [[piece, title]…])
 * - `dn:{rid}:spontReply` {i, r, a}       my answer to my partner's latest one
 * The first spin of a piece wins; a veto replaces it (the latest veto wins).
 */
export type PieceKey =
  | "position"
  | "scene"
  | "extra"
  | "foreplay"
  | "setting"
  | "outfitHer"
  | "outfitHim"
  | "dinner"
  | "drinks"
  | "dessert"
  | "music"
  | "movie"
  | "game"
  | "aftercare"
  | "herTask"
  | "hisTask";
export type Pick = {
  /** Title. */ t: string;
  /** One line of detail. */ d: string;
  /** Why it's in the pool ("You both said Love"). */ w: string;
  /** How much likelier a draw lands on it (default 1). */ x?: number;
};
export type Spin = Pick & { n: string; at: string; v?: 1; by: "me" | "partner" };
export type PieceInfo = {
  key: PieceKey;
  label: string;
  icon: IconName;
  empty: string;
  /** In tonight's night unless someone takes it out. */
  core?: boolean;
  /** What I crave sections whose shared items feed it. */
  sections?: string[];
  /** Built-in options, added to the shared ones. */
  list?: [string, string][];
};

const RATE = " — rate more in What I crave.";
export const PIECES: PieceInfo[] = [
  {
    key: "position",
    label: "Position",
    icon: "BedDouble",
    core: true,
    empty: "The BDSM library’s positions didn’t load — try again in a moment.",
  },
  {
    key: "scene",
    label: "Scene",
    icon: "Drama",
    core: true,
    sections: ["roleplay", "bdsm"],
    empty: "No scene you both want yet" + RATE,
  },
  { key: "extra", label: "Toy or gear", icon: "Wand", sections: ["toys"], empty: "No toy you both want yet" + RATE },
  { key: "foreplay", label: "Foreplay", icon: "Flame", sections: ["touch"], empty: "No foreplay you both want yet" + RATE },
  { key: "setting", label: "Setting", icon: "MapPin", core: true, sections: ["places"], list: L.SETTINGS, empty: "" },
  { key: "outfitHer", label: "Her outfit", icon: "Shirt", list: L.OUTFITS_HER, empty: "" },
  { key: "outfitHim", label: "His outfit", icon: "Shirt", list: L.OUTFITS_HIM, empty: "" },
  { key: "dinner", label: "Dinner", icon: "UtensilsCrossed", core: true, list: L.DINNERS, empty: "" },
  { key: "drinks", label: "Drinks", icon: "Wine", list: L.DRINKS, empty: "" },
  { key: "dessert", label: "Dessert", icon: "CakeSlice", list: L.DESSERTS, empty: "" },
  { key: "music", label: "Music", icon: "Music", list: L.MUSIC, empty: "" },
  { key: "movie", label: "The movie", icon: "Clapperboard", core: true, empty: "" },
  { key: "game", label: "Game", icon: "Dices", list: L.GAMES, empty: "" },
  { key: "aftercare", label: "Aftercare", icon: "HeartHandshake", sections: ["care", "closeness"], list: L.AFTERCARE, empty: "" },
  { key: "herTask", label: "Her task", icon: "Sparkles", core: true, list: L.HER_TASKS, empty: "" },
  { key: "hisTask", label: "His task", icon: "Gift", core: true, list: L.HIS_TASKS, empty: "" },
];
const BY_KEY = new Map(PIECES.map((p) => [p.key, p]));
export const pieceInfo = (k: PieceKey) => BY_KEY.get(k)!;
export const CORE: PieceKey[] = PIECES.filter((p) => p.core).map((p) => p.key);
/** The two tasks are what "I'm in" writes, so they're always in. */
export const FIXED: PieceKey[] = ["herTask", "hisTask"];

const PIECE_KEYS = new Set<string>(PIECES.map((p) => p.key));
type Part = PieceKey | "night" | "menu" | "in" | "spont" | "spontReply";
const keyOf = (rid: string, part: Part) => "dn:" + rid + ":" + part;
const cut = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s);

function parse(raw: string | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const x = JSON.parse(raw) as unknown;
    return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
const s = (v: unknown) => (typeof v === "string" ? v : "");

type Side = {
  night: { id: string; at: string } | null;
  menu: { n: string; o: PieceKey[]; at: string } | null;
  spins: Partial<Record<PieceKey, Omit<Spin, "by">>>;
  in: { n: string; at: string; task: string } | null;
};
function sideOf(map: DesireMap | null, rid: string): Side {
  const a = map?.answers ?? {};
  const night = parse(a[keyOf(rid, "night")]);
  const menu = parse(a[keyOf(rid, "menu")]);
  const inn = parse(a[keyOf(rid, "in")]);
  const spins: Side["spins"] = {};
  for (const p of PIECES) {
    const x = parse(a[keyOf(rid, p.key)]);
    if (x && s(x.n) && s(x.t))
      spins[p.key] = { n: s(x.n), t: s(x.t), d: s(x.d), w: s(x.w), at: s(x.at), ...(x.v ? { v: 1 } : {}) };
  }
  return {
    night: night && s(night.id) ? { id: s(night.id), at: s(night.at) } : null,
    menu:
      menu && s(menu.n) && Array.isArray(menu.o)
        ? { n: s(menu.n), o: menu.o.filter((k): k is PieceKey => PIECE_KEYS.has(String(k))), at: s(menu.at) }
        : null,
    spins,
    in: inn && s(inn.n) ? { n: s(inn.n), at: s(inn.at), task: s(inn.task) } : null,
  };
}

export type Night = {
  /** The night both partners are on, or null before anyone started one. */
  id: string | null;
  /** Pieces in tonight's night, in menu order. */
  on: PieceKey[];
  pieces: Partial<Record<PieceKey, Spin>>;
  /** Which piece each partner vetoed this night. */
  myVeto: PieceKey | null;
  partnerVeto: PieceKey | null;
  meIn: boolean;
  partnerIn: boolean;
};

/** Both partners' keys folded into the one night you're both on. */
export function nightOf(mine: DesireMap | null, theirs: DesireMap | null, rid: string): Night {
  const me = sideOf(mine, rid);
  const them = sideOf(theirs, rid);
  const id =
    [me.night, them.night]
      .filter((x): x is { id: string; at: string } => !!x)
      .sort((a, b) => b.at.localeCompare(a.at))[0]?.id ?? null;
  const menu = [me.menu, them.menu]
    .filter((m): m is NonNullable<Side["menu"]> => !!m && m.n === id)
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  const chosen = new Set<PieceKey>([...(menu?.o ?? CORE), ...FIXED]);
  const pieces: Night["pieces"] = {};
  let myVeto: PieceKey | null = null;
  let partnerVeto: PieceKey | null = null;
  if (id)
    for (const p of PIECES) {
      const a = me.spins[p.key];
      const b = them.spins[p.key];
      const cands: Spin[] = [];
      if (a?.n === id) cands.push({ ...a, by: "me" });
      if (b?.n === id) cands.push({ ...b, by: "partner" });
      if (a?.n === id && a.v) myVeto = p.key;
      if (b?.n === id && b.v) partnerVeto = p.key;
      const vetoes = cands.filter((c) => c.v).sort((x, y) => y.at.localeCompare(x.at));
      const spins = cands.sort((x, y) => x.at.localeCompare(y.at));
      const won = vetoes[0] ?? spins[0];
      if (won) pieces[p.key] = won;
    }
  return {
    id,
    on: PIECES.filter((p) => chosen.has(p.key)).map((p) => p.key),
    pieces,
    myVeto,
    partnerVeto,
    meIn: !!id && me.in?.n === id,
    partnerIn: !!id && them.in?.n === id,
  };
}

const dedupe = (xs: Pick[]) => [...new Map(xs.map((x) => [x.t.toLowerCase(), x])).values()];
const builtIn = (lines: [string, string][], w = "From the date-night list"): Pick[] =>
  lines.map(([t, d]) => ({ t, d, w }));

export const MOVIE_POOL: Pick[] = MOVIES.map((m) => ({
  t: m.title + " (" + m.year + ")",
  d: m.vibe,
  w: "From the date-night movie list",
}));

/**
 * What a piece can land on. Positions come from the BDSM library's positions: all of them, with
 * ones you both favourited four times as likely and ones either of you favourited twice. Other
 * pieces use shared items from What I crave: the ones you both rated Love first, or — when none
 * are — anything you both want (Love / Yes / Try). Hard limits and any "No" are never in the pool.
 * Pieces with a built-in list always have those options too.
 */
export function poolFor(
  piece: PieceKey,
  a: DesireMap | null,
  b: DesireMap | null,
  hardNos: string[],
  libraryPositions: Card[],
): Pick[] {
  const info = pieceInfo(piece);
  if (piece === "movie") return MOVIE_POOL;
  if (piece === "herTask") return builtIn(info.list!, "From him, for tonight");
  if (piece === "hisTask") return builtIn(info.list!, "From her, for tonight");
  const loved: Pick[] = [];
  const wanted: Pick[] = [];
  if (info.sections && a && b) {
    for (const { section, item } of sharedDesires(a, b, hardNos)) {
      if (!info.sections.includes(section.key) || item.startsWith("crave:")) continue;
      const k = itemKey(section.key, item);
      const both = a.ratings[k] === "love" && b.ratings[k] === "love";
      (both ? loved : wanted).push({
        t: cut(item, 80),
        d: section.title,
        w: both ? "You both said Love" : "You both want this",
      });
    }
  }
  if (piece === "position") {
    const no = new Set(hardNos.map((x) => x.trim().toLowerCase()));
    const tier = (c: Card) => (c.favourite && c.partner_favourite ? 2 : c.favourite || c.partner_favourite ? 1 : 0);
    return dedupe(
      libraryPositions
        .filter((c) => !no.has(c.name.trim().toLowerCase()))
        .sort((x, y) => tier(y) - tier(x))
        .map((c) => {
          const t = tier(c);
          return {
            t: cut(c.name, 80),
            d: cut(c.description, 160),
            w: t === 2 ? "You both favourited it" : t === 1 ? "A favourite in the BDSM library" : "From the BDSM library",
            ...(t ? { x: t === 2 ? 4 : 2 } : {}),
          };
        }),
    );
  }
  const shared = loved.length ? loved : wanted;
  return dedupe([...shared, ...(info.list ? builtIn(info.list) : [])]);
}

/** A random pick that isn't the one being replaced. */
export function draw(pool: Pick[], not?: string): Pick | null {
  const choices = pool.length > 1 && not ? pool.filter((p) => p.t !== not) : pool;
  let r = Math.random() * choices.reduce((sum, p) => sum + (p.x ?? 1), 0);
  for (const p of choices) if ((r -= p.x ?? 1) < 0) return p;
  return choices[choices.length - 1] ?? null;
}

function enc(x: unknown) {
  const out = JSON.stringify(x);
  if (out.length > 600) throw new Error("That one’s too long to save — try a shorter one.");
  return out;
}

/** Spin (or veto) one piece. Starts a night first when there isn't one. */
export async function savePick(args: {
  uid: string;
  rid: string;
  night: Night;
  piece: PieceKey;
  pick: Pick;
  veto?: boolean;
}) {
  if (!PIECE_KEYS.has(args.piece)) throw new Error("That isn’t part of date night.");
  const now = new Date().toISOString();
  const id = args.night.id ?? randomUUID();
  await patchDesireAnswers(args.uid, {
    [keyOf(args.rid, "night")]: enc({ id, at: args.night.id ? "" : now }),
    [keyOf(args.rid, args.piece)]: enc({
      n: id,
      t: args.pick.t,
      d: cut(args.pick.d, 200),
      w: args.pick.w,
      at: now,
      ...(args.veto ? { v: 1 } : {}),
    }),
  });
}

/** Put a piece in or take it out of tonight's night (the two tasks always stay). */
export async function setMenu(uid: string, rid: string, night: Night, on: PieceKey[]) {
  const now = new Date().toISOString();
  const id = night.id ?? randomUUID();
  await patchDesireAnswers(uid, {
    [keyOf(rid, "night")]: enc({ id, at: night.id ? "" : now }),
    [keyOf(rid, "menu")]: enc({ n: id, o: on.filter((k) => !FIXED.includes(k)), at: now }),
  });
}

/** Wipe my keys and start an empty night. */
export async function startOver(uid: string, rid: string) {
  const changes: Record<string, string | null> = {
    [keyOf(rid, "night")]: enc({ id: randomUUID(), at: new Date().toISOString() }),
    [keyOf(rid, "in")]: null,
    [keyOf(rid, "menu")]: null,
  };
  for (const p of PIECES) changes[keyOf(rid, p.key)] = null;
  await patchDesireAnswers(uid, changes);
}

/** A UUID derived from the night + giver, so a retry or a second device lands on the same task. */
async function taskId(nightId: string, uid: string) {
  const hex = await digestStringAsync(CryptoDigestAlgorithm.SHA256, "date-night|" + nightId + "|" + uid);
  const c = hex.slice(0, 32).split("");
  c[12] = "5";
  c[16] = ((parseInt(c[16]!, 16) & 0x3) | 0x8).toString(16);
  const j = c.join("");
  return `${j.slice(0, 8)}-${j.slice(8, 12)}-${j.slice(12, 16)}-${j.slice(16, 20)}-${j.slice(20)}`;
}

/** Today at midday, local — "any time" tasks sit clear of day edges. */
function todayNoon() {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

/**
 * "I'm in": adds the task I give to my partner's list (his → her Tasks; hers → His rewards), then
 * marks me in. 23505 = the task is already there (a retry).
 */
export async function sayIn(args: {
  uid: string;
  rid: string;
  role: "husband" | "wife";
  partnerId: string;
  night: Night;
  points: number;
}) {
  const id = args.night.id;
  if (!id) throw new Error("Spin your date night first.");
  const piece = args.role === "husband" ? args.night.pieces.herTask : args.night.pieces.hisTask;
  if (!piece) throw new Error("Spin the task you’re giving first.");
  const task = await taskId(id, args.uid);
  const value = {
    title: cut("Date night: " + piece.t, 120),
    description: piece.d,
    active: true,
    due_at: todayNoon(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    frequency: "once",
    interval_days: null,
    points: args.points,
    deadline_enabled: false,
  };
  const r = await supabase
    .from("bm_habits")
    .insert({
      id: task,
      relationship_id: args.rid,
      created_by: args.uid,
      ...value,
      // Hers is a little task (no penance); his lives on His rewards.
      ...(args.role === "husband"
        ? { assigned_to: args.partnerId, penance_title: null, penance_instructions: "", penance_tier: null, reminder_minutes: null }
        : {}),
    })
    .select("id")
    .single();
  if (r.error && r.error.code !== "23505") assertResult(r);
  await patchDesireAnswers(args.uid, {
    [keyOf(args.rid, "in")]: enc({ n: id, at: new Date().toISOString(), task }),
  });
}

/* ---------- Spontaneous ---------- */

/** The pieces a Spontaneous scene can have; the outfit is for the one receiving it. */
export const SPONT_PIECES: PieceKey[] = ["setting", "position", "scene", "extra", "foreplay", "outfitHer", "outfitHim"];
export const spontPieces = (role: "husband" | "wife"): PieceKey[] =>
  SPONT_PIECES.filter((k) => k !== (role === "husband" ? "outfitHim" : "outfitHer"));
export const SOON = ["Right now", "In 10 minutes", "In 30 minutes", "Tonight"] as const;
export type Soon = (typeof SOON)[number];
export const REPLIES = [
  { key: "coming", label: "On my way", icon: "Flame" as IconName },
  { key: "ten", label: "Give me 10", icon: "Timer" as IconName },
  { key: "later", label: "Rain check", icon: "CloudRain" as IconName },
] as const;
export type ReplyKey = (typeof REPLIES)[number]["key"];
export const NOTE_MAX = 140;
/** A Spontaneous scene stays on screen for half a day. */
const SPONT_LIFE = 12 * 60 * 60 * 1000;

export type Spontaneous = {
  id: string;
  at: string;
  soon: string;
  pieces: { key: PieceKey; t: string }[];
  note: string;
  /** The receiver's answer, if any. */
  reply: ReplyKey | null;
  replyAt: string;
};

function spontOf(sender: DesireMap | null, receiver: DesireMap | null, rid: string): Spontaneous | null {
  const x = parse(sender?.answers?.[keyOf(rid, "spont")]);
  if (!x || !s(x.i) || !s(x.a) || !Array.isArray(x.p)) return null;
  if (Date.now() - new Date(s(x.a)).getTime() > SPONT_LIFE) return null;
  const pieces = (x.p as unknown[])
    .filter((e): e is [string, string] => Array.isArray(e) && PIECE_KEYS.has(String(e[0])) && typeof e[1] === "string")
    .map(([key, t]) => ({ key: key as PieceKey, t }));
  const r = parse(receiver?.answers?.[keyOf(rid, "spontReply")]);
  const reply = r && s(r.i) === s(x.i) && REPLIES.some((o) => o.key === r.r) ? (r.r as ReplyKey) : null;
  return { id: s(x.i), at: s(x.a), soon: s(x.s), pieces, note: s(x.m), reply, replyAt: reply ? s(r?.a) : "" };
}

/** My latest scene (with their answer) and theirs (with mine). */
export function spontaneousOf(mine: DesireMap | null, theirs: DesireMap | null, rid: string) {
  return { sent: spontOf(mine, theirs, rid), received: spontOf(theirs, mine, rid) };
}

/** The scene as the alert's words (≤ 600 chars). */
export function spontMessage(scene: { soon: string; pieces: { key: PieceKey; t: string }[]; note: string }) {
  const lines = scene.pieces.map((p) => pieceInfo(p.key).label.replace(/^(Her|His) outfit$/, "Wear") + ": " + p.t);
  const head = "Spontaneous scene — " + scene.soon.toLowerCase() + ". ";
  const note = scene.note ? " “" + scene.note + "”" : "";
  const tail = " Answer in Us → Together → Date night.";
  return cut(head + lines.join(". ") + "." + note + tail, 600);
}

export async function sendSpontaneous(
  uid: string,
  rid: string,
  scene: { id: string; soon: string; pieces: { key: PieceKey; t: string }[]; note: string },
) {
  if (!scene.pieces.length) throw new Error("Add at least one thing to your scene.");
  const note = scene.note.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
  // Titles are trimmed so the whole scene fits one saved answer.
  const body = { i: scene.id, a: new Date().toISOString(), s: scene.soon, p: scene.pieces.map((p) => [p.key, cut(p.t, 50)]), m: note };
  await patchDesireAnswers(uid, { [keyOf(rid, "spont")]: enc(body) });
}

export async function withdrawSpontaneous(uid: string, rid: string) {
  await patchDesireAnswers(uid, { [keyOf(rid, "spont")]: null });
}

export async function replySpontaneous(uid: string, rid: string, id: string, reply: ReplyKey) {
  await patchDesireAnswers(uid, {
    [keyOf(rid, "spontReply")]: enc({ i: id, r: reply, a: new Date().toISOString() }),
  });
}
