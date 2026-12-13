/**
 * Bounded, in-memory timing totals for developer diagnostics. No account identifiers,
 * URLs, message contents or request payloads; nothing is transmitted automatically.
 */
export type PerformanceSample = {
  metric: string;
  count: number;
  averageMs: number;
  maxMs: number;
  p95Ms: number;
  windowCount: number;
};
const start = Date.now();
const samples = new Map<string, { count: number; total: number; max: number; window: number[]; cursor: number }>();
let homeReady = false;
let homeMounted = false;
const MAX_METRICS = 60;
const DETAIL_ROUTES = {
  "/rest/v1/rpc/bm_records_snapshot_v1":"records-batch",
  "/rest/v1/rpc/bm_tasks_snapshot_v1":"tasks-batch",
  "/rest/v1/rpc/bm_refresh_habits":"habit-refresh",
  "/rest/v1/bm_habit_occurrences":"task-occurrences",
  "/rest/v1/bm_habits":"habit-definitions",
  "/rest/v1/bm_notifications":"notifications",
  "/rest/v1/rpc/bm_needs_approval":"approvals",
  "/rest/v1/rpc/bm_relationship_context":"membership",
  "/rest/v1/rpc/bm_balances":"balances",
  "/rest/v1/bm_points_ledger":"points-ledger",
} as const;
export function networkDetail(url: string): string | null {
  // Exact, compile-time route allowlist. Never export the URL or its query parameters.
  const path = url.replace(/^https?:\/\/[^/]+/i, "").split(/[?#]/,1)[0];
  if (!Object.prototype.hasOwnProperty.call(DETAIL_ROUTES,path)) return null;
  return "network-detail:" + DETAIL_ROUTES[path as keyof typeof DETAIL_ROUTES];
}
const detailMetrics = new Set<string>(Object.values(DETAIL_ROUTES).map(x => "network-detail:"+x));
export function recordPerformance(metric: string, elapsedMs: number) {
  // Accept only internal, fixed metric labels, never arbitrary URLs or user text.
  if (!/^(data:[a-zA-Z]+|network:(rpc|database|edge-function|auth|storage|other)|startup:js-to-home-(data|mount)|interaction:(action|next-js-frame))$/.test(metric) && !detailMetrics.has(metric) && metric !== "live-play:ambient-prepare" && metric !== "watchdog:js-delay" && metric !== "recovery:optional-host-error") return;
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return;
  let entry = samples.get(metric);
  if (!entry) {
    if (samples.size >= MAX_METRICS) return;
    entry = { count: 0, total: 0, max: 0, window: [], cursor: 0 };
    samples.set(metric, entry);
  }
  entry.count++;
  entry.total += elapsedMs;
  entry.max = Math.max(entry.max, elapsedMs);
  // Fixed-size ring, no array shifting or sorting on the request path.
  entry.window[entry.cursor] = elapsedMs;
  entry.cursor = (entry.cursor + 1) % 120;
}
export function markHomeMounted() {
  if (homeMounted) return;
  homeMounted = true;
  recordPerformance("startup:js-to-home-mount", Date.now() - start);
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
    p95Ms: Math.round([...x.window].sort((a, b) => a - b)[Math.ceil(x.window.length * 0.95) - 1]),
    windowCount: x.window.length,
  })).sort((a, b) => b.maxMs - a.maxMs);
}

/** Local investigation thresholds, not service guarantees or physical touch latency. */
export function performanceTargetMs(metric: string): number | null {
  if (metric === "interaction:next-js-frame") return 50;
  if (metric === "interaction:action") return 500;
  if (metric === "startup:js-to-home-mount") return 1000;
  if (metric === "startup:js-to-home-data") return 2000;
  if (/^network:(rpc|database|edge-function|auth|storage|other)$/.test(metric) || detailMetrics.has(metric)) return 300;
  if (metric === "watchdog:js-delay") return 100;
  return null;
}
export function rankPerformance(samples: readonly PerformanceSample[]) {
  return samples.map(row => {
    const targetMs = performanceTargetMs(row.metric);
    const aboveTarget = targetMs !== null && row.p95Ms > targetMs;
    return { ...row, targetMs, aboveTarget };
  }).sort((a, b) => Number(b.aboveTarget) - Number(a.aboveTarget)
    || (b.aboveTarget && a.aboveTarget ? b.p95Ms / b.targetMs! - a.p95Ms / a.targetMs! : b.p95Ms - a.p95Ms)
    || a.metric.localeCompare(b.metric));
}
