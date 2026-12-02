import type { Tables } from "../bm-database";
import { supabase } from "./client";
import { type PetStatus, useData } from "./data";
import { reviewOf } from "~/components/bm/review";
import { DEFAULT_HOUSE, type HouseSettings } from "./house";

/**
 * The Wife's pet. It runs entirely on real data:
 * - Food: every Good Girl task she submits (completed_at) fills it right up; every pet-care
 *   reward she claims (house.rewards[id].stream === "pet") restores house.pet.foodValue %.
 *   Fullness drains from 100 to 0 over house.pet.fullHours.
 * - XP: the points He set on each Good Girl task, counted once He approves it, plus the cost of
 *   every pet-care reward she claims. The same approvals and claims move real reward points
 *   through the existing backend RPCs — nothing is credited here.
 * The server computes the pet (bm_pet_status) and stores its name, kind and look (bm_pets);
 * petStats() is only the fallback when the server answers without a pet status.
 */
export const PET_KINDS = [
  { key: "kitten", label: "Kitten", icon: "Cat" },
  { key: "puppy", label: "Puppy", icon: "Dog" },
  { key: "bunny", label: "Bunny", icon: "Rabbit" },
  { key: "bird", label: "Songbird", icon: "Bird" },
] as const;
export type PetKind = (typeof PET_KINDS)[number]["key"];
export const PET_NAME_MAX = 24;

export type PetIdentity = { name: string; kind: PetKind };
export async function savePet(pet: PetIdentity) {
  const name = pet.name.trim();
  if (!name) throw new Error("Give your pet a name first.");
  if (name.length > PET_NAME_MAX) throw new Error("Keep the name under 24 characters.");
  // Her pet lives in bm_pets (contract B12).
  const r = await supabase.rpc("bm_pet_save", { name, kind: pet.kind });
  if (r.error) throw new Error(r.error.message);
}

/**
 * Her pet's name and kind wherever it's mentioned, from bm_pets (contract B12).
 */
export function usePetIdentity() {
  const server = useData("pet");
  return petFromServer(server.pet);
}

/** XP needed to reach a level: curve·L·(L−1) — with the default 25: 0, 50, 150, 300, 500, … */
export const xpFor = (level: number, curve = DEFAULT_HOUSE.pet.xpCurve) =>
  curve * level * (level - 1);
export const LEVEL_TITLES = [
  "Shy little thing",
  "Curious",
  "Eager to please",
  "Playful minx",
  "Wicked tease",
  "Devoted pet",
  "Spoiled rotten",
  "Insatiable",
];
export const levelTitle = (level: number) => LEVEL_TITLES[Math.min(level, LEVEL_TITLES.length) - 1];

/** Hunger states by fullness (percent). Never fed counts as starving. */
const STATES = [
  {
    min: 90,
    key: "full",
    label: "Full & purring",
    line: "Fed, spoiled and very pleased with you.",
  },
  { min: 70, key: "content", label: "Content", line: "Happy for now. Don’t keep it waiting." },
  {
    min: 50,
    key: "peckish",
    label: "Peckish",
    line: "Starting to sniff around for a little task.",
  },
  {
    min: 0.5,
    key: "hungry",
    label: "Hungry",
    line: "Hungry and sulking. Feed it something sweet.",
  },
  {
    min: -Infinity,
    key: "starving",
    label: "Starving",
    line: "Starving and pitiful. A good girl wouldn’t allow this.",
  },
] as const;
export type HungerState = (typeof STATES)[number]["key"] | "sulking" | "dead";

/** Pet logic's extra zero states (switched couples; his settings decide which one applies). */
const ZERO_STATES = {
  sulking: {
    key: "sulking",
    label: "Sulking",
    line: "Empty, sulking and pointedly ignoring you. One little meal would end it.",
  },
  dead: {
    key: "dead",
    label: "Gone quiet",
    line: "Neglected too long. A meal brings it back to life.",
  },
} as const;

/** Label and line for any state the server reports. */
export function stateInfo(key: string) {
  if (key === "sulking" || key === "dead") return ZERO_STATES[key];
  return STATES.find((x) => x.key === key) ?? STATES[STATES.length - 1];
}

type Stats = ReturnType<typeof petStats>;
/**
 * Switched couples (contract B12): the pet the server computes (rpc bm_pet_status), shaped like
 * petStats() so every screen draws it the same way.
 */
export function statsFromServer(st: PetStatus): Stats {
  const info = stateInfo(st.state);
  return {
    xp: st.xp,
    level: st.level,
    title: levelTitle(st.level),
    levelStart: st.levelStart,
    levelEnd: Math.max(st.levelEnd, st.levelStart + 1),
    fullness: st.fullness,
    hungry: st.hungry,
    state: info.key as HungerState,
    stateLabel: info.label,
    stateLine: info.line,
    lastFed: st.lastFed,
    pendingXp: st.pendingXp,
  };
}

/** Switched couples: her pet's name and kind from bm_pets (bm_pet_save writes them). */
export function petFromServer(st: PetStatus | null): PetIdentity & {
  chosen: boolean;
} {
  const kind = st?.pet?.kind;
  const known = PET_KINDS.some((k) => k.key === kind);
  return {
    name: (st?.pet?.name ?? "").slice(0, PET_NAME_MAX),
    kind: known ? (kind as PetKind) : "kitten",
    chosen: !!st?.pet?.kindChosen && known,
  };
}

/** True for rewards the Husband filed under Pet care. */
export const isPetCare = (house: HouseSettings, rewardId: string) =>
  house.rewards[rewardId]?.stream === "pet";

export function petStats(
  habits: Tables<"bm_habits">[],
  occurrences: Tables<"bm_habit_occurrences">[],
  wifeId: string | undefined,
  opts: {
    claims?: Tables<"bm_reward_claims">[];
    house?: HouseSettings;
    now?: number;
  } = {},
) {
  const house = opts.house ?? DEFAULT_HOUSE;
  const now = opts.now ?? Date.now();
  const { fullHours, xpCurve, foodValue, hungerAlert } = house.pet;
  const hers = occurrences.filter((o) => !!wifeId && o.assigned_to === wifeId);
  const treats = (opts.claims ?? []).filter(
    (c) => isPetCare(house, c.reward_id) && (!c.claimed_by || c.claimed_by === wifeId),
  );
  const xp =
    hers.filter((o) => reviewOf(o) === "approved").reduce((n, o) => n + o.points, 0) +
    treats.reduce((n, c) => n + Math.max(0, c.cost), 0);
  let level = 1;
  while (xp >= xpFor(level + 1, xpCurve)) level++;
  // Replay every feeding in order: a task fills it to 100, a treat adds foodValue; it drains
  // linearly in between.
  const meals = [
    ...hers
      .filter((o) => !!o.completed_at)
      .map((o) => ({ at: new Date(o.completed_at!).getTime(), full: true })),
    ...treats.map((c) => ({ at: new Date(c.claimed_at).getTime(), full: false })),
  ]
    .filter((m) => Number.isFinite(m.at) && m.at <= now)
    .sort((a, b) => a.at - b.at);
  const drain = (hours: number) => (hours / fullHours) * 100;
  let food = 0;
  let last = meals.length ? meals[0].at : now;
  for (const m of meals) {
    food = Math.max(0, food - drain((m.at - last) / 3600000));
    food = m.full ? 100 : Math.min(100, food + foodValue);
    last = m.at;
  }
  const fullness = meals.length ? Math.max(0, Math.round(food - drain((now - last) / 3600000))) : 0;
  const state = meals.length
    ? (STATES.find((s) => fullness >= s.min) ?? STATES[STATES.length - 1])
    : STATES[STATES.length - 1];
  const lastFed = meals.length ? new Date(meals[meals.length - 1].at).toISOString() : "";
  return {
    xp,
    level,
    title: levelTitle(level),
    levelStart: xpFor(level, xpCurve),
    levelEnd: xpFor(level + 1, xpCurve),
    fullness,
    /** Below the Husband's hunger-alert threshold. */
    hungry: fullness < hungerAlert,
    state: state.key as HungerState,
    stateLabel: state.label as string,
    stateLine: state.line as string,
    lastFed,
    pendingXp: hers.filter((o) => reviewOf(o) === "pending").reduce((n, o) => n + o.points, 0),
  };
}
