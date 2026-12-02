import { useMemo, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import * as Network from "expo-network";
import { randomUUID } from "expo-crypto";
import { type Note, insertNote, noteJson, notifyAboutNote, updateNote } from "./notes";
import { type Photo, uploadPhoto, validPhotoPath } from "./photos";
import { type DiagEntry, type Diagnostics, compactDiagnostics } from "./diagnostics";

/**
 * Log a Bug: one shared, permanent Bug Log for both partners.
 *
 * Stored in relationship-scoped bm_notes rows (both read, any member inserts, author-only
 * edits, nobody deletes):
 *   report  {type:"bug-report", version:1, title, details, severity, where:{path, breadcrumb},
 *            photo?, photo_failed?, diagnostics, role, logged_at, key?}   note title "Bug · <title>"
 *   status  {type:"bug-status", version:1, report_id, status, by_role}    note title "Bug status · …"
 * Current status = the latest bug-status note for that report (default "open"). Either partner
 * may change it; every change is its own timestamped, attributed row.
 *
 * Reports never get lost: every submission goes through an on-device queue (web localStorage,
 * native SecureStore in small chunks) and is retried with exponential backoff, on app focus and
 * on reconnect. The client-generated id makes every retry idempotent (23505 = already saved).
 */
export type Severity = "annoying" | "broken" | "blocking";
export const SEVERITIES: { key: Severity; label: string }[] = [
  { key: "annoying", label: "Annoying" },
  { key: "broken", label: "Broken" },
  { key: "blocking", label: "Blocking" },
];
export type BugStatus = "open" | "in_progress" | "fixed";
export const STATUS_LABEL: Record<BugStatus, string> = {
  open: "Open",
  in_progress: "In progress",
  fixed: "Fixed",
};
export type Role = "husband" | "wife";
export type BugWhere = { path: string; breadcrumb: string };
export const TITLE_MAX = 120;
export const DETAILS_MAX = 4000;

export type BugReport = {
  type: "bug-report";
  version: 1;
  title: string;
  details: string;
  severity: Severity;
  where: BugWhere;
  photo?: string;
  /** The photo couldn't be uploaded; the author can retry it from the log. */
  photo_failed?: boolean;
  diagnostics: Diagnostics | null;
  role: Role;
  logged_at: string;
  /** Known-issue register key (e.g. "BUG-01"). */
  key?: string;
  /** Switched couples: "feature" for a feature request (contract B6); absent = a bug. */
  kind?: "feature";
};
export type BugStatusData = {
  type: "bug-status";
  version: 1;
  report_id: string;
  status: BugStatus;
  by_role: Role;
};
export type StatusChange = {
  id: string;
  status: BugStatus;
  role: Role;
  authorId: string;
  at: string;
};
export type BugEntry = {
  id: string;
  authorId: string;
  at: string;
  report: BugReport;
  status: BugStatus;
  /** Logged, then every status change, oldest first. */
  history: StatusChange[];
  /** Still on this device: being sent now, or waiting to retry. */
  pending?: { sending: boolean; attempts: number; lastError?: string };
};

// ---------------------------------------------------------------------------------------------
// Parsing (defensive: a partner's device wrote these).

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isSeverity = (v: unknown): v is Severity =>
  v === "annoying" || v === "broken" || v === "blocking";
const isStatus = (v: unknown): v is BugStatus =>
  v === "open" || v === "in_progress" || v === "fixed";
const isRole = (v: unknown): v is Role => v === "husband" || v === "wife";

function parseEntries(v: unknown): DiagEntry[] {
  if (!Array.isArray(v)) return [];
  const out: DiagEntry[] = [];
  for (const raw of v.slice(-20)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const at = str(r.at, 40);
    const count = typeof r.count === "number" && r.count > 1 ? Math.round(r.count) : undefined;
    if (r.kind === "error") out.push({ kind: "error", at, message: str(r.message, 300), count });
    else if (r.kind === "request")
      out.push({
        kind: "request",
        at,
        method: str(r.method, 10),
        path: str(r.path, 160),
        status: typeof r.status === "number" ? r.status : 0,
        message: str(r.message, 120) || undefined,
        count,
      });
  }
  return out;
}

export function parseDiagnostics(v: unknown): Diagnostics | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const d = v as Record<string, unknown>;
  const vp = (d.viewport && typeof d.viewport === "object" ? d.viewport : {}) as Record<
    string,
    unknown
  >;
  const net = (d.network && typeof d.network === "object" ? d.network : {}) as Record<
    string,
    unknown
  >;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  return {
    at: str(d.at, 40),
    appVersion: str(d.appVersion, 40) || "unknown",
    build: str(d.build, 40) || "unknown",
    runtime: str(d.runtime, 40),
    platform: str(d.platform, 20),
    device: str(d.device, 80),
    os: str(d.os, 60),
    browser: str(d.browser, 200) || undefined,
    viewport: { width: num(vp.width), height: num(vp.height), scale: num(vp.scale) },
    network: {
      online: typeof net.online === "boolean" ? net.online : null,
      type: str(net.type, 20) || undefined,
    },
    recent: parseEntries(d.recent),
    routes: Array.isArray(d.routes)
      ? d.routes
          .slice(-10)
          .map((r) => {
            const x = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
            return { path: str(x.path, 120), at: str(x.at, 40) };
          })
          .filter((r) => !!r.path)
      : [],
  };
}

export function parseBug(x: Record<string, unknown>): BugReport | null {
  if (x.type !== "bug-report") return null;
  const title = str(x.title, TITLE_MAX);
  if (!title) return null;
  const w = (x.where && typeof x.where === "object" ? x.where : {}) as Record<string, unknown>;
  return {
    type: "bug-report",
    version: 1,
    title,
    details: str(x.details, DETAILS_MAX),
    severity: isSeverity(x.severity) ? x.severity : "broken",
    where: { path: str(w.path, 120), breadcrumb: str(w.breadcrumb, 120) },
    ...(typeof x.photo === "string" && x.photo ? { photo: x.photo } : {}),
    ...(x.photo_failed === true ? { photo_failed: true } : {}),
    diagnostics: parseDiagnostics(x.diagnostics),
    role: isRole(x.role) ? x.role : "wife",
    logged_at: str(x.logged_at, 40),
    ...(typeof x.key === "string" && x.key ? { key: x.key.slice(0, 12) } : {}),
    ...(x.kind === "feature" ? { kind: "feature" as const } : {}),
  };
}

function parseStatusNote(x: Record<string, unknown>): BugStatusData | null {
  if (x.type !== "bug-status" || typeof x.report_id !== "string" || !isStatus(x.status))
    return null;
  return {
    type: "bug-status",
    version: 1,
    report_id: x.report_id,
    status: x.status,
    by_role: isRole(x.by_role) ? x.by_role : "wife",
  };
}

/** A photo path is shown only when it belongs to this relationship's private folder. */
export function bugPhoto(report: BugReport, rid: string) {
  return report.photo && validPhotoPath(report.photo, rid) ? report.photo : null;
}

export function noteTitle(title: string) {
  return "Bug · " + title.trim();
}

// ---------------------------------------------------------------------------------------------
// On-device queue.

type Queued = {
  id: string;
  rid: string;
  uid: string;
  report: BugReport;
  queuedAt: string;
  attempts: number;
  lastError?: string;
  nextAt: number;
  /** A photo was chosen. It lives in memory only; after a restart the report goes without it. */
  hasPhoto: boolean;
  photoId: string;
};
type Sent = { rid: string; uid: string; report: BugReport; at: string };
type LocalStatus = { id: string; rid: string; authorId: string; at: string; data: BugStatusData };

const state = {
  queue: [] as Queued[],
  sending: new Set<string>(),
  sent: new Map<string, Sent>(),
  statuses: [] as LocalStatus[],
  /** Increments whenever a report reaches the backend (screens refresh on it). */
  delivered: 0,
  version: 0,
};
const photos = new Map<string, Photo>();
const listeners = new Set<() => void>();
let currentUid: string | null = null;
let loaded = false;
let loading: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
let again = false;

function emit() {
  state.version++;
  listeners.forEach((fn) => fn());
}

// Storage: one index key plus small chunks per queued report (SecureStore values should
// stay under ~2 KB; 600 UTF-16 units is at most ~1.8 KB of UTF-8).
const INDEX_KEY = "bm-bugq-index";
const CHUNK = Platform.OS === "web" ? 100000 : 600;
const chunkKey = (id: string, i: number) => "bm-bugq-" + id + "-" + i;
type IndexItem = { id: string; n: number };
const kv = {
  async get(key: string): Promise<string | null> {
    try {
      if (Platform.OS === "web") return globalThis.localStorage?.getItem(key) ?? null;
      return await SecureStore.getItemAsync(key);
    } catch {
      return null;
    }
  },
  async set(key: string, value: string) {
    if (Platform.OS === "web") globalThis.localStorage?.setItem(key, value);
    else await SecureStore.setItemAsync(key, value);
  },
  async del(key: string) {
    try {
      if (Platform.OS === "web") globalThis.localStorage?.removeItem(key);
      else await SecureStore.deleteItemAsync(key);
    } catch {
      // ignore
    }
  },
};
function split(text: string) {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(text.length, i + CHUNK);
    // Never cut a surrogate pair in half.
    const code = text.charCodeAt(end - 1);
    if (end < text.length && code >= 0xd800 && code <= 0xdbff) end--;
    out.push(text.slice(i, end));
    i = end;
  }
  return out.length ? out : [""];
}
async function readIndex(): Promise<IndexItem[]> {
  try {
    const raw = await kv.get(INDEX_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter(
          (x): x is IndexItem =>
            !!x && typeof x === "object" && typeof x.id === "string" && typeof x.n === "number",
        )
      : [];
  } catch {
    return [];
  }
}
// Storage operations run one at a time, in order.
let chain: Promise<void> = Promise.resolve();
function serial(op: () => Promise<void>) {
  chain = chain.then(op).catch(() => undefined);
  return chain;
}
function persist(item: Queued) {
  return serial(async () => {
    const copy: Queued = {
      ...item,
      report: {
        ...item.report,
        diagnostics: item.report.diagnostics
          ? compactDiagnostics(item.report.diagnostics, Platform.OS === "web" ? 8000 : 2500)
          : null,
      },
    };
    const parts = split(JSON.stringify(copy));
    const index = await readIndex();
    const old = index.find((x) => x.id === item.id);
    for (let i = 0; i < parts.length; i++) await kv.set(chunkKey(item.id, i), parts[i]);
    if (old) for (let i = parts.length; i < old.n; i++) await kv.del(chunkKey(item.id, i));
    const next = index.filter((x) => x.id !== item.id).concat({ id: item.id, n: parts.length });
    await kv.set(INDEX_KEY, JSON.stringify(next));
  });
}
function unpersist(id: string) {
  return serial(async () => {
    const index = await readIndex();
    const old = index.find((x) => x.id === id);
    await kv.set(INDEX_KEY, JSON.stringify(index.filter((x) => x.id !== id)));
    if (old) for (let i = 0; i < old.n; i++) await kv.del(chunkKey(id, i));
  });
}
function loadPersisted() {
  if (loaded) return Promise.resolve();
  loading ??= serial(async () => {
    const index = await readIndex();
    const bad: string[] = [];
    for (const { id, n } of index) {
      if (state.queue.some((q) => q.id === id)) continue;
      let text = "";
      for (let i = 0; i < n; i++) text += (await kv.get(chunkKey(id, i))) ?? "";
      try {
        const item = JSON.parse(text) as Queued;
        const report = parseBug(item.report as unknown as Record<string, unknown>);
        if (!report || typeof item.rid !== "string" || typeof item.uid !== "string")
          throw new Error("bad");
        state.queue.push({ ...item, report, id, attempts: 0, nextAt: 0 });
      } catch {
        bad.push(id);
      }
    }
    if (bad.length) {
      await kv.set(INDEX_KEY, JSON.stringify(index.filter((x) => !bad.includes(x.id))));
      for (const id of bad) {
        const n = index.find((x) => x.id === id)?.n ?? 0;
        for (let i = 0; i < n; i++) await kv.del(chunkKey(id, i));
      }
    }
    loaded = true;
    emit();
  });
  return loading;
}

function friendly(e: unknown) {
  const m = e instanceof Error ? e.message : "";
  if (!m || /fetch|network|timed? ?out|failed to/i.test(m)) return "No connection yet";
  return m.slice(0, 140);
}
function backoff(attempts: number) {
  return Math.min(2000 * 2 ** Math.max(0, attempts - 1), 5 * 60_000);
}
function schedule() {
  if (timer) clearTimeout(timer);
  timer = null;
  const due = state.queue.filter((q) => q.uid === currentUid).map((q) => q.nextAt);
  if (!currentUid || !due.length) return;
  const wait = Math.max(500, Math.min(...due) - Date.now());
  timer = setTimeout(() => void flush(), wait);
}

/** Keeps the report under the 20 000-character note limit. */
function fit(report: BugReport): BugReport {
  if (JSON.stringify(report).length < 19000 || !report.diagnostics) return report;
  const others = JSON.stringify({ ...report, diagnostics: null }).length;
  return { ...report, diagnostics: compactDiagnostics(report.diagnostics, 18500 - others) };
}

async function attempt(item: Queued) {
  state.sending.add(item.id);
  emit();
  try {
    let report = item.report;
    const photo = photos.get(item.id);
    let photoFailed = false;
    if (photo && !report.photo) {
      try {
        const path = await uploadPhoto(item.rid, item.uid, photo, item.photoId);
        report = { ...report, photo: path };
        item.report = report;
        void persist(item);
      } catch {
        photoFailed = true;
      }
    } else if (item.hasPhoto && !photo && !report.photo) photoFailed = true;
    const toSave: BugReport = photoFailed ? { ...report, photo_failed: true } : report;
    await insertNote(item.rid, item.uid, item.id, noteTitle(toSave.title), fit(toSave));
    void notifyAboutNote(item.id).catch(() => false);
    state.queue = state.queue.filter((q) => q.id !== item.id);
    state.sent.set(item.id, {
      rid: item.rid,
      uid: item.uid,
      report: toSave,
      at: new Date().toISOString(),
    });
    // Keep the photo in memory so the author can tap Retry photo.
    if (!photoFailed) photos.delete(item.id);
    state.delivered++;
    void unpersist(item.id);
  } catch (e) {
    item.attempts++;
    item.lastError = friendly(e);
    item.nextAt = Date.now() + backoff(item.attempts);
  } finally {
    state.sending.delete(item.id);
    emit();
  }
}

/** Sends everything that's due (or everything, when forced: focus, reconnect, Send now). */
export async function flush(force = false) {
  if (force) state.queue.forEach((q) => (q.nextAt = 0));
  if (flushing) {
    again = true;
    return;
  }
  if (!currentUid) return;
  flushing = true;
  try {
    do {
      again = false;
      const now = Date.now();
      for (const item of [...state.queue]) {
        if (item.uid !== currentUid || item.nextAt > now) continue;
        if (!state.queue.includes(item)) continue;
        await attempt(item);
      }
    } while (again);
  } finally {
    flushing = false;
    schedule();
  }
}

/**
 * Starts the queue for the signed-in person (called by the global QuoteHost): loads anything
 * left on the device, retries on app focus and when the connection comes back.
 */
export function startBugQueue(uid: string | null): () => void {
  currentUid = uid;
  if (!uid) {
    if (timer) clearTimeout(timer);
    timer = null;
    emit();
    return () => undefined;
  }
  void loadPersisted().then(() => flush(true));
  const subs: (() => void)[] = [];
  const app = AppState.addEventListener("change", (s) => {
    if (s === "active") void flush(true);
  });
  subs.push(() => app.remove());
  if (Platform.OS === "web") {
    const w = globalThis as unknown as {
      addEventListener?: (t: string, fn: () => void) => void;
      removeEventListener?: (t: string, fn: () => void) => void;
    };
    const online = () => void flush(true);
    w.addEventListener?.("online", online);
    subs.push(() => w.removeEventListener?.("online", online));
  } else {
    try {
      let wasOnline = true;
      const sub = Network.addNetworkStateListener((e) => {
        const online = e.isConnected !== false && e.isInternetReachable !== false;
        if (online && !wasOnline) void flush(true);
        wasOnline = online;
      });
      subs.push(() => sub.remove());
    } catch {
      // Focus retries and backoff still cover it.
    }
  }
  return () => {
    subs.forEach((fn) => fn());
    if (timer) clearTimeout(timer);
    timer = null;
  };
}

/** Logs a report: shows instantly, saves on the device, then sends (and keeps retrying). */
export function submitBug(input: {
  rid: string;
  uid: string;
  role: Role;
  title: string;
  details: string;
  severity: Severity;
  where: BugWhere;
  photo: Photo | null;
  diagnostics: Diagnostics | null;
  feature?: boolean;
}) {
  const title = input.title.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX);
  if (!title) throw new Error("Give it a short title first.");
  const id = randomUUID();
  const report: BugReport = {
    type: "bug-report",
    version: 1,
    title,
    details: input.details.trim().slice(0, DETAILS_MAX),
    severity: input.severity,
    where: {
      path: input.where.path.slice(0, 120),
      breadcrumb: input.where.breadcrumb.slice(0, 120),
    },
    diagnostics: input.diagnostics ? compactDiagnostics(input.diagnostics, 9000) : null,
    role: input.role,
    logged_at: new Date().toISOString(),
    ...(input.feature ? { kind: "feature" as const } : {}),
  };
  enqueue({ id, rid: input.rid, uid: input.uid, report, photo: input.photo });
  return id;
}

function enqueue({
  id,
  rid,
  uid,
  report,
  photo,
}: {
  id: string;
  rid: string;
  uid: string;
  report: BugReport;
  photo: Photo | null;
}) {
  const item: Queued = {
    id,
    rid,
    uid,
    report,
    queuedAt: new Date().toISOString(),
    attempts: 0,
    nextAt: 0,
    hasPhoto: !!photo,
    photoId: randomUUID(),
  };
  if (photo) photos.set(id, photo);
  state.queue.unshift(item);
  emit();
  void persist(item);
  void flush();
}

/** Drops a stuck report from this device (only offered after several failed attempts). */
export function discardQueued(id: string) {
  state.queue = state.queue.filter((q) => q.id !== id);
  photos.delete(id);
  emit();
  void unpersist(id);
}

/** Either partner moves a report along. Shows immediately; rolls back if it can't be saved. */
export async function setBugStatus(
  rid: string,
  uid: string,
  role: Role,
  reportId: string,
  status: BugStatus,
) {
  const id = randomUUID();
  const data: BugStatusData = {
    type: "bug-status",
    version: 1,
    report_id: reportId,
    status,
    by_role: role,
  };
  state.statuses.push({ id, rid, authorId: uid, at: new Date().toISOString(), data });
  emit();
  try {
    await insertNote(rid, uid, id, "Bug status · " + STATUS_LABEL[status], data);
  } catch (e) {
    state.statuses = state.statuses.filter((s) => s.id !== id);
    emit();
    throw e;
  }
}

/** The photo that didn't make it, still in memory on this device (if any). */
export function heldPhoto(id: string) {
  return photos.get(id) ?? null;
}

/** Author-only: uploads a photo for a report that went without one and updates the note. */
export async function attachPhoto(entry: BugEntry, rid: string, uid: string, photo: Photo) {
  const path = await uploadPhoto(rid, uid, photo);
  const report: BugReport = { ...entry.report, photo: path };
  delete report.photo_failed;
  await updateNote(entry.id, noteTitle(report.title), fit(report));
  photos.delete(entry.id);
  const sent = state.sent.get(entry.id);
  if (sent) state.sent.set(entry.id, { ...sent, report });
  emit();
}

// ---------------------------------------------------------------------------------------------
// Reading the log.

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
const getVersion = () => state.version;

export function useBugQueue() {
  const version = useSyncExternalStore(subscribe, getVersion, getVersion);
  return useMemo(
    () => ({
      queue: state.queue.slice(),
      sending: new Set(state.sending),
      sent: new Map(state.sent),
      statuses: state.statuses.slice(),
      delivered: state.delivered,
      version,
    }),
    [version],
  );
}

type QueueView = ReturnType<typeof useBugQueue>;

/** Every report for this relationship, waiting-to-send first, then newest first. */
export function bugEntries(
  notes: Note[],
  view: QueueView,
  rid: string,
  uid: string | undefined,
): BugEntry[] {
  const reports = new Map<string, { authorId: string; created: string; report: BugReport }>();
  const changes = new Map<string, StatusChange[]>();
  const seen = new Set<string>();
  for (const note of notes) {
    const x = noteJson(note.body);
    if (!x) continue;
    if (x.type === "bug-report") {
      const report = parseBug(x);
      if (report)
        reports.set(note.id, { authorId: note.author_id ?? "", created: note.created_at, report });
    } else if (x.type === "bug-status") {
      const s = parseStatusNote(x);
      if (!s) continue;
      seen.add(note.id);
      const list = changes.get(s.report_id) ?? [];
      list.push({
        id: note.id,
        status: s.status,
        role: s.by_role,
        authorId: note.author_id ?? "",
        at: note.created_at,
      });
      changes.set(s.report_id, list);
    }
  }
  for (const s of view.statuses) {
    if (s.rid !== rid || seen.has(s.id)) continue;
    const list = changes.get(s.data.report_id) ?? [];
    list.push({
      id: s.id,
      status: s.data.status,
      role: s.data.by_role,
      authorId: s.authorId,
      at: s.at,
    });
    changes.set(s.data.report_id, list);
  }
  for (const [id, s] of view.sent) {
    if (s.rid === rid && !reports.has(id))
      reports.set(id, { authorId: s.uid, created: s.at, report: s.report });
  }
  const entries: BugEntry[] = [];
  for (const [id, r] of reports) {
    const history = (changes.get(id) ?? []).sort((a, b) => a.at.localeCompare(b.at));
    entries.push({
      id,
      authorId: r.authorId,
      at: r.report.logged_at || r.created,
      report: r.report,
      status: history.length ? history[history.length - 1].status : "open",
      history,
    });
  }
  entries.sort((a, b) => b.at.localeCompare(a.at));
  const waiting: BugEntry[] = view.queue
    .filter((q) => q.rid === rid && q.uid === uid && !reports.has(q.id))
    .map((q) => ({
      id: q.id,
      authorId: q.uid,
      at: q.report.logged_at || q.queuedAt,
      report: q.report,
      status: "open" as const,
      history: [],
      pending: { sending: view.sending.has(q.id), attempts: q.attempts, lastError: q.lastError },
    }))
    .sort((a, b) => b.at.localeCompare(a.at));
  return [...waiting, ...entries];
}

// ---------------------------------------------------------------------------------------------
// Plain-text summary for the clipboard.

function shortTime(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      });
}

export function describeProblem(r: DiagEntry) {
  const times = r.count && r.count > 1 ? " ×" + r.count : "";
  return r.kind === "error"
    ? r.message + times
    : r.method +
        " " +
        r.path +
        " → " +
        (r.status ? String(r.status) : "no response") +
        (r.message ? " (" + r.message + ")" : "") +
        times;
}

export function deviceLine(d: Diagnostics) {
  return [
    d.device,
    d.os,
    "app " + d.appVersion + (d.build && d.build !== "unknown" ? " (" + d.build + ")" : ""),
    d.viewport.width ? d.viewport.width + "×" + d.viewport.height : "",
    d.network.online === false ? "offline" : d.network.online ? "online" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function openBugsText(entries: BugEntry[], who: (entry: BugEntry) => string) {
  const open = entries.filter((e) => e.status !== "fixed");
  const lines: string[] = [
    "Scott.AI — open bugs (" +
      open.length +
      ") · copied " +
      shortTime(new Date().toISOString()),
    "",
  ];
  open.forEach((e, i) => {
    const r = e.report;
    const sev = SEVERITIES.find((s) => s.key === r.severity)?.label ?? "Broken";
    lines.push(i + 1 + ". [" + sev + "] " + r.title);
    lines.push(
      "   Status: " +
        (e.pending ? "Waiting to send" : STATUS_LABEL[e.status]) +
        " · Logged by " +
        who(e) +
        " · " +
        shortTime(e.at),
    );
    if (r.where.breadcrumb || r.where.path)
      lines.push(
        "   Screen: " +
          (r.where.breadcrumb || r.where.path) +
          (r.where.path && r.where.breadcrumb ? " (" + r.where.path + ")" : ""),
      );
    if (r.details) lines.push("   What happened: " + r.details.replace(/\s*\n\s*/g, " / "));
    const d = r.diagnostics;
    if (d) {
      lines.push("   Device: " + deviceLine(d));
      const problems = d.recent.slice(-3).reverse();
      if (problems.length) {
        lines.push("   Recent problems:");
        problems.forEach((p) => lines.push("     - " + shortTime(p.at) + " " + describeProblem(p)));
      }
      const trail = d.routes.slice(-4).map((x) => x.path);
      if (trail.length) lines.push("   Last screens: " + trail.join(" → "));
    }
    lines.push("");
  });
  if (!open.length) lines.push("Nothing open. Everything’s behaving.");
  return lines.join("\n").trim() + "\n";
}
