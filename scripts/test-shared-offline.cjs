const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
const source=fs.readFileSync("lib/bm/live-play-sync.ts","utf8"),exportsObj={};
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsObj,require:()=>({})});
const row={durations:[10,20],step_index:1,state:"running",remaining_ms:10000,deadline_at:"2026-12-01T00:00:10.000Z",server_now:"2026-12-01T00:00:02.000Z"};
assert.equal(exportsObj.sharedRemaining(row,1000,3500),6);
assert.equal(exportsObj.sharedElapsedSeconds(row,1000,3500),4.5);
assert.equal(exportsObj.sharedElapsedSeconds(row,1000,20000),10);
assert.equal(exportsObj.sharedElapsedSeconds({...row,state:"paused",remaining_ms:3500},1000,20000),6.5);
const vault=fs.readFileSync("lib/bm/offline-database.ts","utf8");
assert.match(vault,/aesEncryptAsync/);assert.match(vault,/aesDecryptAsync/);assert.match(vault,/assertScope\(s,e\)/);assert.match(vault,/supabase\.auth\.getUser\(\)/);assert.match(vault,/bm_relationship_context/);assert.match(vault,/eq\("ui_mode",m\.base\)/);
const match=fs.readFileSync("lib/bm/shared-audio-match.ts","utf8");assert.match(match,/SHA256/);assert.doesNotMatch(match,/\.upload\(/);
console.log("Shared clock calculations and offline contract checks passed.");

// Exercise the real queue and persistence code with in-memory native adapters.
function nativeStorage() {
  const files = new Map();
  let header;
  class File {
    constructor(_, name) { this.name = name; }
    get exists() { return files.has(this.name); }
    get size() { return files.get(this.name).length; }
    create() {}
    write(bytes) { files.set(this.name, bytes); }
    bytes() { return files.get(this.name); }
    delete() { files.delete(this.name); }
  }
  const key = { encoded: () => "key" };
  return {
    "react-native": { Platform: { OS: "android" } },
    "expo-file-system": { File, Paths: {} },
    "expo-secure-store": {
      isAvailableAsync: () => true,
      getItemAsync: () => header,
      setItemAsync: (_, value) => { header = value; },
      deleteItemAsync: () => { header = undefined; },
    },
    "expo-crypto": {
      randomUUID: require("node:crypto").randomUUID,
      AESEncryptionKey: { generate: () => key, import: () => key },
      AESSealedData: { fromCombined: bytes => bytes },
      aesEncryptAsync: bytes => ({ combined: () => bytes }),
      aesDecryptAsync: bytes => bytes,
    },
  };
}

async function testInterruptedSync() {
  const calls = [], api = {};
  let failure = true, account = "alice", relationship = "pair";
  const acknowledgements=[];
  let currentMode="original",missCompareOnce=true,inboxRefreshes=0;
  const adapters = {
    ...nativeStorage(),
    "@tanstack/react-query": { onlineManager: { isOnline: () => true } },
    "./query": {invalidateCoalesced:async predicate=>{inboxRefreshes++;assert.equal(predicate({queryKey:["bm","alice","pair","unread"]}),true);assert.equal(predicate({queryKey:["bm","bob","pair","unread"]}),false);}},
    "./client": { supabase: {
      auth: { getUser: () => ({ data: { user: { id: account } } }) },
      from: table=>{assert.equal(table,"bm_profiles");return {select:()=>({eq:()=>({maybeSingle:async()=>({data:{ui_mode:currentMode}})})}),update:patch=>({eq:()=>({eq:(_,expected)=>({select:async()=>{if(missCompareOnce){missCompareOnce=false;return {data:[]};}if(currentMode!==expected)return {data:[]};currentMode=patch.ui_mode;return {data:[{user_id:account}]};}})})})};},
      rpc: (name,args) => {if(name==="bm_mark_notification_read"){acknowledgements.push(args.notification_id);return {data:null};}return { data: { relationship_id: relationship } };},
    } },
    "./couple-experience": { setPrivateFavourite: async (_, id) => {
      calls.push(id);
      if (failure && id === "second") throw Error("Disconnected");
      if (id === "switch") api.setOfflineDatabaseScope("bob", "pair");
    } },
  };
  vm.runInNewContext(ts.transpileModule(vault, {compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  }}).outputText, { exports: api, require: name => adapters[name], TextEncoder, TextDecoder });
  const scope = ["alice", "pair"];
  api.setOfflineDatabaseScope(...scope);
  for (const id of ["first", "second", "third"]) await api.enqueueFavourite(...scope, id, true);
  account = "bob";
  await assert.rejects(api.syncOfflineMutations(...scope), /account/);
  account = "alice";
  relationship = "other";
  await assert.rejects(api.syncOfflineMutations(...scope), /relationship/);
  assert.deepEqual(calls, []);
  relationship = "pair";
  await assert.rejects(api.syncOfflineMutations(...scope), /Disconnected/);
  const partial = await api.readOfflineDatabase(...scope);
  assert.equal(partial.lastSync, null);
  assert.deepEqual(Array.from(partial.queue, m => m.promptId), ["second", "third"]);
  failure = false;
  await api.syncOfflineMutations(...scope, true);
  assert.deepEqual(calls, ["first", "second", "second", "third"]);
  assert.equal((await api.readOfflineDatabase(...scope)).queue.length, 0);
  const notification="12345678-1234-1234-1234-123456789abc";
  const kept=await api.saveRecordDraft(...scope,{kind:"note",recordId:notification,baseline:"2026-12-13T00:00:00Z",title:"Example",detail:"Local only"});
  assert.equal((await api.readOfflineDatabase(...scope)).drafts[0].detail,"Local only");
  await assert.rejects(api.saveRecordDraft(...scope,{...kept,recordId:"invalid"}),/Invalid/);
  await api.discardRecordDraft(...scope,"note",notification,kept.savedAt-1);
  assert.equal((await api.readOfflineDatabase(...scope)).drafts.length,1);
  await api.discardRecordDraft(...scope,"note",notification,kept.savedAt);
  assert.equal((await api.readOfflineDatabase(...scope)).drafts.length,0);
  await api.enqueueNotificationReads(...scope,[notification,notification]);
  await api.enqueueNotificationReads(...scope,[notification]);
  assert.equal((await api.readOfflineDatabase(...scope)).queue.length,1);
  await assert.rejects(api.enqueueNotificationReads(...scope,["invalid"]),/Invalid/);
  await api.syncOfflineMutations(...scope);
  assert.deepEqual(acknowledgements,[notification]);
  assert.equal((await api.readOfflineDatabase(...scope)).queue.length,0);
  assert.equal(inboxRefreshes,1);
  await api.enqueueNotificationReads(...scope,[notification]);
  await api.enqueueFavourite(...scope,"second",true);
  failure=true;
  await assert.rejects(api.syncOfflineMutations(...scope),/Disconnected/);
  assert.equal(inboxRefreshes,2);
  assert.equal((await api.readOfflineDatabase(...scope)).queue.length,1);
  failure=false;await api.syncOfflineMutations(...scope);
  await api.enqueueDisplayMode(...scope,"original","arcade");
  await api.syncOfflineMutations(...scope);
  let conflict=(await api.readOfflineDatabase(...scope)).queue[0];
  assert.equal(conflict.status,"conflict");
  await assert.rejects(api.retryDisplayConflict(...scope,conflict.id,"arcade"),/server setting changed/);
  await api.retryDisplayConflict(...scope,conflict.id,"original");
  assert.equal((await api.readOfflineDatabase(...scope)).queue[0].status,"pending");
  await api.syncOfflineMutations(...scope);
  assert.equal(currentMode,"arcade");
  assert.equal((await api.readOfflineDatabase(...scope)).queue.length,0);
  for (const id of ["switch", "never"]) await api.enqueueFavourite(...scope, id, true);
  await assert.rejects(api.syncOfflineMutations(...scope), /scope changed/);
  assert.equal(calls.at(-1), "switch");
  assert.equal((await api.readOfflineDatabase("bob", "pair")).queue.length, 0);
  console.log("Interrupted sync and account isolation checks passed.");
}
testInterruptedSync().catch(error => { console.error(error); process.exitCode = 1; });

async function testQuickReconnect() {
  let now = 100000, attempts = 0, online, cleanup, finish;
  const timers = new Map(), api = {};
  const adapters = {
    react: { useEffect: effect => { cleanup = effect(); } },
    "react-native": {
      Platform: { OS: "android" },
      AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) },
    },
    "@tanstack/react-query": { onlineManager: {
      isOnline: () => true, subscribe: fn => { online = fn; return () => {}; },
    } },
    "~/lib/bm/provider": { useBMScope: () => ({ uid: "alice", rid: "pair" }), useBM: () => ({}) },
    "~/lib/bm/query": { queryClient: { getQueryCache: () => ({ subscribe: () => () => {} }) } },
    "~/lib/bm/offline-database": {
      autoSnapshotEnabled: () => false,
      syncOfflineMutations: () => {
        attempts++;
        return new Promise(resolve => { finish = () => resolve({ lastSync: null }); });
      },
    },
  };
  const source = fs.readFileSync("components/bm/offline-sync-host.tsx", "utf8");
  vm.runInNewContext(ts.transpileModule(source, {compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  }}).outputText, {
    exports: api, require: name => adapters[name], Date: { now: () => now },
    setTimeout: (fn, delay) => { timers.set(fn, delay); return fn; },
    clearTimeout: fn => timers.delete(fn),
  });
  api.OfflineSyncHost();
  now += 1500;
  online(true);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  online(true);
  assert.equal(attempts, 1);
  assert.deepEqual([...timers.values()], [8500]);
  now += 8500;
  const [retry] = timers.keys();
  timers.delete(retry);
  retry();
  assert.equal(attempts, 2);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  online(true);
  assert.equal(timers.size, 1);
  cleanup();
  assert.equal(timers.size, 0);
  console.log("Quick reconnect and timer cleanup checks passed.");
}
testQuickReconnect().catch(error => { console.error(error); process.exitCode = 1; });

async function testStudioVault() {
  const adapters = nativeStorage();
  function load(name) {
    const source = fs.readFileSync("lib/bm/"+name+".ts", "utf8");
    const exports = adapters["./"+name] = {};
    vm.runInNewContext(ts.transpileModule(source, {compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    }}).outputText, { exports, require: id => adapters[id], TextEncoder, TextDecoder });
    return exports;
  }
  const prompts = load("live-play-prompts");
  const session = load("live-play-draft");
  const studio = load("live-play-offline");
  function signIn(uid) {
    session.setLivePlayDraftScope(uid, "pair");
    return [uid+":pair", session.openLivePlayDraft(uid, "pair").ticket];
  }
  const alice = signIn("alice");
  const library = { prompts: [], sequences: [], favourites: [] };
  const draft = {
    steps: [prompts.builtInPrompts[0]], name: "Timeline", solo: true,
    confirmEach: true, vibrate: false, volume: 30, voiceVolume: 50,
    duckMusic: true, narratorDefault: "silent", performanceMode: "Eco",
  };
  await Promise.all([
    studio.saveOfflineStudio(...alice, { ...library, draft }),
    studio.saveOfflineStudio(...alice, { ...library, favourites: ["saved"] }),
  ]);
  const copy = await studio.loadOfflineStudio(...alice);
  assert.equal(copy.draft.name, "Timeline");
  assert.equal(copy.favourites[0], "saved");
  const bob = signIn("bob");
  assert.equal(await studio.loadOfflineStudio(...bob), null);
  await studio.saveOfflineStudio(...bob, library);
  assert.equal((await studio.loadOfflineStudio(...bob)).draft, null);
  await assert.rejects(studio.saveOfflineStudio(...alice, library), /relationship changed/);
  await assert.rejects(studio.loadOfflineStudio(...alice), /relationship changed/);
  const again = signIn("alice");
  await studio.saveOfflineStudio(...again, { ...library, draft });
  await assert.rejects(studio.eraseOfflineStudio(...alice), /relationship changed/);
  assert.equal((await studio.loadOfflineStudio(...again)).draft.name, "Timeline");
  await studio.saveOfflineStudio(...again, { ...library, draft: null });
  assert.equal((await studio.loadOfflineStudio(...again)).draft, null);
  console.log("Studio draft preservation and account changes passed.");
}
testStudioVault().catch(error => { console.error(error); process.exitCode = 1; });

const browser={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/offline-browse.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:browser});
const savedRows=Array.from({length:300},(_,i)=>({label:"Item "+i,detail:i===299?"Last saved entry":"Other"}));
assert.equal(browser.offlineBrowsePage(savedRows,"",0).rows.length,30);
assert.equal(browser.offlineBrowsePage(savedRows,"",100).page,9);
assert.equal(browser.offlineBrowsePage(savedRows,"",9).rows.at(-1).label,"Item 299");
assert.equal(browser.offlineBrowsePage(savedRows,"  LAST   SAVED ",9).rows[0].label,"Item 299");
assert.equal(browser.offlineBrowsePage(savedRows,"no match",2).total,0);
assert.equal(browser.offlineBrowsePage(savedRows,"",NaN).page,0);
assert.equal(browser.offlineBrowsePage(savedRows,"", -1).page,0);
assert.match(vault,/\["penance","punishments","Penance"\]/);
console.log("Offline browsing, bounded pagination and search checks passed.");

const archive={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/archive-search.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:archive});
assert.equal(archive.archiveMatches("  BLUE  star ","Blue",null,"Star feedback"),true);
assert.equal(archive.archiveMatches("missing","Blue",undefined),false);
assert.equal(archive.archiveMatches(" ",null),true);
console.log("Archive search contracts passed.");

const playback={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/shared-playback-target.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:playback});
assert.equal(playback.sharedPlaybackTarget(25,10,true),5);
assert.equal(playback.sharedPlaybackTarget(10,10,false),null);
assert.equal(playback.sharedPlaybackTarget(3,0,true),null);
assert.equal(playback.sharedPlaybackTarget(-1,10,true),null);
assert.ok(playback.sharedPlaybackDrift(9.9,.1,10,true)<.21);
assert.equal(playback.sharedPlaybackDrift(1,5,10,false),4);
console.log("Shared audio seek, expiry and drift checks passed.");
