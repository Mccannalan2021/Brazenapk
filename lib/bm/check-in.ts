import { patchDesireAnswers } from "./desire";
import { validPhotoPath } from "./photos";
export const MOODS = [
  "Affectionate",
  "Playful",
  "Adventurous",
  "Quiet",
  "Tired",
  "Need support",
  "Need space",
];
export type CheckIn = {
  mood: string;
  wants: string;
  feedback: string;
  happiness: number | null;
  horniness: number | null;
  updated: string;
};
export const checkInKey = (rid: string) => "check_in:" + rid;
export function parseCheckIn(answers: Record<string, string> | undefined, rid: string): CheckIn {
  const blank: CheckIn = {
    mood: "",
    wants: "",
    feedback: "",
    happiness: null,
    horniness: null,
    updated: "",
  };
  try {
    const key = checkInKey(rid);
    const x = {
      mood: answers?.[key + "/mood"],
      wants: answers?.[key + "/wants"],
      feedback: answers?.[key + "/feedback"],
      happiness: answers?.[key + "/happiness"] ? Number(answers[key + "/happiness"]) : null,
      horniness: answers?.[key + "/horniness"] ? Number(answers[key + "/horniness"]) : null,
      updated: answers?.[key + "/updated"],
    };
    return {
      mood: typeof x.mood === "string" && MOODS.includes(x.mood) ? x.mood : "",
      wants: typeof x?.wants === "string" ? x.wants : "",
      feedback: typeof x?.feedback === "string" ? x.feedback : "",
      happiness:
        x.happiness !== null &&
        Number.isInteger(x.happiness) &&
        x.happiness >= 0 &&
        x.happiness <= 100
          ? x.happiness
          : null,
      horniness:
        x.horniness !== null &&
        Number.isInteger(x.horniness) &&
        x.horniness >= 1 &&
        x.horniness <= 10
          ? x.horniness
          : null,
      updated: typeof x?.updated === "string" ? x.updated : "",
    };
  } catch {
    return blank;
  }
}
/**
 * Optional photo shared with a check-in, kept beside the other check-in keys as
 * `check_in:{rid}/photo` (a private storage path from lib/bm/photos). Only trusted when it sits
 * under this relationship's folder. Kept out of `CheckIn` so it never reaches Scott's snapshot.
 */
export function checkInPhoto(answers: Record<string, string> | undefined, rid: string) {
  const path = answers?.[checkInKey(rid) + "/photo"];
  return validPhotoPath(path, rid) ? path : null;
}
/**
 * `photo`: undefined keeps whatever photo is saved, null removes it, a path replaces it.
 * Existing callers (Scott's edits) pass nothing, so a saved photo is never lost.
 */
export async function saveCheckIn(
  me: string,
  rid: string,
  value: CheckIn,
  husband: boolean,
  photo?: string | null,
) {
  if (
    value.horniness !== null &&
    (!Number.isInteger(value.horniness) || value.horniness < 1 || value.horniness > 10)
  )
    throw new Error("Choose a horniness level from 1 to 10, or Not shared.");
  // Only the check-in keys change; every other desire answer and rating is merged server-side.
  const key = checkInKey(rid);
  const changes: Record<string, string | null> = {
    [key + "/mood"]: value.mood,
    [key + "/wants"]: value.wants.slice(0, 600),
    [key + "/feedback"]: value.feedback.slice(0, 600),
    [key + "/happiness"]: husband && value.happiness !== null ? String(value.happiness) : null,
    [key + "/horniness"]: value.horniness === null ? null : String(value.horniness),
    [key + "/updated"]: new Date().toISOString(),
  };
  if (photo !== undefined) changes[key + "/photo"] = photo;
  await patchDesireAnswers(me, changes);
}
