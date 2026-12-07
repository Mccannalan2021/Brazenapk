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
  console.log("Performance contracts passed: clean polls, dirty refresh, account isolation.");
})().catch((e) => { console.error(e); process.exitCode = 1; });
