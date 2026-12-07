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
const mockClient = {
  from() {
    reads++;
    return {
      select() { return this; },
      eq() { return this; },
      order() { return this; },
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
  assert.equal(stats.length, 2);
  assert.equal(stats.find((x) => x.metric === "startup:js-to-home-data").count, 1);

  // A late Realtime handshake must cause reconciliation even during the first read.
  const queryExports = {};
  const fullReads = [];
  let finishFirst;
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/query.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports: queryExports, setTimeout,
    require(name) {
      if (name === "react-native") return { Platform: { OS: "web" }, AppState: {} };
      if (name === "@tanstack/react-query") return { QueryClient: class {}, focusManager: {} };
      if (name === "./poll") return { pollDelay: (x) => x, serverStruggling: () => false };
      if (name === "./records") return {
        recordNotes: () => [],
        loadRecords: async (rid, prev, full) => {
          fullReads.push(full);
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
const providerSource = fs.readFileSync("lib/bm/provider.tsx", "utf8");
assert.match(providerSource, /const sets = new Set<string>\(pending\)/);
assert.match(providerSource, /q\.queryKey\[0\] === "bm" && q\.queryKey\[1\] === uid && q\.queryKey\[2\] === rid/);
