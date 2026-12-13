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

// Use the installed Supabase request builder with an in-memory HTTP transport.
// No database connection or account credentials are used.
async function testPagination() {
  const { createClient } = require("@supabase/supabase-js");
  const scope = { uid: "member", rid: "pair" };
  const id = n => "00000000-0000-0000-0000-" + String(n).padStart(12, "0");
  const row = n => ({ id: id(n), relationship_id: scope.rid });
  const list = (size, make = row) => Array.from({ length: size }, (_, i) => make(i + 1));
  const requests = [];
  let reply;
  const supabase = createClient("https://pagination.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async url => {
      const { pathname, searchParams } = new URL(url);
      const table = pathname.split("/").pop();
      const query = Object.fromEntries(searchParams);
      requests.push({ table, query });
      return Response.json(reply(table, query));
    } },
  });
  const data = {};
  const client = { supabase, assertResult: result => {
    if (result.error) throw new Error(result.error.message);
    return result.data;
  } };
  vm.runInNewContext(ts.transpileModule(source + "\nexport { FETCH };", {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: data, require: name => name === "./client" ? client : {} });
  const fetchers = data.FETCH;
  const pages = table => requests.filter(r => r.table === table).map(r => r.query);
  const original = list(2503);
  let current = original;
  reply = (table, query) => {
    if (table === "bm_refresh_habits") return null;
    if (table === "bm_tasks_snapshot_v1") return null; // oversized history
    if (table === "bm_habits") return [row(1)];
    if (table !== "bm_habit_occurrences") throw Error("Unexpected request");
    const after = query.id?.slice(3);
    const page = current.filter(r => !after || r.id > after).slice(0, Number(query.limit));
    if (!after) current = original.slice(1); // first item deleted while paging
    if (after === id(1000)) current = [row(0), ...current]; // insert before cursor
    return page;
  };
  const tasks = await fetchers.tasks(scope);
  assert.deepEqual(Array.from(tasks.occurrences, item => item.id), original.map(item => item.id));
  const taskPages = pages("bm_habit_occurrences");
  assert.deepEqual(taskPages.map(q => q.id), [undefined, "gt." + id(1000), "gt." + id(2000)]);
  assert.ok(taskPages.every(q => q.relationship_id === "eq.pair" && q.order === "id.asc" && !q.offset));

  const notices = list(1201, n => ({ ...row(n), user_id: scope.uid, read_at: null,
    created_at: new Date(n * 1000).toISOString() }));
  reply = (_, q) => q.id ? notices.slice(1000) : notices.slice(0, 1000);
  const { unread } = await fetchers.unread(scope);
  assert.equal(unread.length, 1201);
  assert.equal(unread[0].id, id(1201));
  assert.ok(pages("bm_notifications").every(q =>
    q.user_id === "eq.member" && q.relationship_id === "eq.pair" && q.read_at === "is.null"));
  reply = () => [{ ...notices[0], user_id: "other" }];
  await assert.rejects(fetchers.notifications(scope), /context changed/);
  reply = () => [{ ...notices[0], read_at: "already read" }];
  await assert.rejects(fetchers.unread(scope), /context changed/);

  const numeric = list(1000, n => ({...row(n), id: n}));
  reply = (_, q) => q.id ? [] : numeric;
  assert.equal((await fetchers.ledger(scope)).ledger.length, 1000);
  assert.equal(pages("bm_points_ledger")[1].id, "gt.1000");
  reply = (table, q) => table === "bm_punishments" || q.punishment_id ? [] :
    list(1000, n => ({ relationship_id: scope.rid, punishment_id: id(n) }));
  assert.equal((await fetchers.penance(scope)).completions.length, 1000);
  assert.equal(pages("bm_punishment_completions")[1].punishment_id, "gt." + id(1000));
  reply = (_, q) => q.id ? [numeric[999]] : numeric;
  await assert.rejects(fetchers.ledger(scope), /order changed/);
  reply = (_, q) => q.id ? [{...numeric[0], id:1001, relationship_id:"old"}] : numeric;
  await assert.rejects(fetchers.ledger(scope), /context changed/);
  console.log("Scoped cursor paging, concurrent changes, large unread counts and invalid pages passed.");
}
testPagination().catch(error => { console.error(error); process.exitCode = 1; });
