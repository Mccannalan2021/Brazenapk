import { recentPerformance } from "./performance";

// Deliberate, short, local probe: no telemetry, native permissions or background polling.
export type FrameProbe = { callbacks: number; elapsedMs: number; averageIntervalMs: number; p95IntervalMs: number; maxIntervalMs: number };
export function summarizeIntervals(intervals: readonly number[]): FrameProbe | null {
  const valid = intervals.filter(n => Number.isFinite(n) && n > 0).slice(0, 300).sort((a,b)=>a-b);
  if (!valid.length) return null;
  const total = valid.reduce((a,b)=>a+b,0);
  return { callbacks: valid.length, elapsedMs: Math.round(total), averageIntervalMs: Math.round(total/valid.length), p95IntervalMs: Math.round(valid[Math.ceil(valid.length*0.95)-1]), maxIntervalMs: Math.round(valid[valid.length-1]) };
}
export function readLabMetrics() {
  return recentPerformance().map(row => ({
    ...row,
    // Targets for investigation, not an assertion of measured end-to-end UI latency.
    targetMs: row.metric.startsWith("network:") ? 300 : row.metric === "startup:js-to-home-data" ? 2000 : null,
  }));
}
