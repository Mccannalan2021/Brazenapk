import { supabase } from "./client";
import { patchDesireAnswers } from "./desire";
import {
  CUSTOM_TITLE_KEYS,
  asHusbandTitle,
  asWifeTitle,
  cleanTitle,
  isHusbandPreset,
  isWifePreset,
} from "./titles";

/**
 * Her one-time "what should we call you / what will you call him" prompt. Shown to the Wife
 * (on her next login / app open) until she saves once; the answer is remembered on her own row.
 */
export const TITLES_CHOSEN_KEY = "titles_chosen";

/** Saves both titles on HER row: presets in the columns, anything else as a custom title. */
export async function saveTitles(
  uid: string,
  herRaw: string,
  hisRaw: string,
  current: { role_title?: string | null; husband_title?: string | null } | null,
) {
  const her = cleanTitle(herRaw);
  const his = cleanTitle(hisRaw);
  if (!her) throw new Error("Choose what you’d like to be called.");
  if (!his) throw new Error("Choose what you’ll call him.");
  const { error } = await supabase.from("bm_intimacy_profiles").upsert(
    {
      user_id: uid,
      role_title: isWifePreset(her) ? her : asWifeTitle(current?.role_title),
      husband_title: isHusbandPreset(his) ? his : asHusbandTitle(current?.husband_title),
    },
    { onConflict: "user_id" },
  );
  if (error) throw new Error("Your titles weren’t saved. " + error.message);
  await patchDesireAnswers(uid, {
    [CUSTOM_TITLE_KEYS.wife]: isWifePreset(her) ? null : her,
    [CUSTOM_TITLE_KEYS.husband]: isHusbandPreset(his) ? null : his,
    [TITLES_CHOSEN_KEY]: new Date().toISOString(),
  });
}
