export const GRACE_MS = 24 * 60 * 60 * 1000;

// Three digits of days, plus a partial day. Empty fields count as zero.
export function durationMinutes(days: string, hours: string, minutes: string) {
  if (![days, hours, minutes].every((v) => /^\d*$/.test(v))) return null;
  if (+days > 999 || +hours > 23 || +minutes > 59) return null;
  return +days * 1440 + +hours * 60 + +minutes || null;
}

export function rewardCountdown(deadline: string, now: number) {
  const due = Date.parse(deadline);
  const grace = now >= due;
  const end = grace ? due + GRACE_MS : due;
  if (!Number.isFinite(end) || now >= end) return null;
  const seconds = Math.ceil((end - now) / 1000);
  const days = Math.floor(seconds / 86400);
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
  return { grace, end, remaining: (days ? days + "d " : "") + clock };
}
