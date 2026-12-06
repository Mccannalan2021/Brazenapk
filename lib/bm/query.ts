import { AppState, Platform } from "react-native";
import { QueryClient, focusManager } from "@tanstack/react-query";
import { RECORD_SCOPES, type RecordCache, loadRecords, markDirty, recordNotes } from "./records";
import { pollDelay, serverStruggling } from "./poll";

/**
 * Server state lives in React Query, one query per data set and account (see lib/bm/data.ts).
 * Only queries a mounted screen uses are fetched; they poll every 30 s while the app and their
 * screen are in front, slower while the server struggles (lib/bm/poll.ts).
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchInterval: () => pollDelay(30_000),
      refetchIntervalInBackground: false,
      // The provider refreshes stale active queries on resume.
      refetchOnWindowFocus: false,
      // A struggling server isn't asked again at once; the next poll retries.
      retry: (failures) => failures < 2 && !serverStruggling(),
      retryDelay: (attempt) => (attempt ? 2500 : 800),
    },
  },
});

// Native: polling pauses while the app is in the background.
if (Platform.OS !== "web")
  focusManager.setEventListener((setFocused) => {
    const sub = AppState.addEventListener("change", (s) => setFocused(s === "active"));
    return () => sub.remove();
  });

/** Every data query of one signed-in account starts with this. */
export const accountKey = (uid: string) => ["bm", uid] as const;
export const dataKey = (uid: string, rid: string, set: string) => ["bm", uid, rid, set] as const;

/** Subsets share their parent key so existing writes refresh their projections. */
export function dataSetKey(uid: string, rid: string, set: string) {
  if (set === "currentTasks") return [...dataKey(uid, rid, "tasks"), "current"] as const;
  if (set !== "records" && Object.hasOwn(RECORD_SCOPES, set))
    return [...dataKey(uid, rid, "records"), set] as const;
  return dataKey(uid, rid, set);
}

/** Share table reads across record scopes. Reconcile after realtime reconnects and periodically. */
const LIVE_FULL_EVERY = 10 * 60_000;
const OFFLINE_FULL_EVERY = 60_000;
type RecordScope = keyof typeof RECORD_SCOPES;

function createRecordStore(key = "") {
  return {
    key,
    cache: null as RecordCache | null,
    chain: Promise.resolve() as Promise<unknown>,
    live: false,
    readWhileOffline: false,
  };
}
let store = createRecordStore();

/** Forget everything read for the previous account. */
export function resetRecords() {
  store = createRecordStore();
}

/** Realtime confirmed (or lost) for record tables. */
export function setRecordsLive(live: boolean) {
  if (live && !store.live && store.readWhileOffline) {
    wantFullRecords();
    store.readWhileOffline = false;
  }
  store.live = live;
}

/** The next read reconciles every requested table. */
export function wantFullRecords() {
  RECORD_SCOPES.records.forEach(markDirty);
}

export async function readRecordsFor(uid: string, rid: string, name: RecordScope) {
  const key = uid + ":" + rid;
  // The channel can subscribe before the first query.
  if (!store.key) store.key = key;
  else if (store.key !== key) store = createRecordStore(key);
  const current = store;
  const scope = RECORD_SCOPES[name] as readonly string[];
  const next = current.chain.then(async () => {
    if (!current.live) current.readWhileOffline = true;
    const cache = await loadRecords(
      rid,
      current.cache,
      scope,
      current.live ? LIVE_FULL_EVERY : OFFLINE_FULL_EVERY,
    );
    current.cache = cache;
    return {
      notes: recordNotes(cache, scope),
      loveNotes: scope.includes("bm_notes") ? cache.loveNotes : [],
    };
  });
  current.chain = next.catch(() => undefined);
  return next;
}
