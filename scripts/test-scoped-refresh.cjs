const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const source = fs.readFileSync("lib/bm/data.ts", "utf8");
// Exercise the actual helper without importing app/native modules.
const start = source.indexOf("export async function invalidate(");
const end = source.indexOf("/** The same, bound to the signed-in couple. */", start);
assert.ok(start >= 0 && end > start);
let calls = 0;
let matched = [];
const keys = [
  ["bm","a","r1","records"], ["bm","a","r1","balances","detail"],
  ["bm","a","r1","tasks"], ["bm","b","r1","records"],
  ["bm","a","r2","records"], ["other","a","r1","records"],
];
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(source.slice(start,end), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText, {
  exports: exportsObject,
  // Stub the new coalescing boundary, preserving the exact production predicate.
  async invalidateCoalesced(predicate) { calls++; matched = keys.filter(queryKey => predicate({queryKey})); },
});
(async () => {
  await exportsObject.invalidate("a","r1",["records","balances","records"]);
  assert.equal(calls,1);
  assert.deepEqual(matched,keys.slice(0,2));
  await exportsObject.invalidate("a","r1",[]);
  await exportsObject.invalidate(undefined,"r1",["records"]);
  await exportsObject.invalidate("a",undefined,["records"]);
  assert.equal(calls,1);
  const reminders = fs.readFileSync("lib/bm/reminders.ts","utf8");
  assert.equal((reminders.match(/await refreshReminderData\(\);/g) || []).length,4);
  assert.doesNotMatch(reminders,/await bm\.refresh\(\)/);
  const refresh = reminders.slice(reminders.indexOf("const refreshReminderData"),reminders.indexOf("/** Nothing is written from a half-read list"));
  for (const set of ["records","needs","ledger","tokens","balances","pet","activity","notifications","unread","rewardStatus"])
    assert.ok(refresh.includes('"' + set + '"'),set);
  console.log("Scoped refresh contracts passed.");
})().catch(e => {console.error(e);process.exitCode=1;});
