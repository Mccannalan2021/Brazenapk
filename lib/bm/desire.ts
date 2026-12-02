import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Json, TablesInsert } from "../bm-database";
import { supabase } from "./client";
import { isNotSetUp, withRetry } from "./intimacy";
import { useBM } from "./provider";
import type { IconName } from "../icons/LucideIcon";

/**
 * Desire profile, stored as JSON in bm_intimacy_profiles.desire_map (partner-readable via the
 * row's existing RLS). Writes go through `bm_desire_patch` (backend migration
 * 20261017140000_brazenmallice_desire_patch). An environment without the column shows "Almost
 * ready" and saving is locked.
 */
export type Rating = "love" | "yes" | "try" | "ask" | "no";
export type DesireMap = {
  ratings: Record<string, Rating>;
  custom: Record<string, string[]>;
  answers: Record<string, string>;
  /** Follow-up details for a rated item, keyed like ratings ("<section>:<item>"). */
  notes: Record<string, string>;
};
export type Prompt = { key: string; label: string; placeholder: string };
export type Section = {
  key: string;
  title: string;
  blurb: string;
  icon:
    | "Flame"
    | "BedDouble"
    | "Wand"
    | "Link"
    | "Drama"
    | "Heart"
    | "MapPin"
    | "Target"
    | "Ban"
    | "HandHeart"
    | "MessageCircleHeart"
    | "Coffee"
    | "HeartHandshake"
    | "Gift";
  /** Non-sexual intimacy sections are grouped under "Beyond the bedroom". */
  beyond?: boolean;
  items?: string[];
  prompts?: Prompt[];
};

export const RATINGS: { key: Rating; label: string; long: string; tone: string; dot: string }[] = [
  {
    key: "love",
    label: "Love",
    long: "Already love it",
    tone: "text-secondary-foreground",
    dot: "bg-primary",
  },
  { key: "yes", label: "Yes", long: "Yes please", tone: "text-success", dot: "bg-success" },
  { key: "try", label: "Try", long: "Wanna try", tone: "text-chart5", dot: "bg-chart5" },
  {
    key: "ask",
    label: "Maybe",
    long: "Maybe — ask me first",
    tone: "text-warning",
    dot: "bg-warning",
  },
  {
    key: "no",
    label: "No",
    long: "Stay away from",
    tone: "text-destructive",
    dot: "bg-destructive",
  },
];

export const CUSTOM_MAX = 20;
export const ITEM_MAX = 60;
export const ANSWER_MAX = 600;
export const NOTE_MAX = 300;

export const SECTIONS: Section[] = [
  {
    key: "intimacy",
    title: "What intimacy means to me",
    blurb: "Beyond the bedroom — what makes you feel close, safe and loved.",
    icon: "HeartHandshake",
    beyond: true,
    prompts: [
      { key: "intimacy_means", label: "Intimacy, to me, is…", placeholder: "In your own words" },
      {
        key: "feel_loved",
        label: "I feel most loved when…",
        placeholder: "The moments that land deepest",
      },
      {
        key: "feel_closest",
        label: "When I feel closest to you",
        placeholder: "A memory, a habit, a look",
      },
      {
        key: "feel_distant",
        label: "When I feel distant, what helps",
        placeholder: "How to reach me when I pull away",
      },
      {
        key: "love_language",
        label: "How I give and receive love",
        placeholder: "Touch, words, time, gifts, acts of service…",
      },
    ],
  },
  {
    key: "closeness",
    title: "Closeness & affection",
    blurb: "Non-sexual touch: the hugs, the hands, the falling asleep tangled up.",
    icon: "HandHeart",
    beyond: true,
    items: [
      "Holding hands",
      "Long hugs",
      "Cuddling on the couch",
      "Falling asleep tangled up",
      "Forehead kisses",
      "Kisses hello and goodbye",
      "Playing with my hair",
      "Back scratches",
      "Foot rubs",
      "Non-sexual massage",
      "Sitting close",
      "Bathing together, just to relax",
      "Slow dancing in the kitchen",
      "A hand on my back in public",
    ],
  },
  {
    key: "emotional",
    title: "Emotional intimacy",
    blurb: "Words, honesty and being truly seen.",
    icon: "MessageCircleHeart",
    beyond: true,
    items: [
      "Deep late-night talks",
      "Sharing fears and dreams",
      "Being really listened to",
      "Hearing “I love you” often",
      "Compliments and praise",
      "Love letters or notes",
      "Being vulnerable together",
      "Eye contact without words",
      "Laughing together",
      "Inside jokes",
      "Talking about our future",
      "Checking in during the day",
      "Apologizing and making up",
    ],
  },
  {
    key: "together",
    title: "Time together",
    blurb: "Undivided attention, rituals and little adventures.",
    icon: "Coffee",
    beyond: true,
    items: [
      "Regular date nights",
      "Phone-free evenings",
      "Morning coffee together",
      "Cooking together",
      "Long walks",
      "Travel and weekends away",
      "Trying a new hobby together",
      "Reading or watching together",
      "Games together",
      "Quiet time side by side",
      "Planning our life together",
    ],
  },
  {
    key: "care",
    title: "Acts of care",
    blurb: "The small things that say “I’ve got you.”",
    icon: "Gift",
    beyond: true,
    items: [
      "Breakfast in bed",
      "Little surprises or gifts",
      "Doing a chore for me",
      "Running me a bath",
      "Looking after me when I’m sick",
      "Remembering the small details",
      "Planning a date for me",
      "Protecting my rest",
      "Feeling protected",
      "Being taken care of after a hard day",
    ],
  },
  {
    key: "mood",
    title: "Turn-ons & mood",
    blurb: "What lights the fuse — and what blows it out.",
    icon: "Flame",
    prompts: [
      {
        key: "mood_starter",
        label: "What gets me in the mood",
        placeholder: "A slow kiss on the neck, being told what to do…",
      },
      {
        key: "biggest_turn_on",
        label: "My biggest turn-on",
        placeholder: "The one thing that works every time",
      },
      { key: "turn_offs", label: "Instant turn-offs", placeholder: "What kills the moment for me" },
      {
        key: "best_time",
        label: "When I’m most in the mood",
        placeholder: "Mornings, late nights, after a date…",
      },
      { key: "seduce_me", label: "How to seduce me", placeholder: "Step by step, if you please" },
    ],
  },
  {
    key: "positions",
    title: "Positions",
    blurb: "Favorites, curiosities, and the ones your back has opinions about.",
    icon: "BedDouble",
    items: [
      "Missionary",
      "Legs on shoulders",
      "Cowgirl",
      "Reverse cowgirl",
      "Doggy style",
      "Prone bone",
      "Spooning",
      "Lotus",
      "Standing",
      "Against the wall",
      "Bent over furniture",
      "Edge of the bed",
      "Face-sitting",
      "69",
      "In the shower",
      "In front of a mirror",
    ],
  },
  {
    key: "toys",
    title: "Toys & accessories",
    blurb: "The toy box. What gets used, what gets bought, what stays in the drawer.",
    icon: "Wand",
    items: [
      "Vibrator",
      "Wand",
      "Bullet",
      "Remote-control toy",
      "Rabbit",
      "Suction toy",
      "Dildo",
      "Butt plug",
      "Cock ring",
      "Strap-on",
      "Nipple clamps",
      "Blindfold",
      "Feather tickler",
      "Massage oil",
      "Flavored lube",
      "Shopping for toys together",
    ],
  },
  {
    key: "bdsm",
    title: "BDSM & power play",
    blurb: "Who leads, who follows, and how far the rope goes.",
    icon: "Link",
    items: [
      "Dominance & submission",
      "Giving orders / obeying",
      "Rules & protocols",
      "Praise",
      "Degradation",
      "Begging",
      "Spanking",
      "Paddle / crop / flogger",
      "Restraints & cuffs",
      "Rope bondage",
      "Collar & leash",
      "Gag",
      "Orgasm control",
      "Edging",
      "Denial",
      "Overstimulation",
      "Wax play",
      "Choking / breath play",
      "Pet play",
      "Service & worship",
      "Funishments",
    ],
  },
  {
    key: "roleplay",
    title: "Role play & fantasy",
    blurb: "Who you get to be when the lights go down.",
    icon: "Drama",
    items: [
      "Strangers at a bar",
      "Boss & secretary",
      "Teacher & student",
      "Doctor & patient",
      "Massage therapist",
      "Hotel rendezvous",
      "Captor & captive",
      "Maid / butler",
      "Dressing up / costumes",
      "Lingerie",
      "Daddy / little",
      "Pretend first time",
    ],
  },
  {
    key: "touch",
    title: "Touch, oral & words",
    blurb: "Hands, mouths and the things you whisper.",
    icon: "Heart",
    items: [
      "Long make-out sessions",
      "Neck kisses",
      "Giving oral",
      "Receiving oral",
      "Fingering / hand play",
      "Hair pulling",
      "Biting",
      "Scratching",
      "Sensual massage",
      "Slow teasing",
      "Dirty talk",
      "Moaning / being loud",
      "Sexting",
      "Sending photos",
      "Eye contact",
      "Cuddling after",
    ],
  },
  {
    key: "places",
    title: "Places & adventures",
    blurb: "Where it happens, and how risky you’re willing to be.",
    icon: "MapPin",
    items: [
      "Morning sex",
      "Quickies",
      "All-nighters",
      "Shower or bath",
      "Kitchen counter",
      "In the car",
      "Outdoors",
      "Hotel weekend",
      "Teasing in public",
      "Under-the-table touching",
      "Recording ourselves",
      "Watching something together",
      "Strip tease",
      "Lap dance",
    ],
  },
  {
    key: "goals",
    title: "Debauchery goals",
    blurb: "The bucket list. Things you want the two of you to do — eventually, or this weekend.",
    icon: "Target",
    items: [
      "Christen every room",
      "Try a new position each week",
      "Boudoir photoshoot",
      "Visit a sex shop together",
      "Write each other erotic stories",
      "A weekend away just for this",
      "Couples massage",
      "A full night of my fantasy",
      "A yes day",
      "Matching lingerie / outfits",
    ],
    prompts: [
      {
        key: "goal_this_year",
        label: "This year, I want us to…",
        placeholder: "Be bold. Nobody else is reading.",
      },
      {
        key: "secret_fantasy",
        label: "A fantasy I’ve never said out loud",
        placeholder: "Go on. Whisper it.",
      },
      {
        key: "dream_night",
        label: "My dream night with you",
        placeholder: "From the first look to falling asleep",
      },
    ],
  },
  {
    key: "away",
    title: "Stay away from",
    blurb: "The lines. Anything you mark No anywhere above also lands here.",
    icon: "Ban",
    prompts: [
      {
        key: "never",
        label: "Never, ever",
        placeholder: "Things that are off the table, full stop",
      },
      {
        key: "triggers",
        label: "Words, names or moments that ruin it",
        placeholder: "So nobody steps on a landmine",
      },
      {
        key: "check_in",
        label: "How to check in with me",
        placeholder: "A squeeze of the hand, “color?”, eye contact…",
      },
    ],
  },
];

export function blankDesire(): DesireMap {
  return { ratings: {}, custom: {}, answers: {}, notes: {} };
}

export const itemKey = (section: string, item: string) => section + ":" + item;

const isRating = (v: unknown): v is Rating => RATINGS.some((r) => r.key === v);
const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Keeps only well-formed entries from whatever came back from the database. */
export function parseDesire(raw: unknown): DesireMap {
  const out = blankDesire();
  if (!isObject(raw)) return out;
  if (isObject(raw.ratings))
    for (const [k, v] of Object.entries(raw.ratings)) if (isRating(v)) out.ratings[k] = v;
  if (isObject(raw.custom))
    for (const [k, v] of Object.entries(raw.custom))
      if (Array.isArray(v)) out.custom[k] = v.filter((x): x is string => typeof x === "string");
  if (isObject(raw.answers))
    for (const [k, v] of Object.entries(raw.answers))
      if (typeof v === "string" && v.trim()) out.answers[k] = v;
  if (isObject(raw.notes))
    for (const [k, v] of Object.entries(raw.notes))
      if (typeof v === "string" && v.trim()) out.notes[k] = v.slice(0, NOTE_MAX);
  return out;
}

/** Drops empty answers and custom lists so the stored JSON stays small and comparable. */
export function compactDesire(map: DesireMap): DesireMap {
  const out = blankDesire();
  for (const [k, v] of Object.entries(map.ratings)) out.ratings[k] = v;
  for (const [k, v] of Object.entries(map.custom)) if (v.length) out.custom[k] = v;
  for (const [k, v] of Object.entries(map.answers)) if (v.trim()) out.answers[k] = v.trim();
  for (const [k, v] of Object.entries(map.notes)) if (v.trim()) out.notes[k] = v.trim();
  return out;
}

/** Built-in items plus my own additions for one section. */
export function itemsFor(section: Section, map: DesireMap) {
  return [...(section.items ?? []), ...(map.custom[section.key] ?? [])];
}

/** Rated items plus answered prompts. Settings stored in answers (cfg_*, crave:*, tag:*, check-ins, titles) don't count. */
export function countRated(map: DesireMap) {
  return (
    Object.keys(map.ratings).length +
    Object.keys(compactDesire(map).answers).filter((k) => PROMPT_KEYS.has(k)).length
  );
}

// ── Customisation (all stored per person inside desire_map.answers) ──────────────────────────
/** `cfg_section:<sectionKey>` → JSON {title?, blurb?, hidden?, order?} */
export const SECTION_CFG_PREFIX = "cfg_section:";
/** `crave:<uuid>` → JSON {title, description, icon, section}; rated as "<section>:crave:<uuid>". */
export const CRAVE_PREFIX = "crave:";
/** `tag:<ratingKey>` → "<intensity>|<frequency>" (either side may be empty), e.g. "soft|always". */
export const TAG_PREFIX = "tag:";
export const SECTION_TITLE_MAX = 60;
export const SECTION_BLURB_MAX = 200;
export const CRAVE_TITLE_MAX = 60;
export const CRAVE_DESC_MAX = 300;
export const CRAVES_MAX = 60;

const PROMPT_KEYS = new Set(SECTIONS.flatMap((s) => (s.prompts ?? []).map((p) => p.key)));

/**
 * Answer keys the What-I-crave screen owns (prompt answers, category settings, custom craves,
 * tags). Everything else in answers (check_in:*, title_*_custom, cfg_safewords, cfg_limit_cond:*,
 * cfg_aftercare…) belongs to other screens and must be preserved when this screen saves.
 */
export function isDesireAnswer(key: string) {
  return (
    PROMPT_KEYS.has(key) ||
    key.startsWith(SECTION_CFG_PREFIX) ||
    key.startsWith(CRAVE_PREFIX) ||
    key.startsWith(TAG_PREFIX)
  );
}

function json(value: string | undefined): Record<string, unknown> {
  if (!value) return {};
  try {
    const x = JSON.parse(value) as unknown;
    return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
const str = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

export type SectionConfig = { title?: string; blurb?: string; hidden?: boolean; order?: number };

export function sectionConfig(map: DesireMap, key: string): SectionConfig {
  const x = json(map.answers[SECTION_CFG_PREFIX + key]);
  const out: SectionConfig = {};
  const title = str(x.title, SECTION_TITLE_MAX);
  const blurb = str(x.blurb, SECTION_BLURB_MAX);
  if (title) out.title = title;
  if (blurb) out.blurb = blurb;
  if (x.hidden === true) out.hidden = true;
  if (typeof x.order === "number" && Number.isFinite(x.order)) out.order = x.order;
  return out;
}

/** Returns a new map with the section's settings replaced (removed entirely when empty). */
export function withSectionConfig(map: DesireMap, key: string, cfg: SectionConfig): DesireMap {
  const clean: SectionConfig = {};
  const title = str(cfg.title, SECTION_TITLE_MAX);
  const blurb = str(cfg.blurb, SECTION_BLURB_MAX);
  if (title) clean.title = title;
  if (blurb) clean.blurb = blurb;
  if (cfg.hidden) clean.hidden = true;
  if (typeof cfg.order === "number") clean.order = cfg.order;
  const answers = { ...map.answers };
  if (Object.keys(clean).length) answers[SECTION_CFG_PREFIX + key] = JSON.stringify(clean);
  else delete answers[SECTION_CFG_PREFIX + key];
  return { ...map, answers };
}

/** A catalog section with this person's renaming, visibility and order applied. */
export type ArrangedSection = Section & {
  hidden: boolean;
  renamed: boolean;
  baseTitle: string;
  baseBlurb: string;
};

export function arrangedSections(map: DesireMap): ArrangedSection[] {
  return SECTIONS.map((s, index) => {
    const cfg = sectionConfig(map, s.key);
    return {
      section: {
        ...s,
        title: cfg.title || s.title,
        blurb: cfg.blurb || s.blurb,
        baseTitle: s.title,
        baseBlurb: s.blurb,
        hidden: !!cfg.hidden,
        renamed: !!cfg.title || !!cfg.blurb,
      },
      rank: cfg.order ?? index,
      index,
    };
  })
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((x) => x.section);
}

/** Moves a section one step up/down inside its group and stores the resulting order. */
export function moveSection(map: DesireMap, key: string, step: -1 | 1): DesireMap {
  const list = arrangedSections(map);
  const at = list.findIndex((s) => s.key === key);
  if (at < 0) return map;
  const group = !!list[at].beyond;
  let to = at + step;
  while (to >= 0 && to < list.length && !!list[to].beyond !== group) to += step;
  if (to < 0 || to >= list.length) return map;
  const next = [...list];
  [next[at], next[to]] = [next[to], next[at]];
  let out = map;
  next.forEach((s, position) => {
    const cfg = sectionConfig(out, s.key);
    const base = SECTIONS.findIndex((x) => x.key === s.key);
    out = withSectionConfig(out, s.key, {
      ...cfg,
      order: position === base ? undefined : position,
    });
  });
  return out;
}

export const CRAVE_ICONS: IconName[] = [
  "Sparkles",
  "Flame",
  "Heart",
  "Star",
  "Moon",
  "Gem",
  "Feather",
  "Crown",
  "Wand",
  "Cherry",
  "Lock",
  "Music",
];
export type Crave = {
  id: string;
  title: string;
  description: string;
  icon: IconName;
  section: string;
};

export function parseCraves(map: DesireMap): Crave[] {
  const out: Crave[] = [];
  for (const [key, value] of Object.entries(map.answers)) {
    if (!key.startsWith(CRAVE_PREFIX)) continue;
    const x = json(value);
    const title = str(x.title, CRAVE_TITLE_MAX);
    const section = typeof x.section === "string" ? x.section : "";
    if (!title || !SECTIONS.some((s) => s.key === section)) continue;
    out.push({
      id: key.slice(CRAVE_PREFIX.length),
      title,
      description:
        typeof x.description === "string" ? x.description.trim().slice(0, CRAVE_DESC_MAX) : "",
      icon: CRAVE_ICONS.includes(x.icon as IconName) ? (x.icon as IconName) : "Sparkles",
      section,
    });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

export const craveItem = (id: string) => CRAVE_PREFIX + id;
export const craveRatingKey = (c: Pick<Crave, "id" | "section">) =>
  itemKey(c.section, craveItem(c.id));

/** Moves a rating/note/tag from one key to another (used when a crave changes section). */
function moveKey(map: DesireMap, from: string, to: string): DesireMap {
  if (from === to) return map;
  const ratings = { ...map.ratings };
  const notes = { ...map.notes };
  const answers = { ...map.answers };
  if (ratings[from]) ratings[to] = ratings[from];
  delete ratings[from];
  if (notes[from]) notes[to] = notes[from];
  delete notes[from];
  if (answers[TAG_PREFIX + from]) answers[TAG_PREFIX + to] = answers[TAG_PREFIX + from];
  delete answers[TAG_PREFIX + from];
  return { ...map, ratings, notes, answers };
}

/** Adds or updates a crave. New craves start rated "Try" so they show up for the partner. */
export function withCrave(map: DesireMap, crave: Crave): DesireMap {
  const previous = parseCraves(map).find((c) => c.id === crave.id);
  let out = previous ? moveKey(map, craveRatingKey(previous), craveRatingKey(crave)) : map;
  const value = JSON.stringify({
    title: str(crave.title, CRAVE_TITLE_MAX),
    description: crave.description.trim().slice(0, CRAVE_DESC_MAX),
    icon: crave.icon,
    section: crave.section,
  });
  out = { ...out, answers: { ...out.answers, [CRAVE_PREFIX + crave.id]: value } };
  if (!previous) out = { ...out, ratings: { ...out.ratings, [craveRatingKey(crave)]: "try" } };
  return out;
}

export function withoutCrave(map: DesireMap, crave: Crave): DesireMap {
  return withoutItem(
    {
      ...map,
      answers: Object.fromEntries(
        Object.entries(map.answers).filter(([k]) => k !== CRAVE_PREFIX + crave.id),
      ),
    },
    craveRatingKey(crave),
  );
}

/** Drops an item's rating, note and tags. */
export function withoutItem(map: DesireMap, ratingKey: string): DesireMap {
  const ratings = { ...map.ratings };
  const notes = { ...map.notes };
  const answers = { ...map.answers };
  delete ratings[ratingKey];
  delete notes[ratingKey];
  delete answers[TAG_PREFIX + ratingKey];
  return { ...map, ratings, notes, answers };
}

export type Intensity = "soft" | "moderate" | "intense";
export type Frequency = "always" | "periodic" | "fantasy";
export const INTENSITIES: { key: Intensity; label: string }[] = [
  { key: "soft", label: "Soft" },
  { key: "moderate", label: "Moderate" },
  { key: "intense", label: "Intense" },
];
export const FREQUENCIES: { key: Frequency; label: string }[] = [
  { key: "always", label: "Always" },
  { key: "periodic", label: "Periodic" },
  { key: "fantasy", label: "Fantasy only" },
];
export type ItemTags = { intensity?: Intensity; frequency?: Frequency };

export function itemTags(map: DesireMap, ratingKey: string): ItemTags {
  const [i = "", f = ""] = (map.answers[TAG_PREFIX + ratingKey] ?? "").split("|");
  const out: ItemTags = {};
  if (INTENSITIES.some((x) => x.key === i)) out.intensity = i as Intensity;
  if (FREQUENCIES.some((x) => x.key === f)) out.frequency = f as Frequency;
  return out;
}

export function withItemTags(map: DesireMap, ratingKey: string, tags: ItemTags): DesireMap {
  const answers = { ...map.answers };
  if (tags.intensity || tags.frequency)
    answers[TAG_PREFIX + ratingKey] = (tags.intensity ?? "") + "|" + (tags.frequency ?? "");
  else delete answers[TAG_PREFIX + ratingKey];
  return { ...map, answers };
}

/** "Soft · Fantasy only" — empty when untagged. */
export function tagLabels(tags: ItemTags): string[] {
  return [
    INTENSITIES.find((x) => x.key === tags.intensity)?.label ?? "",
    FREQUENCIES.find((x) => x.key === tags.frequency)?.label ?? "",
  ].filter(Boolean);
}

/** One rateable line in a section: a catalog item, a quick custom item, or a custom crave. */
export type Entry = {
  key: string;
  label: string;
  kind: "catalog" | "custom" | "crave";
  crave?: Crave;
};

export function entriesFor(section: Section, map: DesireMap): Entry[] {
  const custom = map.custom[section.key] ?? [];
  return [
    ...(section.items ?? []).map((item) => ({
      key: itemKey(section.key, item),
      label: item,
      kind: "catalog" as const,
    })),
    ...custom
      .filter((item) => !(section.items ?? []).includes(item))
      .map((item) => ({ key: itemKey(section.key, item), label: item, kind: "custom" as const })),
    ...parseCraves(map)
      .filter((c) => c.section === section.key)
      .map((c) => ({ key: craveRatingKey(c), label: c.title, kind: "crave" as const, crave: c })),
  ];
}

/**
 * My desire profile and my partner's (partner read is enforced by RLS). One shared read for every
 * screen that uses it: re-read after saves (`reload`), on app activation, and on return to a
 * screen once it's 30 s old (`refreshIfStale`). It isn't polled.
 */
export function useDesire() {
  const bm = useBM();
  const qc = useQueryClient();
  const me = bm.session?.user.id ?? null;
  const partner =
    bm.relationship?.members.find((m) => m.user_id !== me && m.user_id)?.user_id ?? null;
  const rid = bm.relationship?.relationship_id ?? "";
  const key = useMemo(
    () => ["bm", me ?? "", rid, "desire", partner ?? ""] as const,
    [me, rid, partner],
  );
  const q = useQuery({
    queryKey: key,
    enabled: !!me,
    staleTime: 30_000,
    refetchInterval: false,
    // withRetry already retries a failed read twice.
    retry: false,
    queryFn: async () => {
      // The generated types predate desire_map, so select it untyped.
      const { data, error } = await withRetry(() =>
        supabase
          .from("bm_intimacy_profiles")
          .select("user_id, desire_map" as "user_id")
          .in("user_id", partner ? [me!, partner] : [me!]),
      );
      if (error) {
        if (isNotSetUp(error.message))
          return { unavailable: true, mine: blankDesire(), theirs: null as DesireMap | null };
        throw new Error(error.message);
      }
      const rows = (data ?? []) as unknown as { user_id: string; desire_map: unknown }[];
      const row = partner ? rows.find((r) => r.user_id === partner) : undefined;
      return {
        unavailable: false,
        mine: parseDesire(rows.find((r) => r.user_id === me)?.desire_map),
        theirs: row ? parseDesire(row.desire_map) : null,
      };
    },
  });
  const reload = useCallback(async () => {
    await qc.refetchQueries({ queryKey: key, exact: true });
  }, [qc, key]);
  const refreshIfStale = useCallback(async () => {
    await qc.refetchQueries({ queryKey: key, exact: true, stale: true }, { cancelRefetch: false });
  }, [qc, key]);
  const data = q.data;
  return {
    me,
    partner,
    // Keep what was on screen after a failed re-read; only a first failure shows a blank map.
    mine: data?.mine ?? (q.isError ? blankDesire() : null),
    theirs: data?.theirs ?? null,
    loading: !!me && q.isPending,
    /** True once a load succeeded, so the pet and progress never show defaults as saved values. */
    ready: data !== undefined,
    error: q.isError && q.error ? q.error.message : "",
    unavailable: !!data?.unavailable,
    reload,
    refreshIfStale,
  };
}

const POSITIVE: Rating[] = ["love", "yes", "try"];

/**
 * Items both partners rated Love/Yes/Try, matched by section and name. Anything that is a hard
 * no for either partner — on their profile's hard-no list, or rated No anywhere in Desire — is
 * left out, so "You both want this" never shows something one of you has ruled out.
 */
export function sharedDesires(a: DesireMap, b: DesireMap, hardNos: string[] = []) {
  const norm = (s: string) => s.trim().toLowerCase();
  const ruledOut = new Set(hardNos.map(norm));
  for (const map of [a, b])
    for (const [k, r] of Object.entries(map.ratings))
      if (r === "no") ruledOut.add(norm(k.slice(k.indexOf(":") + 1)));
  const out: { section: Section; item: string }[] = [];
  for (const section of SECTIONS)
    for (const item of new Set([...itemsFor(section, a), ...itemsFor(section, b)])) {
      const k = itemKey(section.key, item);
      if (
        POSITIVE.includes(a.ratings[k]!) &&
        POSITIVE.includes(b.ratings[k]!) &&
        !ruledOut.has(norm(item))
      )
        out.push({ section, item });
    }
  return out;
}

/** My latest saved desire map, read fresh (use before changing a single key). */
export async function readOwnDesire(userId: string): Promise<DesireMap> {
  const latest = await supabase
    .from("bm_intimacy_profiles")
    .select("user_id, desire_map" as "user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (latest.error) throw new Error(latest.error.message);
  const row = latest.data as unknown as { desire_map?: unknown } | null;
  return parseDesire(row?.desire_map);
}

/** Per-key Desire changes: a value sets the key, null (or "" / []) removes it. */
export type DesireChanges = {
  ratings?: Record<string, Rating | null>;
  custom?: Record<string, string[] | null>;
  answers?: Record<string, string | null>;
  notes?: Record<string, string | null>;
};
const SECTION_KEYS = ["ratings", "custom", "answers", "notes"] as const;
// Backends published before 20261017140000 don't have bm_desire_patch yet.
let patchRpcMissing = false;
const isMissingRpc = (error: { code?: string; message?: string }) =>
  error.code === "PGRST202" || /could not find the function/i.test(error.message ?? "");
const byteLength = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/**
 * Changes individual keys of my desire map without touching any other key. The backend merges the
 * keys atomically (bm_desire_patch), so the presence heartbeat, check-ins, titles, Scott's edits and
 * the What-I-crave screen — on this device or another one — can never overwrite each other.
 * Returns the saved map.
 */
let patchQueue: Promise<unknown> = Promise.resolve();
export function patchDesire(userId: string, changes: DesireChanges): Promise<DesireMap> {
  const run = async () => {
    const clean: DesireChanges = {};
    for (const section of SECTION_KEYS)
      if (changes[section] && Object.keys(changes[section]!).length)
        clean[section] = changes[section] as never;
    if (!Object.keys(clean).length) return readOwnDesire(userId);
    if (!patchRpcMissing) {
      const { data, error } = await supabase.rpc("bm_desire_patch", { changes: clean });
      if (!error) return parseDesire(data);
      if (!isMissingRpc(error)) throw new Error(error.message);
      patchRpcMissing = true;
    }
    // Older backend: read-modify-write, serialised on this device.
    const map = await readOwnDesire(userId);
    for (const section of SECTION_KEYS)
      for (const [key, value] of Object.entries(clean[section] ?? {})) {
        const target = map[section] as Record<string, unknown>;
        const empty =
          value === null ||
          (typeof value === "string" && !value.trim()) ||
          (Array.isArray(value) && !value.length);
        if (empty) delete target[key];
        else target[key] = value;
      }
    await saveDesire(userId, map, false);
    return map;
  };
  const next = patchQueue.then(run, run);
  patchQueue = next.catch(() => undefined);
  return next;
}

/**
 * Sets (string) or removes (null/blank) individual answer keys, leaving every other key untouched.
 * For settings that live in answers: cfg_safewords, cfg_limit_cond:*, cfg_aftercare, title_*_custom…
 */
export function patchDesireAnswers(userId: string, changes: Record<string, string | null>) {
  return patchDesire(userId, { answers: changes });
}

/**
 * The keys a screen changed between the map it loaded (`base`) and its edited copy (`next`), as a
 * patch. With `owns`, answer keys outside it are left alone (they belong to other screens).
 */
export function desireChanges(
  base: DesireMap,
  next: DesireMap,
  owns?: (answerKey: string) => boolean,
) {
  const a = compactDesire(base),
    b = compactDesire(next);
  const out: DesireChanges = {};
  for (const section of SECTION_KEYS) {
    const before = a[section] as Record<string, unknown>,
      after = b[section] as Record<string, unknown>;
    const diff: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (section === "answers" && owns && !owns(key)) continue;
      if (JSON.stringify(before[key]) !== JSON.stringify(after[key]))
        diff[key] = after[key] ?? null;
    }
    if (Object.keys(diff).length) out[section] = diff as never;
  }
  return out;
}

/**
 * Saves my desire map. With `preserveOthers` (default) the latest saved map is re-read first and
 * every answer key this screen doesn't own (see isDesireAnswer) is taken from it, so check-ins,
 * titles, safewords, limits and aftercare written elsewhere are never lost or resurrected.
 */
export async function saveDesire(userId: string, map: DesireMap, preserveOthers = true) {
  const compact = compactDesire(map);
  if (preserveOthers) {
    const latest = await readOwnDesire(userId);
    for (const key of Object.keys(compact.answers))
      if (!isDesireAnswer(key)) delete compact.answers[key];
    for (const [key, value] of Object.entries(latest.answers))
      if (!isDesireAnswer(key)) compact.answers[key] = value;
  }
  if (
    Object.keys(compact.answers).length > 500 ||
    Object.keys(compact.ratings).length > 500 ||
    byteLength(compact) > 60000
  )
    throw new Error("Your desire profile is full. Remove a few extras or notes, then save again.");
  const payload = { user_id: userId, desire_map: compact as unknown as Json };
  const { error } = await supabase
    .from("bm_intimacy_profiles")
    .upsert(payload as TablesInsert<"bm_intimacy_profiles">, { onConflict: "user_id" })
    .select("user_id")
    .single();
  if (error)
    throw new Error(
      isNotSetUp(error.message)
        ? "Your desire profile can’t be saved yet — that part of your backend is still being set up."
        : error.message,
    );
}
