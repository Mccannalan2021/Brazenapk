import { Dimensions, Platform } from "react-native";
import * as Application from "expo-application";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Network from "expo-network";
import { routeInfo } from "./routes";

/**
 * Lightweight, privacy-safe diagnostics for Log a Bug.
 *
 * Keeps (in memory only) the 20 most recent client errors and failed backend requests plus the
 * last 10 screens visited. Requests are recorded as method + path + status only — never
 * headers, bodies, query strings or tokens — and anything that looks like a token or an email
 * address is masked before it is stored.
 */
export type DiagEntry =
  | { kind: "error"; at: string; message: string; count?: number }
  | {
      kind: "request";
      at: string;
      method: string;
      path: string;
      status: number;
      message?: string;
      count?: number;
    };
export type RouteVisit = { path: string; at: string };
export type Diagnostics = {
  at: string;
  appVersion: string;
  build: string;
  runtime: string;
  platform: string;
  device: string;
  os: string;
  browser?: string;
  viewport: { width: number; height: number; scale: number };
  network: { online: boolean | null; type?: string };
  recent: DiagEntry[];
  routes: RouteVisit[];
};

export type FunctionActivity = { name: string; at: string; status: number; durationMs: number };
const functionActivity: FunctionActivity[] = [];
export function clearFunctionActivity() {
  functionActivity.length = 0;
}
export function recentFunctionActivity(): FunctionActivity[] {
  return functionActivity.map((entry) => ({ ...entry }));
}
function noteFunctionActivity(url: string, status: number, startedAt: number) {
  // Only a single function/RPC slug; never request arguments, tokens, IDs or content.
  try {
    const parsed = new URL(url);
    const match = parsed.pathname.match(/^\/(?:functions\/v1|rest\/v1\/rpc)\/([a-zA-Z][a-zA-Z0-9_-]{0,79})\/?$/);
    if (!match) return;
    functionActivity.push({
      name: match[1], at: new Date().toISOString(), status,
      durationMs: Math.max(0, Date.now() - startedAt),
    });
    if (functionActivity.length > 50) functionActivity.shift();
  } catch {
    // Diagnostic bookkeeping must not affect requests.
  }
}

const MAX_RECENT = 20;
const MAX_ROUTES = 10;

// Kept on globalThis so the buffers (and the console/handler patches) survive fast refresh.
type Store = { installed: boolean; recent: DiagEntry[]; routes: RouteVisit[] };
const holder = globalThis as typeof globalThis & { __bmDiagnostics?: Store };
const store: Store = (holder.__bmDiagnostics ??= { installed: false, recent: [], routes: [] });

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Masks tokens, keys, passwords and email addresses in free text. */
export function redact(text: string) {
  return text
    .replace(/eyJ[\w-]+\.[\w-]+\.?[\w-]*/g, "[token]")
    .replace(/\b(bearer)\s+[\w.~+/=-]+/gi, "$1 [token]")
    .replace(/\bsb_(?:publishable|secret)_[\w-]+/gi, "[key]")
    .replace(
      /\b(access_token|refresh_token|apikey|api_key|token|password|secret|authorization)(["']?\s*[:=]\s*["']?)[^\s"'&,}]+/gi,
      "$1$2[hidden]",
    )
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]");
}

function describe(x: unknown): string {
  if (x instanceof Error) return (x.name && x.name !== "Error" ? x.name + ": " : "") + x.message;
  if (typeof x === "string") return x;
  if (typeof x === "number" || typeof x === "boolean" || x == null) return String(x);
  try {
    return JSON.stringify(x).slice(0, 300);
  } catch {
    return Object.prototype.toString.call(x);
  }
}

function push(entry: DiagEntry) {
  const last = store.recent[store.recent.length - 1];
  const same =
    last &&
    last.kind === entry.kind &&
    (entry.kind === "error"
      ? last.kind === "error" && last.message === entry.message
      : last.kind === "request" &&
        last.path === entry.path &&
        last.status === entry.status &&
        last.method === entry.method);
  if (same) {
    // A burst of the same problem counts up instead of pushing everything else out.
    last.count = (last.count ?? 1) + 1;
    last.at = entry.at;
    return;
  }
  store.recent.push(entry);
  if (store.recent.length > MAX_RECENT) store.recent.splice(0, store.recent.length - MAX_RECENT);
}

/** Remembers a client-side error (console.error, uncaught errors, unhandled rejections). */
export function recordError(source: string, ...args: unknown[]) {
  let text = "";
  try {
    text = args.map(describe).join(" ");
  } catch {
    text = "Unreadable error";
  }
  // React formats some messages with %s placeholders; the arguments follow, which is enough.
  const message = redact(text).replace(/\s+/g, " ").trim().slice(0, 300);
  if (!message) return;
  push({
    kind: "error",
    at: new Date().toISOString(),
    message: source ? source + ": " + message : message,
  });
}

function cleanPath(url: string) {
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    path = url.split("#")[0].split("?")[0];
  }
  return redact(path).replace(UUID, ":id").slice(0, 160);
}

/** Remembers a failed request: method, path (no query), status and a short reason. */
export function recordRequest(method: string, url: string, status: number, message?: string) {
  push({
    kind: "request",
    at: new Date().toISOString(),
    method: method.toUpperCase(),
    path: cleanPath(url),
    status,
    ...(message ? { message: redact(message).slice(0, 120) } : {}),
  });
}

/**
 * fetch for the Supabase client: identical behaviour, but non-2xx responses and network
 * failures are noted (method, path, status, time). Nothing else about the request is read.
 */
export const recordingFetch: typeof fetch = async (input, init) => {
  let method = "GET";
  let url = "";
  try {
    method =
      init?.method ||
      (typeof input === "object" && "method" in input && typeof input.method === "string"
        ? input.method
        : "GET");
    url =
      typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
  } catch {
    // Never let bookkeeping break a request.
  }
  const startedAt = Date.now();
  try {
    const response = await globalThis.fetch(input, init);
    noteFunctionActivity(url, response.status, startedAt);
    if (!response.ok) recordRequest(method, url, response.status, response.statusText || undefined);
    return response;
  } catch (e) {
    const aborted = e instanceof Error && e.name === "AbortError";
    if (!aborted) noteFunctionActivity(url, 0, startedAt);
    if (!aborted)
      recordRequest(method, url, 0, e instanceof Error ? e.message : "Network request failed");
    throw e;
  }
};

type GlobalHandler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsLike = {
  getGlobalHandler?: () => GlobalHandler | undefined;
  setGlobalHandler?: (handler: GlobalHandler) => void;
};
type WebGlobal = {
  addEventListener?: (type: string, fn: (event: unknown) => void) => void;
};

/** Starts recording. Safe to call more than once (and across fast refresh). */
export function installDiagnostics() {
  if (store.installed) return;
  store.installed = true;
  try {
    // eslint-disable-next-line no-console
    const original = console.error;
    // eslint-disable-next-line no-console
    console.error = (...args: unknown[]) => {
      try {
        recordError("console", ...args);
      } catch {
        // ignore
      }
      original.apply(console, args);
    };
  } catch {
    // ignore
  }
  if (Platform.OS === "web") {
    const w = globalThis as unknown as WebGlobal;
    w.addEventListener?.("error", (event) => {
      const e = event as { error?: unknown; message?: string };
      recordError("uncaught", e.error ?? e.message ?? "Unknown error");
    });
    w.addEventListener?.("unhandledrejection", (event) => {
      recordError("unhandled promise", (event as { reason?: unknown }).reason ?? "Unknown reason");
    });
  } else {
    const utils = (globalThis as unknown as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
    if (utils?.setGlobalHandler) {
      const previous = utils.getGlobalHandler?.();
      utils.setGlobalHandler((error, isFatal) => {
        try {
          recordError(isFatal ? "fatal" : "uncaught", error);
        } catch {
          // ignore
        }
        previous?.(error, isFatal);
      });
    }
  }
}

/** Notes the screen the person is on (called by the globally mounted QuoteHost). */
export function recordRoute(path: string) {
  if (!path) return;
  const last = store.routes[store.routes.length - 1];
  if (last?.path === path) return;
  store.routes.push({ path, at: new Date().toISOString() });
  if (store.routes.length > MAX_ROUTES) store.routes.splice(0, store.routes.length - MAX_ROUTES);
}

/** Recent screens, oldest first. */
export function recentRoutes(): RouteVisit[] {
  return store.routes.map((r) => ({ ...r }));
}

/** Recent errors and failed requests, oldest first. */
export function recentProblems(): DiagEntry[] {
  return store.recent.map((r) => ({ ...r }));
}

function timeout<T>(ms: number, value: T) {
  return new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));
}

async function networkState(): Promise<Diagnostics["network"]> {
  if (Platform.OS === "web") {
    const online = (globalThis as { navigator?: { onLine?: boolean } }).navigator?.onLine;
    return { online: typeof online === "boolean" ? online : null };
  }
  try {
    const state = await Promise.race([Network.getNetworkStateAsync(), timeout(1500, null)]);
    if (!state) return { online: null };
    return {
      online:
        state.isConnected === false || state.isInternetReachable === false
          ? false
          : state.isConnected === true
            ? true
            : null,
      type: state.type ? String(state.type).toLowerCase() : undefined,
    };
  } catch {
    return { online: null };
  }
}

/** Everything attached to a bug report. No personal content, tokens or request bodies. */
export async function snapshot(): Promise<Diagnostics> {
  const web = Platform.OS === "web";
  const { width, height, scale } = Dimensions.get("window");
  const config = Constants.expoConfig;
  const device =
    [Device.brand ?? Device.manufacturer, Device.modelName]
      .filter((x, i, all) => !!x && all.indexOf(x) === i)
      .join(" ") || (web ? "Web browser" : "Unknown device");
  const os =
    [Device.osName ?? Platform.OS, Device.osVersion ?? String(Platform.Version ?? "")]
      .filter(Boolean)
      .join(" ") || Platform.OS;
  const userAgent = web
    ? (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent
    : undefined;
  return {
    at: new Date().toISOString(),
    appVersion: Application.nativeApplicationVersion ?? config?.version ?? "unknown",
    build:
      Application.nativeBuildVersion ??
      String(
        (Platform.OS === "android" ? config?.android?.versionCode : config?.ios?.buildNumber) ??
          (web ? "web" : "dev"),
      ),
    runtime: String(Constants.executionEnvironment ?? "unknown"),
    platform: Platform.OS,
    device,
    os,
    ...(userAgent ? { browser: userAgent.slice(0, 200) } : {}),
    viewport: { width: Math.round(width), height: Math.round(height), scale },
    network: await networkState(),
    recent: recentProblems(),
    routes: recentRoutes(),
  };
}

/**
 * Shrinks diagnostics to fit a character budget: drops the oldest problems first, then
 * shortens messages, then the browser string and route history.
 */
export function compactDiagnostics(d: Diagnostics, budget: number): Diagnostics {
  const out: Diagnostics = {
    ...d,
    recent: d.recent.map((r) => ({ ...r })),
    routes: d.routes.map((r) => ({ ...r })),
  };
  const size = () => JSON.stringify(out).length;
  while (size() > budget && out.recent.length > 5) out.recent.shift();
  if (size() > budget)
    out.recent = out.recent.map((r) =>
      r.kind === "error"
        ? { ...r, message: r.message.slice(0, 100) }
        : { ...r, message: r.message?.slice(0, 40) },
    );
  if (size() > budget) delete out.browser;
  while (size() > budget && out.routes.length > 3) out.routes.shift();
  while (size() > budget && out.recent.length) out.recent.shift();
  return out;
}

// ---------------------------------------------------------------------------------------------
// Friendly screen names (from the route registry), shared by Log a Bug and "Ask about this".

/** "Check in", "Profile", "Good Girl"… (falls back to a tidy version of the path). */
export function screenName(path: string) {
  const known = routeInfo(path);
  if (known) return known.title;
  const last = path.split("/").filter(Boolean).pop() ?? "";
  const words = last.replace(/[-_]+/g, " ").replace(/[[\]()]/g, "").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Lair";
}

/** "Lair › Check in", "Me › Profile", "Penance". */
export function breadcrumbFor(path: string) {
  const parent = routeInfo(path)?.parent;
  return (parent ? screenName(parent) + " › " : "") + screenName(path);
}
