import { randomUUID } from "expo-crypto";
import { useBM } from "./provider";
import { useData } from "./data";
import { type Note, insertNote, noteJson, updateNote } from "./notes";

/**
 * House settings: the Husband's dynamic parameters, kept in ONE Husband-authored bm_notes row
 * of type "house-settings" (author-only edits via RLS, both partners read it).
 * Holds the points economy, penance calibration, Hades tuning and per-item extras the core
 * tables don't have columns for (reward stream, penance category/tier/deduction, task difficulty).
 */
export type Difficulty = "easy" | "standard" | "hard" | "intense";
export const DIFFICULTIES: { key: Difficulty; label: string }[] = [
  { key: "easy", label: "Easy" },
  { key: "standard", label: "Standard" },
  { key: "hard", label: "Hard" },
  { key: "intense", label: "Intense" },
];
export type RewardStream = "life" | "pet";
export const REWARD_STREAMS: { key: RewardStream; label: string; blurb: string }[] = [
  {
    key: "life",
    label: "Real life & privileges",
    blurb: "Dates, passes, scenes, outings and tokens.",
  },
  { key: "pet", label: "Pet care", blurb: "Food and treats that feed her pet." },
];
export type PenanceTier = { key: string; label: string; deduction: number };
export type HouseSettings = {
  type: "house-settings";
  version: 1;
  economy: {
    /** Default points for a new Good Girl task before the difficulty multiplier. */
    basePoints: number;
    multipliers: Record<Difficulty, number>;
    /** Bonus he can award with one tap from the points history. */
    bonusPoints: number;
  };
  penance: { categories: string[]; tiers: PenanceTier[]; restitution: string[] };
  pet: {
    /** Hours for fullness to drain from 100 to 0. */
    fullHours: number;
    /** XP curve: level L starts at curve·L·(L−1) XP. */
    xpCurve: number;
    /** Warn when fullness drops below this percent. */
    hungerAlert: number;
    /** Fullness restored by one pet-care reward (percent). */
    foodValue: number;
  };
  rewards: Record<string, { stream: RewardStream }>;
  penances: Record<
    string,
    { category?: string; tier?: string; deduction?: number; restitution?: string }
  >;
  tasks: Record<string, { difficulty?: Difficulty }>;
  /** Good Girl tasks, rewards and penance he deleted: hidden everywhere, history and points kept. */
  removed: string[];
};
export const DEFAULT_HOUSE: HouseSettings = {
  type: "house-settings",
  version: 1,
  economy: {
    basePoints: 10,
    multipliers: { easy: 1, standard: 1.5, hard: 2.5, intense: 5 },
    bonusPoints: 10,
  },
  penance: {
    categories: ["Attitude", "Disobedience", "Forgetfulness", "Brattiness"],
    tiers: [
      { key: "light", label: "Light", deduction: 5 },
      { key: "firm", label: "Firm", deduction: 15 },
      { key: "severe", label: "Severe", deduction: 30 },
    ],
    restitution: ["Write lines", "Corner time", "An apology letter", "Extra duty"],
  },
  pet: { fullHours: 96, xpCurve: 25, hungerAlert: 30, foodValue: 100 },
  rewards: {},
  penances: {},
  tasks: {},
  removed: [],
};

const num = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const strings = (v: unknown, fallback: string[]) =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, 30)
    : fallback;
const record = <T>(v: unknown): Record<string, T> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, T>) : {};

export function parseHouse(x: Record<string, unknown> | null): HouseSettings {
  if (!x || x.type !== "house-settings") return DEFAULT_HOUSE;
  const e = record<unknown>(x.economy);
  const m = record<unknown>(e.multipliers);
  const p = record<unknown>(x.penance);
  const pet = record<unknown>(x.pet);
  const d = DEFAULT_HOUSE;
  const tiers = Array.isArray(p.tiers)
    ? (p.tiers as unknown[])
        .map((t) => record<unknown>(t))
        .filter((t) => typeof t.key === "string" && typeof t.label === "string")
        .map((t) => ({
          key: t.key as string,
          label: t.label as string,
          deduction: num(t.deduction, 0, 0, 10000),
        }))
    : d.penance.tiers;
  return {
    type: "house-settings",
    version: 1,
    economy: {
      basePoints: num(e.basePoints, d.economy.basePoints, 1, 10000),
      multipliers: {
        easy: num(m.easy, d.economy.multipliers.easy, 0.1, 20),
        standard: num(m.standard, d.economy.multipliers.standard, 0.1, 20),
        hard: num(m.hard, d.economy.multipliers.hard, 0.1, 20),
        intense: num(m.intense, d.economy.multipliers.intense, 0.1, 20),
      },
      bonusPoints: num(e.bonusPoints, d.economy.bonusPoints, 1, 10000),
    },
    penance: {
      categories: strings(p.categories, d.penance.categories),
      tiers: tiers.length ? tiers : d.penance.tiers,
      restitution: strings(p.restitution, d.penance.restitution),
    },
    pet: {
      fullHours: num(pet.fullHours, d.pet.fullHours, 6, 24 * 30),
      xpCurve: num(pet.xpCurve, d.pet.xpCurve, 1, 1000),
      hungerAlert: num(pet.hungerAlert, d.pet.hungerAlert, 0, 100),
      foodValue: num(pet.foodValue, d.pet.foodValue, 1, 100),
    },
    rewards: record(x.rewards),
    penances: record(x.penances),
    tasks: record(x.tasks),
    removed: Array.isArray(x.removed)
      ? (x.removed as unknown[]).filter((v): v is string => typeof v === "string").slice(-2000)
      : [],
  };
}

/** Points for a new task: base × difficulty multiplier, rounded to a whole number. */
export function suggestedPoints(house: HouseSettings, difficulty: Difficulty) {
  return Math.max(1, Math.round(house.economy.basePoints * house.economy.multipliers[difficulty]));
}

/** The Husband's single settings note (oldest wins if two tabs ever raced). */
export function houseNote(notes: Note[], husbandId: string | undefined) {
  return notes
    .filter((n) => n.author_id === husbandId && noteJson(n.body)?.type === "house-settings")
    .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
}

export function useHouse() {
  const bm = useBM();
  const d = useData("records");
  const husbandId = bm.relationship?.members.find((m) => m.role === "husband")?.user_id;
  const note = houseNote(d.notes, husbandId);
  const house = parseHouse(noteJson(note?.body));
  const canEdit = bm.relationship?.role === "husband";
  /** Husband only. Applies `change` to the freshest copy and saves it. */
  async function save(change: (h: HouseSettings) => HouseSettings) {
    const rid = bm.relationship?.relationship_id;
    const uid = bm.session?.user.id;
    if (!rid || !uid || !canEdit) throw new Error("Only he can change the house settings.");
    if (!d.ready) throw new Error("One moment — the house settings are still loading.");
    const next = change(house);
    if (note) await updateNote(note.id, "House settings", next);
    else await insertNote(rid, uid, randomUUID(), "House settings", next);
    await bm.refresh();
  }
  return { house, canEdit, save, loaded: d.ready };
}
