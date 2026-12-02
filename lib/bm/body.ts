import type { Json } from "../bm-database";
import { supabase } from "./client";
import { isNotSetUp } from "./intimacy";

export type Body = "male" | "female";
export type Level = "yes" | "ask" | "no";
export type PartEntry = {
  off_limits: boolean;
  acts: { act: string; level: Level }[];
  /** Erogenous hotspot (shown with a flame). Stored only when true. */
  hotspot?: boolean;
};
export type BodyMap = Record<string, PartEntry>;
export type Part = { key: string; label: string; body?: Body };
export type Region = { title: string; parts: Part[] };

export const ACTS_PER_PART_MAX = 60;
export const ACT_MAX = 80;

/** Touch rules, worded the same everywhere: Freely / Ask first / Strictly off limits. */
export const LEVELS: { key: Level; label: string; tone: string }[] = [
  { key: "yes", label: "Freely", tone: "text-success" },
  { key: "ask", label: "Ask first", tone: "text-warning" },
  { key: "no", label: "Strictly off limits", tone: "text-destructive" },
];
/** Label for a whole part marked off_limits. */
export const OFF_LIMITS_LABEL = "Strictly off limits";

/** Husband gets the male list, Wife the female list; shared parts have no `body`. */
const REGIONS: Region[] = [
  {
    title: "Head & face",
    parts: [
      { key: "hair_scalp", label: "Hair & scalp" },
      { key: "forehead", label: "Forehead" },
      { key: "eyes", label: "Eyes & eyelids" },
      { key: "cheeks", label: "Cheeks" },
      { key: "ears", label: "Ears & earlobes" },
      { key: "lips", label: "Lips" },
      { key: "mouth", label: "Mouth" },
      { key: "tongue", label: "Tongue" },
      { key: "jaw_chin", label: "Jaw & chin" },
      { key: "face", label: "Face (as a whole)" },
    ],
  },
  {
    title: "Neck & shoulders",
    parts: [
      { key: "neck", label: "Neck" },
      { key: "throat", label: "Throat" },
      { key: "nape", label: "Nape of the neck" },
      { key: "shoulders", label: "Shoulders" },
      { key: "collarbones", label: "Collarbones" },
    ],
  },
  {
    title: "Arms & hands",
    parts: [
      { key: "upper_arms", label: "Upper arms" },
      { key: "armpits", label: "Armpits" },
      { key: "inner_elbows", label: "Inner elbows" },
      { key: "forearms", label: "Forearms" },
      { key: "wrists", label: "Wrists" },
      { key: "hands", label: "Hands & palms" },
      { key: "fingers", label: "Fingers" },
    ],
  },
  {
    title: "Chest & torso",
    parts: [
      { key: "chest", label: "Chest", body: "male" },
      { key: "pecs", label: "Pecs", body: "male" },
      { key: "breasts", label: "Breasts", body: "female" },
      { key: "underboob", label: "Underside of breasts", body: "female" },
      { key: "cleavage", label: "Cleavage", body: "female" },
      { key: "nipples", label: "Nipples" },
      { key: "ribs_sides", label: "Ribs & sides" },
      { key: "stomach", label: "Stomach" },
      { key: "belly_button", label: "Belly button" },
      { key: "happy_trail", label: "Happy trail", body: "male" },
    ],
  },
  {
    title: "Back",
    parts: [
      { key: "upper_back", label: "Upper back" },
      { key: "shoulder_blades", label: "Shoulder blades" },
      { key: "spine", label: "Spine" },
      { key: "lower_back", label: "Lower back" },
      { key: "dimples_of_venus", label: "Back dimples" },
    ],
  },
  {
    title: "Hips & legs",
    parts: [
      { key: "hips", label: "Hips" },
      { key: "hip_bones", label: "Hip bones" },
      { key: "buttocks", label: "Buttocks" },
      { key: "thighs", label: "Thighs" },
      { key: "inner_thighs", label: "Inner thighs" },
      { key: "back_of_knees", label: "Backs of the knees" },
      { key: "knees", label: "Knees" },
      { key: "calves", label: "Calves" },
      { key: "ankles", label: "Ankles" },
      { key: "feet", label: "Feet" },
      { key: "soles", label: "Soles" },
      { key: "toes", label: "Toes" },
    ],
  },
  {
    title: "Intimate",
    parts: [
      { key: "pubic_area", label: "Pubic area", body: "male" },
      { key: "penis", label: "Penis", body: "male" },
      { key: "penis_head", label: "Head of the penis", body: "male" },
      { key: "shaft", label: "Shaft", body: "male" },
      { key: "frenulum", label: "Frenulum", body: "male" },
      { key: "testicles", label: "Testicles", body: "male" },
      { key: "prostate", label: "Prostate", body: "male" },
      { key: "pubic_mound", label: "Pubic mound", body: "female" },
      { key: "vulva", label: "Vulva", body: "female" },
      { key: "outer_labia", label: "Outer labia", body: "female" },
      { key: "inner_labia", label: "Inner labia", body: "female" },
      { key: "clitoris", label: "Clitoris", body: "female" },
      { key: "vagina", label: "Vagina", body: "female" },
      { key: "g_spot", label: "G-spot", body: "female" },
      { key: "cervix", label: "Cervix (deep)", body: "female" },
      { key: "perineum", label: "Perineum" },
      { key: "anus", label: "Anus" },
    ],
  },
];

export function regionsFor(body: Body): Region[] {
  return REGIONS.map((r) => ({
    title: r.title,
    parts: r.parts.filter((p) => !p.body || p.body === body),
  })).filter((r) => r.parts.length > 0);
}

export function partLabel(key: string) {
  for (const r of REGIONS) for (const p of r.parts) if (p.key === key) return p.label;
  return key.replace(/_/g, " ");
}

/** Every act offered in the dropdown, grouped. "Other" free-type is added by the UI. */
export const ACT_GROUPS: { title: string; acts: string[] }[] = [
  {
    title: "Soft",
    acts: [
      "Kissing",
      "Light touching",
      "Caressing",
      "Stroking",
      "Massage",
      "Breathing on",
      "Whispering into",
      "Nuzzling",
      "Tickling",
      "Feathers",
      "Worship / adoration",
    ],
  },
  {
    title: "Mouth",
    acts: [
      "Licking",
      "Sucking",
      "Nibbling",
      "Gentle biting",
      "Hard biting",
      "Hickeys",
      "Oral",
      "Spitting on",
    ],
  },
  {
    title: "Hands",
    acts: [
      "Grabbing",
      "Squeezing",
      "Scratching",
      "Pinching",
      "Fingering",
      "Penetration with fingers",
      "Fisting",
      "Hair pulling",
      "Holding down",
      "Hand over mouth",
      "Choking / pressure",
    ],
  },
  {
    title: "Impact",
    acts: ["Spanking", "Slapping", "Paddling", "Cropping", "Flogging", "Caning", "Belting"],
  },
  {
    title: "Sensation",
    acts: [
      "Ice / cold",
      "Warm oil",
      "Wax",
      "Clamps",
      "Clothespins",
      "Vibrator",
      "Wand",
      "Electro play",
      "Pinwheel",
      "Overstimulation",
      "Edging",
      "Denial",
    ],
  },
  {
    title: "Toys & penetration",
    acts: [
      "Toys",
      "Penetration with toys",
      "Penetration",
      "Plugs",
      "Stretching",
      "Strap-on",
      "Sounding",
      "Rimming",
    ],
  },
  {
    title: "Bondage & control",
    acts: [
      "Restraints",
      "Rope",
      "Cuffs",
      "Blindfolded touch",
      "Collar / leash",
      "Gag",
      "Breath play",
    ],
  },
  {
    title: "Marks & more",
    acts: [
      "Leaving marks",
      "Bruises",
      "Writing on the body",
      "Shaving",
      "Finishing on",
      "Photos or video",
      "Showing off / being watched",
      "Teasing in public",
    ],
  },
];

/** Accepts whatever came back from the database and keeps only well-formed entries. */
export function parseBodyMap(raw: Json | undefined | null): BodyMap {
  const out: BodyMap = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const entry = value as { off_limits?: unknown; acts?: unknown; hotspot?: unknown };
    const acts = Array.isArray(entry.acts)
      ? entry.acts.flatMap((a) => {
          const x = a as { act?: unknown; level?: unknown };
          return typeof x?.act === "string" &&
            (x.level === "yes" || x.level === "ask" || x.level === "no")
            ? [{ act: x.act, level: x.level as Level }]
            : [];
        })
      : [];
    out[key] = { off_limits: entry.off_limits === true, acts };
    if (entry.hotspot === true) out[key].hotspot = true;
  }
  return out;
}

/** Drops empty parts (and a false hotspot flag) so the stored map stays small. */
export function compactBodyMap(map: BodyMap): BodyMap {
  const out: BodyMap = {};
  for (const [k, v] of Object.entries(map))
    if (v.off_limits || v.acts.length || v.hotspot)
      out[k] = v.hotspot
        ? { off_limits: v.off_limits, acts: v.acts, hotspot: true }
        : { off_limits: v.off_limits, acts: v.acts };
  return out;
}

/** Parts flagged as erogenous hotspots. */
export function hotspots(map: BodyMap) {
  return Object.keys(map).filter((k) => map[k]?.hotspot);
}

export async function saveBodyMap(userId: string, map: BodyMap) {
  const { error } = await supabase
    .from("bm_intimacy_profiles")
    .upsert(
      { user_id: userId, body_map: compactBodyMap(map) as unknown as Json },
      {
        onConflict: "user_id",
      },
    )
    .select()
    .single();
  if (error)
    throw new Error(
      isNotSetUp(error.message)
        ? "Your body list can’t be saved yet — that part of your backend is still being set up."
        : error.message,
    );
}
