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

/** Latest completed intervals, chunked to stay below the backend's 600-character answer limit. */
export type SwitchInterval = [0 | 1, number, number];
export const SWITCH_HISTORY_CHUNKS = 8;
const CHUNK_SIZE = 15;

export function decodeSwitchHistory(chunks: (string | undefined)[]): SwitchInterval[] {
  const result: SwitchInterval[] = [];
  for (const raw of chunks) {
    try {
      const rows: unknown = JSON.parse(raw ?? "[]");
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        if (Array.isArray(row) && row.length === 3 && (row[0] === 0 || row[0] === 1) &&
            validNumber(row[1]) && validNumber(row[2]) && row[2] >= row[1])
          result.push(row as SwitchInterval);
      }
    } catch { /* Ignore invalid history chunks. */ }
  }
  return result.sort((a, b) => a[1] - b[1] || a[2] - b[2])
    .slice(-SWITCH_HISTORY_CHUNKS * CHUNK_SIZE);
}

export function encodeSwitchHistory(history: SwitchInterval[]): (string | null)[] {
  const recent = history.slice(-SWITCH_HISTORY_CHUNKS * CHUNK_SIZE);
  return Array.from({ length: SWITCH_HISTORY_CHUNKS }, (_, i) => {
    const chunk = recent.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
    return chunk.length ? JSON.stringify(chunk) : null;
  });
}

export function closedSwitchIntervals(before: SwitchStats, after: SwitchStats, at: number): SwitchInterval[] {
  const result: SwitchInterval[] = [];
  if (before.free.startedAt !== null && after.free.startedAt === null)
    result.push([0, before.free.startedAt, Math.max(at, before.free.startedAt)]);
  if (before.noSex.startedAt !== null && after.noSex.startedAt === null)
    result.push([1, before.noSex.startedAt, Math.max(at, before.noSex.startedAt)]);
  return result;
}

export function calendarSwitchIntervals(history: SwitchInterval[], stats: SwitchStats, freeOn: boolean, noSexOn: boolean, now: number): SwitchInterval[] {
  const result = [...history];
  if (freeOn && !noSexOn && stats.free.startedAt !== null && now >= stats.free.startedAt)
    result.push([0, stats.free.startedAt, now]);
  if (noSexOn && stats.noSex.startedAt !== null && now >= stats.noSex.startedAt)
    result.push([1, stats.noSex.startedAt, now]);
  return result;
}

/** Clip each interval to the local calendar day; handles DST and overnight intervals. */
export function switchDayStats(intervals: SwitchInterval[], day: Date) {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
  const out = { freeMs: 0, noSexMs: 0, freeCount: 0, noSexCount: 0 };
  for (const [mode, from, to] of intervals) {
    const duration = Math.min(to, end) - Math.max(from, start);
    if (duration <= 0) continue;
    if (mode === 0) { out.freeMs += duration; out.freeCount++; }
    else { out.noSexMs += duration; out.noSexCount++; }
  }
  return out;
}
