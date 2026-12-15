/** Compact relationship-scoped switch statistics. No activity logs or performance targets. */
export type SwitchCount = { count: number; totalMs: number; startedAt: number | null };
export type SwitchStats = { since: number; free: SwitchCount; noSex: SwitchCount };

const validNumber = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const validCount = (x: unknown): x is SwitchCount => {
  if (!x || typeof x !== "object") return false;
  const c = x as SwitchCount;
  return validNumber(c.count) && validNumber(c.totalMs) &&
    (c.startedAt === null || (validNumber(c.startedAt) && c.count > 0));
};

export function decodeSwitchStats(raw?: string): SwitchStats | null {
  try {
    const x = JSON.parse(raw ?? "null") as SwitchStats | null;
    return x && validNumber(x.since) && validCount(x.free) && validCount(x.noSex) ? x : null;
  } catch {
    return null;
  }
}

const empty = (): SwitchCount => ({ count: 0, totalMs: 0, startedAt: null });

export function advanceSwitchCount(c: SwitchCount, on: boolean, at: number): SwitchCount {
  if (on && c.startedAt === null) return { ...c, count: c.count + 1, startedAt: at };
  if (!on && c.startedAt !== null)
    return { ...c, totalMs: c.totalMs + Math.max(0, at - c.startedAt), startedAt: null };
  return c;
}

export function advanceSwitchStats(s: SwitchStats, free: boolean, noSex: boolean, at: number): SwitchStats {
  return {
    ...s,
    free: advanceSwitchCount(s.free, free && !noSex, at),
    noSex: advanceSwitchCount(s.noSex, noSex, at),
  };
}

export function beginSwitchStats(free: boolean, noSex: boolean, at: number): SwitchStats {
  return advanceSwitchStats({ since: at, free: empty(), noSex: empty() }, free, noSex, at);
}

export function summarizeSwitch(c: SwitchCount, now: number) {
  const currentMs = c.startedAt === null ? 0 : Math.max(0, now - c.startedAt);
  const totalMs = c.totalMs + currentMs;
  return { count: c.count, currentMs, totalMs, averageMs: c.count ? totalMs / c.count : 0 };
}

export function formatSwitchDuration(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  return [days ? days + "d" : "", hours ? hours + "h" : "", mins + "m"].filter(Boolean).join(" ");
}
