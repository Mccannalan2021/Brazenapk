/** Countdown values are derived from an absolute deadline, never accumulated ticks. */
export function secondsUntil(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** Wake at the next displayed second boundary, with a tiny scheduling floor. */
export function nextSecondDelay(deadline: number, now: number): number {
  const left = deadline - now;
  if (left <= 0) return 0;
  return Math.max(1, left % 1000 || 1000);
}
