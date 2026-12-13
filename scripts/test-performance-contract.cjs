const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync("lib/bm/records.ts", "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exportsObject = {};
let reads = 0;
let batchResult = null;
let batchCalls = 0;
const mockClient = {
  async rpc(name, args) {
    assert.equal(name, "bm_records_snapshot_v1");
    assert.equal(args.scope_id, "r1");
    batchCalls++;
    return {data: batchResult, error: null};
  },
  from() {
    reads++;
    return {
      select() { return this; },
      eq() { return this; },
      order() { return this; },
      gte() { return this; },
      range() { return Promise.resolve({ data: [{ id: "new" }], error: null }); },
    };
  },
};
vm.runInNewContext(compiled, {
  exports: exportsObject,
  require(name) {
    if (name === "./client") return { supabase: mockClient };
    if (name === "./record-map") return {
      RECORD_TABLES: { example: "bm_example" },
      TABLE_TYPES: { bm_example: "example" },
      rowToJson: (_type, row) => ({ id: row.id }),
    };
    throw new Error("Unexpected import " + name);
  },
});
const { loadRecords, recordNotes, markDirty } = exportsObject;
(async () => {
  const previous = {
    rid: "r1", tables: new Map([["bm_example", [{ id: "b" }]]]),
    done: new Map(), loveNotes: [{ id: "a" }], at: 0,
  };
  const clean = await loadRecords("r1", previous, false);
  assert.strictEqual(clean, previous);
  assert.equal(reads, 0);
  const notes = recordNotes(clean);
  assert.strictEqual(recordNotes(clean), notes);
  assert.equal(notes.map((n) => n.id).join(","), "a,b");
  markDirty("bm_example");
  const changed = await loadRecords("r1", previous, false);
  assert.notStrictEqual(changed, previous);
  assert.equal(reads, 1);
  assert.equal(recordNotes(changed).map((n) => n.id).join(","), "a,new");
  assert.equal(notes.map((n) => n.id).join(","), "a,b");
  const other = { ...previous, rid: "r2", tables: new Map(), loveNotes: [{ id: "other" }] };
  assert.equal(recordNotes(other).map((n) => n.id).join(","), "other");
  assert.notStrictEqual(recordNotes(other), notes);
  const unchangedTable = {...clean, loveNotes: [{id:"replacement"}]};
  assert.strictEqual(recordNotes(unchangedTable).find(n=>n.id==="b"),notes.find(n=>n.id==="b"));
  batchResult = {bm_example:[{id:"batched",relationship_id:"r1"}]};
  let before = reads;
  const batched = await loadRecords("r1", previous, true);
  assert.equal(batchCalls,1);
  assert.equal(batched.tables.get("bm_example")[0].id,"batched");
  assert.equal(reads-before,2, "only notes and completion reads remain");
  batchResult = {bm_example:[{id:"foreign",relationship_id:"other"}]};
  before=reads;
  const fallback=await loadRecords("r1",previous,true);
  assert.equal(fallback.tables.get("bm_example")[0].id,"new");
  assert.equal(reads-before,3);
  batchResult = {bm_example:Array.from({length:1001},()=>({id:"overflow",relationship_id:"r1"}))};
  before=reads;
  const overflow=await loadRecords("r1",previous,true);
  assert.equal(overflow.tables.get("bm_example")[0].id,"new");
  assert.equal(reads-before,3);
  // Metrics must remain bounded, aggregate timings and reject private labels.
  const perf = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/performance.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: perf });
  perf.recordPerformance("network:rpc", 10);
  perf.recordPerformance("network:rpc", 30);
  perf.recordPerformance("network:https://example.com/private", 1000);
  perf.recordPerformance("data:tasks", -1);
  perf.markHomeDataReady();
  perf.markHomeDataReady();
  const stats = perf.recentPerformance();
  const rpc = stats.find((x) => x.metric === "network:rpc");
  assert.equal(rpc.count, 2);
  assert.equal(rpc.averageMs, 20);
  assert.equal(rpc.maxMs, 30);
  assert.equal(rpc.p95Ms, 30);
  assert.equal(rpc.windowCount, 2);
  assert.equal(stats.length, 2);
  assert.equal(stats.find((x) => x.metric === "startup:js-to-home-data").count, 1);
  perf.markHomeMounted();
  perf.markHomeMounted();
  perf.recordPerformance("interaction:next-js-frame", 12);
  assert.equal(perf.recentPerformance().find(x => x.metric === "startup:js-to-home-mount").count, 1);
  assert.equal(perf.recentPerformance().find(x => x.metric === "interaction:next-js-frame").averageMs, 12);
  assert.equal(perf.networkDetail("https://example.test/rest/v1/rpc/bm_tasks_snapshot_v1?private=secret"),"network-detail:tasks-batch");
  assert.equal(perf.networkDetail("https://example.test/rest/v1/private-user-path"),null);
  perf.recordPerformance("network-detail:private",100);
  assert.ok(!perf.recentPerformance().some(x=>x.metric.includes("private")));

  for(let i=0;i<150;i++) perf.recordPerformance("network:rpc",i);
  const bounded=perf.recentPerformance().find(x=>x.metric==="network:rpc");
  assert.equal(bounded.windowCount,120);
  assert.equal(bounded.count,152);
  assert.equal(bounded.p95Ms,143);
  assert.equal(perf.performanceTargetMs("interaction:next-js-frame"),50);
  assert.equal(perf.performanceTargetMs("network-detail:tasks-batch"),300);
  assert.equal(perf.performanceTargetMs("network-detail:private"),null);
  const metric = (name,p95Ms) => ({metric:name,count:8,windowCount:8,averageMs:10,maxMs:p95Ms,p95Ms});
  const ranked = perf.rankPerformance([
    metric("data:tasks",10000), metric("network:rpc",300),
    metric("interaction:next-js-frame",150), metric("network-detail:tasks-batch",600),
  ]);
  assert.equal(ranked.map(x=>x.metric).join(","),"interaction:next-js-frame,network-detail:tasks-batch,data:tasks,network:rpc");
  assert.equal(ranked.filter(x=>x.aboveTarget).length,2);
  assert.equal(ranked.find(x=>x.metric==="network:rpc").aboveTarget,false);
  const reportExports={};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/troubleshooting-report.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:reportExports});
  const report=reportExports.makeTroubleshootingReport({at:"now",appVersion:"1",build:"1",platform:"android",device:"test",os:"test",viewport:{},network:{online:true},recent:[{kind:"error",message:"PRIVATE"},{kind:"request",path:"PRIVATE",status:500,count:2}],routes:[{path:"PRIVATE"}],performance:[]},{runtime:null,channel:null,updateId:null,embedded:true,development:false},{total:1,fetching:0,invalidated:0},null);
  assert.equal(report.schemaVersion,2);
  assert.equal(report.problems.http5xx,2);
  assert.equal(report.problems.clientError,1);
  assert.ok(!JSON.stringify(report).includes("PRIVATE"));

  // A late Realtime handshake must cause reconciliation even during the first read.
  const queryExports = {};
  const fullReads = [];
  let finishFirst;
  let failNext = false;
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/query.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports: queryExports, setTimeout,
    require(name) {
      if (name === "react-native") return { Platform: { OS: "web" }, AppState: {} };
      if (name === "expo-network") return {};
      if (name === "@tanstack/react-query") return { QueryClient: class {}, focusManager: {}, onlineManager:{isOnline:()=>true} };
      if (name === "./poll") return { pollDelay: (x) => x, serverStruggling: () => false };
      if (name === "./refresh-queue") return {createRefreshQueue: () => async () => {}};
      if (name === "./records") return {
        recordNotes: () => [],
        loadRecords: async (rid, prev, full) => {
          fullReads.push(full);
          if (failNext) { failNext = false; throw new Error("temporary read failure"); }
          if (fullReads.length === 1) await new Promise((resolve) => { finishFirst = resolve; });
          return { rid, loveNotes: [] };
        },
      };
      throw new Error("Unexpected import " + name);
    },
  });
  queryExports.resetRecords();
  const first = queryExports.readRecordsFor("u", "r");
  for (let attempt = 0; !finishFirst && attempt < 100; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(finishFirst, "first read starts without waiting indefinitely for realtime");
  queryExports.setRecordsLive(true);
  finishFirst();
  await first;
  await queryExports.readRecordsFor("u", "r");
  assert.deepEqual(fullReads, [true, true]);
  queryExports.wantFullRecords();
  failNext = true;
  await assert.rejects(queryExports.readRecordsFor("u", "r"), /temporary read failure/);
  await queryExports.readRecordsFor("u", "r");
  await queryExports.readRecordsFor("u", "r");
  assert.deepEqual(fullReads, [true, true, true, true, false], "failed full read must be retried in the same scope");
  console.log("Performance contracts passed: clean polls, dirty refresh, account isolation, timing privacy, late Realtime reconciliation.");
})().catch((e) => { console.error(e); process.exitCode = 1; });

// Keep the global editor's hidden subtree off the render path; large lists must be virtualized.
const editorSource = fs.readFileSync("components/bm/gui-copy-editor.tsx", "utf8");
assert.match(editorSource, /const labels = open && ctx\.editing && selected === null/);
assert.match(editorSource, /\{open && ctx\.editing && <Modal/);
assert.match(editorSource, /<FlatList/);
assert.doesNotMatch(editorSource, /labels\.slice\(0, 150\)\.map/);
const reminderSource = fs.readFileSync("lib/bm/reminders.ts", "utf8");
assert.match(reminderSource, /useMemo\(\(\) => notesOfType\(rec\.notes, "daily-reminder"/);
assert.match(reminderSource, /mergeTwins\(allRows\), \[allRows, today\]/);
assert.match(reminderSource, /\[rec\.notes, husbandId\]/);

// Keep ordinary text independent of editor cloud/operation state; preserve protected-label checks.
const guiCopySource = fs.readFileSync("lib/bm/gui-copy.tsx", "utf8");
assert.match(guiCopySource, /useGuiCopyLabel<T>\(value: T\): T \{\s*const ctx = useContext\(LabelContext\)/);
assert.match(guiCopySource, /\[active, ready, copy, register\]/);
assert.match(guiCopySource, /<LabelContext.Provider value=\{labelContext\}>/);
assert.match(fs.readFileSync("components/ui/button.tsx", "utf8"), /android_ripple=\{/);
assert.match(fs.readFileSync("app/_layout.tsx", "utf8"), /animation: Platform.OS === "android" \? "none" : "default"/);

// Repeated type scans must skip unrelated JSON without sharing mutable parsed payloads.
const noteExports = {};
let parseCount = 0;
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/notes.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {
  exports: noteExports,
  JSON: { parse(body) { parseCount++; return JSON.parse(body); } },
  require(name) {
    if (name === "./client") return { supabase: {} };
    if (name === "./records") return {};
    throw new Error("Unexpected import " + name);
  },
});
const sampleNotes = Array.from({length: 1000}, (_, i) => ({
  body: JSON.stringify({type: i < 10 ? "wanted" : "other", value: i}), created_at: String(i).padStart(4,"0"),
}));
const selectNotes = () => noteExports.notesOfType(sampleNotes, "wanted", x => x);
const firstNotes = selectNotes();
assert.equal(firstNotes.length, 10);
assert.equal(parseCount, 1000);
firstNotes[0].data.value = -1;
const secondNotes = selectNotes();
assert.equal(parseCount, 1010, "warm scans parse only matching rows");
assert.equal(secondNotes[0].data.value, 9);
sampleNotes[10].body = JSON.stringify({type:"wanted", value:10});
assert.equal(selectNotes().length, 11, "changed row classifications must be refreshed");
const separate = [{body: JSON.stringify({type:"other"}), created_at:"0001"}];
assert.equal(noteExports.notesOfType(separate, "wanted", x => x).length, 0);
const reversed = [sampleNotes[0], sampleNotes[9], sampleNotes[3]];
assert.equal(noteExports.notesOfType(reversed,"wanted",x=>x).map(x=>x.data.value).join(","),"9,3,0");
assert.equal(noteExports.notesOfType([...reversed].reverse(),"wanted",x=>x).map(x=>x.data.value).join(","),"9,3,0");
const providerSource = fs.readFileSync("lib/bm/provider.tsx", "utf8");
assert.match(providerSource, /const sets = new Set<string>\(pending\)/);
assert.match(providerSource, /q\.queryKey\[0\] === "bm" && q\.queryKey\[1\] === uid && q\.queryKey\[2\] === rid/);

// Stability 2.0: private title search, explicit local drafts, scoped saves, compact widgets and photo retry IDs.
const centre=fs.readFileSync("components/bm/app-centre.tsx","utf8");
assert.match(centre,/row\.relationship_id===rid/);
assert.match(centre,/searchEntries\(index,query\)/);
assert.doesNotMatch(centre,/d\.recent\.map/);
const drafts=fs.readFileSync("lib/bm/text-draft.ts","utf8");
assert.match(drafts,/v\.uid===uid&&v\.rid===rid/);
assert.match(drafts,/Platform\.OS==="web"/);
assert.match(providerSource,/clearTextDrafts\(\)/);
assert.match(fs.readFileSync("components/bm/editor-parts.tsx","utf8"),/void invalidate\(\.\.\.affected\[kind\]\)/);
assert.match(fs.readFileSync("components/bm/journal.tsx","utf8"),/void invalidate\("records","activity","notifications","unread"\)/);
assert.match(fs.readFileSync("components/bm/lair-widgets.tsx","utf8"),/current\.compact\.includes\(id\)/);
const upload=fs.readFileSync("components/bm/alert-photo.tsx","utf8");
assert.match(upload,/uploadPhoto\(rid,uid,photo,entry\.id,/);
assert.match(upload,/entry\.pending/);
assert.match(upload,/focused\.current&&ticket===generation\.current/);
const search={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/app-centre.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:search});
const items=[{key:"1",title:"Clean kitchen",category:"Task",path:"/tasks"},{key:"2",title:"Clean car",category:"Task",path:"/tasks"}];
assert.equal(search.searchEntries(items,"KITCHEN task").length,1);
assert.equal(search.searchEntries(items,"").length,0);
assert.equal(search.searchEntries(items,"clean",1).length,1);

assert.match(fs.readFileSync("lib/bm/journal.ts","utf8"),/result\.error\?\.code==="23505"/);
assert.match(fs.readFileSync("components/bm/editor-habit.tsx","utf8"),/id:newId\.current/);
assert.match(fs.readFileSync("components/bm/editor.tsx","utf8"),/<ScopedEditor key=\{JSON\.stringify/);
assert.match(fs.readFileSync("components/bm/journal.tsx","utf8"),/<ScopedJournal key=\{JSON\.stringify/);

assert.match(fs.readFileSync("components/bm/journal.tsx","utf8"),/Save without new photo/);
assert.match(fs.readFileSync("lib/bm/alert-proof.ts","utf8"),/onStage\?\.\("uploading"\)/);
const draftExports={};
vm.runInNewContext(ts.transpileModule(drafts,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:draftExports,require(name){if(name==="react-native")return {Platform:{OS:"web"}};if(name==="./storage")return {authStorage:{getItem(){throw Error("Web private drafts must not use persistent storage");}}};throw Error(name);}});
(async()=>{
  await draftExports.saveTextDraft("note","a","r1",{title:"Draft",detail:"Text"});
  assert.equal((await draftExports.readTextDraft("note","a","r1")).title,"Draft");
  assert.equal(await draftExports.readTextDraft("note","b","r1"),null);
  assert.equal(await draftExports.readTextDraft("note","a","r2"),null);
  await draftExports.clearTextDraft("note","b","r1");
  assert.ok(await draftExports.readTextDraft("note","a","r1"));
  const save=draftExports.saveTextDraft("task","a","r1",{title:"T",detail:"D"});
  const clear=draftExports.clearTextDrafts();
  await Promise.all([save,clear]);
  assert.equal(await draftExports.readTextDraft("task","a","r1"),null);
  assert.equal(await draftExports.readTextDraft("note","a","r1"),null);
  console.log("Private text draft scope and serialized cleanup passed.");
})().catch(e=>{console.error(e);process.exitCode=1;});

// Reconnect logic is deterministic and read-only: no work on unknown/initial
// online state or duplicate online events, exactly one catch-up per outage.
const reconnect={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/reconnect-core.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:reconnect});
let reconnects=0;
const observed=reconnect.reconnectMonitor(()=>reconnects++);
observed({});observed({isConnected:true});assert.equal(reconnects,0);
observed({isConnected:false});observed({});observed({isConnected:true,isInternetReachable:false});assert.equal(reconnects,0);
observed({isConnected:true,isInternetReachable:true});observed({isConnected:true});assert.equal(reconnects,1);
observed({isConnected:false});observed({isConnected:true});assert.equal(reconnects,2);
assert.match(providerSource,/watchReconnect\(/);
assert.match(providerSource,/userRef\.current!==scopedUid/);
assert.match(fs.readFileSync("components/bm/journal.tsx","utf8"),/index\.reviews\.get\(item\.id\)/);
assert.doesNotMatch(fs.readFileSync("components/bm/journal.tsx","utf8"),/const reviews = rec\.notes\.filter/);
assert.match(fs.readFileSync("lib/bm/query.ts","utf8"),/store\.generation\+\+;\s*store\.key = key/);

const dataSource=fs.readFileSync("lib/bm/data.ts","utf8");
assert.ok(dataSource.includes('refreshHabitSchedule(rid).then(() => allRows("bm_habit_occurrences", rid))'));
assert.match(centre,/await testFrames\(\)/);

assert.match(dataSource,/await refreshHabitSchedule\(rid\);\s*const batched = await readTaskSnapshot\(rid\)/);
assert.ok(dataSource.includes('supabase.rpc("bm_tasks_snapshot_v1", { scope_id: rid })'));
assert.ok(dataSource.includes("rows.length <= 2000"));

// Overlapping mutations/realtime events share one refresh and reconcile writes mid-read.
const queueExports={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/refresh-queue.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:queueExports});
(async()=>{
  let calls=0, release, active=true, fetching=true;
  const target={};
  const enqueue=queueExports.createRefreshQueue({current:()=>active,fetching:()=>fetching,refresh:()=>{calls++;return new Promise(r=>{release=()=>{fetching=false;r();};});}});
  const p=enqueue(target); const q=enqueue(target); assert.strictEqual(p,q);
  // Promise callbacks cross VM realms; wait one event-loop turn, not a guessed number of microtasks.
  const turn=()=>new Promise(resolve=>setImmediate(resolve));
  await turn(); assert.equal(calls,1); release();
  await turn(); assert.equal(calls,2);
  const r=enqueue(target); assert.strictEqual(p,r); release();
  await turn(); assert.equal(calls,3);
  active=false; release(); await p; assert.equal(calls,3);
  await enqueue(target); assert.equal(calls,3);
  console.log("Refresh coalescing and removed-query safety passed.");
})().catch(e=>{console.error(e);process.exitCode=1;});
assert.match(fs.readFileSync("components/bm/home.tsx","utf8"),/title="Quick access"/);

const taskMenu=fs.readFileSync("components/bm/task-list.tsx","utf8");
assert.ok(taskMenu.includes("rows.slice(0, visible).map"));
assert.ok(!taskMenu.includes("all ? rows"));
const inboxSource=fs.readFileSync("components/bm/inbox.tsx","utf8");
assert.ok(inboxSource.includes("if(prev.scope!==scope)return prev"));
assert.ok(inboxSource.includes("inFlight.current.delete(key)"));

// Exercise the actual parsers and compare the list lookup with individual detail views.
{
  const modules = {};
  let scans = 0;
  function loadModule(file) {
    const exports = {};
    const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    vm.runInNewContext(code, { exports, require: name => modules[name] ?? {} });
    return exports;
  }
  const notes = loadModule("lib/bm/notes.ts");
  modules["./notes"] = { ...notes, notesOfType(...args) {
    scans++;
    return notes.notesOfType(...args);
  }};
  const { indexPenanceStates, penanceState } = loadModule("lib/bm/submissions.ts");
  const rows = [];
  function add(id, author_id, created_at, verdict, feedback = "") {
    const type = verdict ? "penance-review" : "penance-submission";
    rows.push({ author_id, created_at, body: JSON.stringify({
      type, version: 1, punishment_id: id, verdict, feedback,
    }) });
  }
  const ids = { wifeId: "w", husbandId: "h" };
  const expected = ["revise", "awaiting", "accepted", "awaiting"];
  for (let i = 0; i < 100; i++) {
    const id = String(i);
    add(id, "other", "05", "accepted", "unrelated");
    add(id, "other", "04");
    if (i % 4 === 3) continue;
    add(id, "h", "02", i % 4 === 2 ? "accepted" : "revise", "first");
    add(id, "h", "02", "accepted", "tie");
    add(id, "h", "01", "accepted", "older");
    add(id, "w", i % 4 === 1 ? "03" : "02");
  }
  rows.push({ body: "{broken" });
  const individual = [];
  for (let i = 0; i < 100; i++) {
    const result = penanceState(rows, String(i), true, ids);
    assert.equal(result.state, expected[i % 4]);
    individual[i] = [result.state, result.review?.data.feedback];
  }
  assert.equal(scans, 200);
  scans = 0;
  const lookup = indexPenanceStates(rows, "w", "h");
  for (let i = 0; i < 100; i++) {
    const { state, feedback } = lookup(String(i), true);
    assert.deepEqual([state, feedback], individual[i]);
    assert.equal(lookup(String(i), false).state, "open");
  }
  assert.equal(scans, 2);
  assert.equal(indexPenanceStates(rows, "new", "new")("1", true).feedback, undefined);
  assert.equal(indexPenanceStates([], "w", "h")("2", true).state, "awaiting");
  console.log("Review state and feedback match across 100 items with two note scans.");
}

// Render the panel selector without mounting native controls or making requests.
{
  const panel = fs.readFileSync("components/bm/review.tsx", "utf8");
  const source = panel.slice(panel.indexOf("export function ReviewPanel"), panel.indexOf("function GenericReview"));
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const tasks = { ready: false, habits: [], error: "", retry: () => {} };
  const result = {};
  vm.runInNewContext(code, {
    exports: result, useData: () => tasks,
    useBM: () => ({ relationship: { members: [{role:"wife", user_id:"w"}] } }),
    React: { createElement: (type, props) => ({ type, props }) },
    Loading: "loading", GenericReview: "generic", DemandVerdict: "demand",
  });
  const render = occurrence => result.ReviewPanel({occurrence, title: "test"});
  const demand = {state:"submitted", assigned_to:"w", habit_id:"task"};
  assert.equal(render(demand).type, "loading");
  tasks.error = "offline";
  assert.equal(render(demand).props.error, "offline");
  assert.equal(render(demand).props.onRetry, tasks.retry);
  tasks.ready = true;
  tasks.error = "";
  assert.equal(render(demand).type, "loading");
  assert.ok(render(demand).props.error);
  tasks.habits.push({id:"task"});
  assert.equal(render(demand).type, "demand");
  assert.equal(render({...demand,assigned_to:"h",outcome:"not_completed"}).type, "demand");
  assert.equal(render({...demand,assigned_to:"h"}).type, "generic");
}

{
  const home = fs.readFileSync("components/bm/home.tsx", "utf8");
  const source = home.slice(home.indexOf("function dueCounts("), home.indexOf("export function HomeScreen"));
  const counts = vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText + "\ndueCounts");
  const noon = new Date(2026, 11, 13, 12).getTime();
  const midnight = new Date(2026, 11, 14).getTime();
  const deadlines = [noon - 1, noon, midnight - 1, midnight, NaN];
  assert.deepEqual({...counts(deadlines, noon)}, {overdue: 1, toDo: 3});
  assert.deepEqual({...counts(deadlines, midnight)}, {overdue: 3, toDo: 4});
}
