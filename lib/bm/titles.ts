import type { Relationship } from "./provider";

/** Titles the Wife can choose for herself. Stored in bm_intimacy_profiles.role_title. */
export const WIFE_TITLES = ["Wife", "Slave", "Sub", "Hoe"] as const;
export type WifeTitle = (typeof WIFE_TITLES)[number];

export function asWifeTitle(value: unknown): WifeTitle {
  return WIFE_TITLES.includes(value as WifeTitle) ? (value as WifeTitle) : "Wife";
}

/** Extra presets that aren't database values; saved as a custom title (see CUSTOM_TITLE_KEYS). */
export const EXTRA_WIFE_TITLES = ["Good Girl", "Cum Slut", "Bitch"] as const;
export const EXTRA_HUSBAND_TITLES = [] as const;
/**
 * Custom honorifics live on HER bm_intimacy_profiles.desire_map.answers under these keys and
 * win over the role_title / husband_title columns (which only accept the preset values).
 */
export const CUSTOM_TITLE_KEYS = {
  wife: "title_wife_custom",
  husband: "title_husband_custom",
} as const;
export const TITLE_MAX = 30;
export function cleanTitle(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX) : "";
}

/** What the app calls the Wife right now (custom title, else her preset, else "Wife"). */
export function wifeTitle(relationship: Relationship | null | undefined): string {
  return cleanTitle(relationship?.wife_title) || "Wife";
}

/** Titles the Wife can choose for her Husband. Stored on her row as bm_intimacy_profiles.husband_title. */
export const HUSBAND_TITLES = ["Husband", "Master", "Sir", "Daddy"] as const;
export type HusbandTitle = (typeof HUSBAND_TITLES)[number];

export function asHusbandTitle(value: unknown): HusbandTitle {
  return HUSBAND_TITLES.includes(value as HusbandTitle) ? (value as HusbandTitle) : "Husband";
}

/** What the app calls the Husband right now (custom title, else preset, else "Husband"). */
export function husbandTitle(relationship: Relationship | null | undefined): string {
  return cleanTitle(relationship?.husband_title) || "Husband";
}

/** Picker value that reveals the free-text field. */
export const CUSTOM_TITLE_CHOICE = "Custom…";
/**
 * What she's offered, in the owner's order; she can also type her own (CUSTOM_TITLE_CHOICE).
 * Older picks that aren't listed any more (Slave, Sub…) still work and show as her typed title.
 */
export const WIFE_TITLE_OPTIONS: string[] = ["Good Girl", "Hoe", "Cum Slut", "Bitch", "Wife"];
/** Everything offered for him. */
export const HUSBAND_TITLE_OPTIONS: string[] = [...HUSBAND_TITLES, ...EXTRA_HUSBAND_TITLES];

/** True when the title can live in the role_title column (no custom key needed). */
export function isWifePreset(value: string): value is WifeTitle {
  return (WIFE_TITLES as readonly string[]).includes(value);
}
/** True when the title can live in the husband_title column. */
export function isHusbandPreset(value: string): value is HusbandTitle {
  return (HUSBAND_TITLES as readonly string[]).includes(value);
}

/** Splits a saved title into the picker choice and the free-text field. */
export function titleChoice(saved: string, options: string[]): { choice: string; custom: string } {
  const clean = cleanTitle(saved);
  return options.includes(clean)
    ? { choice: clean, custom: "" }
    : { choice: CUSTOM_TITLE_CHOICE, custom: clean };
}
