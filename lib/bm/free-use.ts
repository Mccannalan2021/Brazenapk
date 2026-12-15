import { checkInKey } from "./check-in";
import { patchDesireAnswers, readOwnDesire } from "./desire";
import { advanceSwitchStats, beginSwitchStats, decodeSwitchStats, closedSwitchIntervals, decodeSwitchHistory, encodeSwitchHistory, SWITCH_HISTORY_CHUNKS } from "./switch-stats";

const statsKey = (rid: string) => checkInKey(rid) + "/switch_stats_v1";
const historyKeys = (rid: string) => Array.from({ length: SWITCH_HISTORY_CHUNKS }, (_, i) => checkInKey(rid) + "/switch_history_" + i);
export function parseSwitchHistory(answers: Record<string, string> | undefined, rid: string) {
  return rid ? decodeSwitchHistory(historyKeys(rid).map(key => answers?.[key])) : [];
}
export function parseSwitchStats(answers: Record<string, string> | undefined, rid: string) {
  return rid ? decodeSwitchStats(answers?.[statsKey(rid)]) : null;
}

// Serializes local status changes; read the latest persisted map before writing the
// status and its compact summary together through the existing atomic key patch.
let statusQueue: Promise<unknown> = Promise.resolve();
function withStatusWrite<T>(write: () => Promise<T>): Promise<T> {
  const next = statusQueue.then(write, write);
  statusQueue = next.catch(() => undefined);
  return next;
}

export function saveSwitchTracking(me: string, rid: string, enabled: boolean) {
  return withStatusWrite(async () => {
    if (!me || !rid) throw new Error("Sign in again to change statistics sharing.");
    const { answers } = await readOwnDesire(me);
    if (enabled && parseSwitchStats(answers, rid)) return;
    const value = enabled
      ? JSON.stringify(beginSwitchStats(parseFreeUse(answers, rid).on, parseNoSex(answers, rid).on, Date.now()))
      : null;
    await patchDesireAnswers(me, { [statsKey(rid)]: value, ...Object.fromEntries(historyKeys(rid).map(key => [key, null])) });
  });
}

function statsPatch(answers: Record<string, string>, rid: string, free: boolean, noSex: boolean, at: number): Record<string, string | null> {
  const stats = parseSwitchStats(answers, rid);
  if (!stats) return {};
  const next = advanceSwitchStats(stats, free, noSex, at);
  const patch: Record<string, string | null> = { [statsKey(rid)]: JSON.stringify(next) };
  const closed = closedSwitchIntervals(stats, next, at);
  if (closed.length) {
    const chunks = encodeSwitchHistory([...parseSwitchHistory(answers, rid), ...closed]);
    historyKeys(rid).forEach((key, i) => {
      if ((answers[key] ?? null) !== chunks[i]) patch[key] = chunks[i] ?? null;
    });
  }
  return patch;
}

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
export function saveFreeUse(me: string, rid: string, on: boolean) {
  return withStatusWrite(async () => {
    if (!me || !rid) throw new Error("Sign in again to change your free use status.");
    const { answers } = await readOwnDesire(me);
    if (on && parseNoSex(answers, rid).on)
      throw new Error("Turn off NO SEX yourself before enabling Free use.");
    if (parseFreeUse(answers, rid).on === on) return;
    const key = checkInKey(rid);
    const at = Date.now();
    await patchDesireAnswers(me, {
      [key + "/free_use"]: on ? "on" : "off",
      [key + "/free_use_updated"]: new Date(at).toISOString(),
      ...statsPatch(answers, rid, on, parseNoSex(answers, rid).on, at),
    });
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
export function saveNoSex(me: string, rid: string, on: boolean) {
  return withStatusWrite(async () => {
    if (!me || !rid) throw new Error("Sign in again to change your no-sex status.");
    const { answers } = await readOwnDesire(me);
    if (parseNoSex(answers, rid).on === on) return;
    const key = checkInKey(rid);
    const at = Date.now();
    const now = new Date(at).toISOString();
    // One patch closes the Free use interval when NO SEX is enabled.
    await patchDesireAnswers(me, {
      [key + "/no_sex"]: on ? "on" : "off",
      [key + "/no_sex_updated"]: now,
      [key + "/no_sex_recommended_for"]: null,
      [key + "/free_use"]: "off",
      [key + "/free_use_updated"]: now,
      ...statsPatch(answers, rid, false, on, at),
    });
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
