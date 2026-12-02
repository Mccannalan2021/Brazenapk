export const PERIOD_STATES = [
  "Not shared",
  "No period",
  "Period started",
  "Light flow",
  "Medium flow",
  "Heavy flow",
  "Spotting",
  "Period ended",
];
export type CalendarEntry = {
  type: "calendar-entry";
  version: 1;
  date: string;
  positions: string;
  toys: string;
  acts: string;
  orgasm: string;
  liked: string;
  disliked: string;
  notes: string;
  stress: number | null;
  loved: number | null;
  period: string;
  /** Optional private photo (storage path from lib/bm/photos). Older entries have none. */
  photo?: string;
};
export function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function validDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T12:00:00");
  return Number.isFinite(d.getTime()) && dayKey(d) === value;
}
export function calendarData(body: string): CalendarEntry | null {
  try {
    const x = JSON.parse(body);
    if (
      x?.type !== "calendar-entry" ||
      x.version !== 1 ||
      !validDay(x.date) ||
      !["positions", "toys", "acts", "orgasm", "liked", "disliked", "notes"].every(
        (k) => typeof x[k] === "string",
      ) ||
      !PERIOD_STATES.includes(x.period) ||
      ![x.stress, x.loved].every((n) => n === null || (Number.isInteger(n) && n >= 1 && n <= 10))
    )
      return null;
    // Photos are optional and read leniently: anything that isn't a path string is dropped.
    const entry = { ...x } as CalendarEntry;
    if (typeof entry.photo !== "string" || !entry.photo) delete entry.photo;
    return entry;
  } catch {
    return null;
  }
}
