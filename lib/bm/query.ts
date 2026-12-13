import { AppState, Platform } from "react-native";
import * as Network from "expo-network";
import { QueryClient, focusManager, onlineManager, type Query } from "@tanstack/react-query";
import { createRefreshQueue } from "./refresh-queue";
import { type RecordCache, loadRecords, recordNotes } from "./records";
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
      // Retain inactive datasets in memory across short navigation loops, but
      // never persist private records to unencrypted browser/device storage.
      gcTime: 10 * 60_000,
      refetchInterval: () => onlineManager.isOnline() ? pollDelay(30_000) : false,
      refetchIntervalInBackground: false,
      // App activation re-reads everything through the provider (records in full), so focus doesn't.
      refetchOnWindowFocus: false,
      // The provider already performs scoped reconnect reconciliation.
      refetchOnReconnect: false,
      // A struggling server isn't asked again at once; the next poll retries.
      retry: (failures) => failures < 2 && onlineManager.isOnline() && !serverStruggling(),
      retryDelay: (attempt) => pollDelay(attempt ? 2500 : 800) + Math.floor(Math.random()*250),
    },
  },
});

const currentQuery = (q: Query) => q.isActive() && queryClient.getQueryCache().find({queryKey:q.queryKey,exact:true}) === q;
const queuedRefresh = createRefreshQueue<Query>({
  current: currentQuery,
  fetching: q => q.state.fetchStatus === "fetching",
  refresh: q => queryClient.refetchQueries({queryKey:q.queryKey,exact:true,type:"active"},{cancelRefetch:false}),
});
/** Mark all matching queries stale; only active queries are fetched, with trailing reconciliation. */
export async function invalidateCoalesced(predicate: (q: Query) => boolean) {
  const queries = queryClient.getQueryCache().findAll({predicate});
  // Invalidation is synchronous internally before its resolved promise. Avoid yielding
  // before taking the active-query snapshot and scheduling the shared refreshes.
  void queryClient.invalidateQueries({predicate,refetchType:"none"});
  await Promise.all(queries.filter(currentQuery).map(queuedRefresh));
}

// Native connectivity pauses Query requests instead of repeatedly trying a known offline transport.
// Unknown connectivity remains online so older native runtimes retain their existing fallback.
if(Platform.OS!=="web"){
  onlineManager.setEventListener(setOnline=>{
    let alive=true,revision=0;
    let sub:{remove:()=>void}|undefined;
    const update=(state:Network.NetworkState)=>{if(alive)setOnline(state.isConnected!==false&&state.isInternetReachable!==false);};
    try{
      sub=Network.addNetworkStateListener(state=>{revision++;update(state);});
      const initial=revision;
      void Network.getNetworkStateAsync().then(state=>{if(revision===initial)update(state);}).catch(()=>undefined);
    }catch{/* Optional native connectivity module on older builds. */}
    return()=>{alive=false;sub?.remove();};
  });
}

// Native: polling pauses while the app is in the background.
if (Platform.OS !== "web")
  focusManager.setEventListener((setFocused) => {
    const sub = AppState.addEventListener("change", (s) => setFocused(s === "active"));
    return () => sub.remove();
  });

/** Every data query of one signed-in account starts with this. */
export const accountKey = (uid: string) => ["bm", uid] as const;
export const dataKey = (uid: string, rid: string, set: string) => ["bm", uid, rid, set] as const;

/**
 * Structured records are read incrementally: realtime marks the tables that changed and the next
 * read fetches only those (everything when asked for in full, after the channel (re)connects, or
 * every ten minutes as a safety net). Without a confirmed channel the full re-read runs at most once a minute, not
 * on every poll. The first read waits briefly for the channel so a cold start reads every table
 * once, not twice. Reads run one at a time per account.
 */
// Do not make the first screen wait seconds for a Realtime handshake. A late
// subscription marks the snapshot for reconciliation (including an in-flight first read).
const FIRST_READ_WAIT = 250;
const LIVE_FULL_EVERY = 10 * 60_000;
const OFFLINE_FULL_EVERY = 60_000;
const store = {
  key: "",
  cache: null as RecordCache | null,
  chain: Promise.resolve() as Promise<unknown>,
  live: false,
  full: false,
  fullAt: 0,
  generation: 0,
  /** Settles once the channel reports any status (or the wait runs out). */
  channel: gate(),
};
function gate() {
  let open = () => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

/** Forget everything read for the previous account. */
export function resetRecords() {
  store.generation++;
  store.key = "";
  store.cache = null;
  store.chain = Promise.resolve();
  store.live = false;
  store.full = false;
  store.fullAt = 0;
  store.channel = gate();
}
/** Realtime confirmed (or lost) for record tables. */
export function setRecordsLive(live: boolean) {
  // Anything written while the channel was down is caught by re-reading everything once.
  if (live && !store.live && store.key) store.full = true;
  store.live = live;
  store.channel.open();
}
/** The next records read re-reads every table. */
export function wantFullRecords() {
  store.full = true;
}

export async function readRecordsFor(uid: string, rid: string) {
  const key = uid + ":" + rid;
  if (store.key !== key) {
    // Do not make a new relationship wait on an old relationship's stalled
    // read; the generation check also rejects A -> B -> A late completions.
    store.generation++;
    store.key = key;
    store.cache = null;
    store.chain = Promise.resolve();
    store.fullAt = 0;
  }
  const ticket = store.generation;
  const next = store.chain.then(async () => {
    let prev = store.key === key ? store.cache : null;
    if (!prev) {
      await Promise.race([
        store.channel.promise,
        new Promise((resolve) => setTimeout(resolve, FIRST_READ_WAIT)),
      ]);
      prev = store.key === key ? store.cache : null;
    }
    if (ticket !== store.generation || store.key !== key)
      throw new Error("Record scope changed during loading.");
    const since = Date.now() - store.fullAt;
    const all =
      store.full || !prev || since > LIVE_FULL_EVERY || (!store.live && since > OFFLINE_FULL_EVERY);
    store.full = false;
    let cache: RecordCache;
    try {
      cache = await loadRecords(rid, prev, all);
    } catch (error) {
      // Do not lose a full reconciliation request after a transient failure,
      // and never carry a failed previous account's request into a new scope.
      if (all && ticket === store.generation && store.key === key) store.full = true;
      throw error;
    }
    // A request can finish after logout or a relationship switch. Reject the
    // stale result rather than returning it to any waiting old observer.
    if(ticket!==store.generation||store.key!==key)
      throw new Error("Record scope changed during loading.");
    store.cache=cache;
    if(all)store.fullAt=Date.now();
    return cache;
  });
  store.chain = next.catch(() => undefined);
  const cache = await next;
  if(ticket!==store.generation||store.key!==key)throw new Error("Record scope changed during loading.");
  return { notes: recordNotes(cache), loveNotes: cache.loveNotes };
}
