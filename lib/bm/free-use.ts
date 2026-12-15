import { checkInKey } from "./check-in";
import { patchDesireAnswers } from "./desire";

/**
 * The Wife's free use status lives on HER partner-readable desire_map.answers under the
 * relationship-scoped check-in prefix, so desire saves preserve it and a new partner never
 * sees a status set in a previous relationship. Stored as "on" / "off" (never empty).
 */
export type FreeUse = { on: boolean; updated: string };
export function parseFreeUse(answers: Record<string, string> | undefined, rid: string): FreeUse {
  const key = checkInKey(rid);
  const updated = answers?.[key + "/free_use_updated"];
  return {
    on: !!rid && answers?.[key + "/no_sex"] !== "on" && answers?.[key + "/free_use"] === "on",
    updated: typeof updated === "string" ? updated : "",
  };
}
export async function saveFreeUse(me: string, rid: string, on: boolean) {
  if (!me || !rid) throw new Error("Sign in again to change your free use status.");
  const key = checkInKey(rid);
  await patchDesireAnswers(me, {
    [key + "/free_use"]: on ? "on" : "off",
    [key + "/free_use_updated"]: new Date().toISOString(),
  });
}

/** Explicit no-sex boundary, stored on the same relationship-scoped owner profile. */
export function parseNoSex(answers: Record<string, string> | undefined, rid: string): FreeUse {
  const key = checkInKey(rid);
  const updated = answers?.[key + "/no_sex_updated"];
  return {
    on: !!rid && answers?.[key + "/no_sex"] === "on",
    updated: typeof updated === "string" ? updated : "",
  };
}
export async function saveNoSex(me: string, rid: string, on: boolean) {
  if (!me || !rid) throw new Error("Sign in again to change your no-sex status.");
  const key = checkInKey(rid);
  const now = new Date().toISOString();
  // One atomic patch: no-sex always clears free use, even when removing the boundary.
  // Removing the boundary is not the same as opting back in.
  await patchDesireAnswers(me, {
    [key + "/no_sex"]: on ? "on" : "off",
    [key + "/no_sex_updated"]: now,
    [key + "/no_sex_recommended_for"]: null,
    [key + "/free_use"]: "off",
    [key + "/free_use_updated"]: now,
  });
}

/** Optional recommendation tied to the current NO SEX session, never a permission or obligation. */
export function hasPlayRecommendation(answers: Record<string, string> | undefined, rid: string) {
  const status = parseNoSex(answers, rid);
  return status.on && !!status.updated &&
    answers?.[checkInKey(rid) + "/no_sex_recommended_for"] === status.updated;
}

export async function recommendPlay(me: string, rid: string, status: FreeUse) {
  if (!me || !rid || !status.on || !status.updated)
    throw new Error("NO SEX must be active to send a recommendation.");
  await patchDesireAnswers(me, {
    [checkInKey(rid) + "/no_sex_recommended_for"]: status.updated,
  });
}
