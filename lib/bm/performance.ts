/**
 * Bounded, in-memory timing totals for developer diagnostics. No account identifiers,
 * URLs, message contents or request payloads; nothing is transmitted automatically.
 */
export type PerformanceSample = {
  metric: string;
  count: number;
  averageMs: number;
  maxMs: number;
};
const start = Date.now();
const samples = new Map<string, { count: number; total: number; max: number }>();
let homeReady = false;
const MAX_METRICS = 40;
export function recordPerformance(metric: string, elapsedMs: number) {
  // Accept only internal, fixed metric labels, never arbitrary URLs or user text.
  if (!/^(data:[a-zA-Z]+|network:(rpc|database|edge-function|auth|storage|other)|startup:js-to-home-data|interaction:(action|action-sync))$/.test(metric)) return;
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return;
  let entry = samples.get(metric);
  if (!entry) {
    if (samples.size >= MAX_METRICS) return;
    entry = { count: 0, total: 0, max: 0 };
    samples.set(metric, entry);
  }
  entry.count++;
  entry.total += elapsedMs;
  entry.max = Math.max(entry.max, elapsedMs);
}
export function markHomeDataReady() {
  if (homeReady) return;
  homeReady = true;
  recordPerformance("startup:js-to-home-data", Date.now() - start);
}
export function recentPerformance(): PerformanceSample[] {
  return [...samples].map(([metric, x]) => ({
    metric,
    count: x.count,
    averageMs: Math.round(x.total / x.count),
    maxMs: Math.round(x.max),
  })).sort((a, b) => b.maxMs - a.maxMs);
}
