const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const source = fs.readFileSync(path.join(__dirname, "../supabase/functions/bm-mcp/create-actions.ts"), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const ex = {};
vm.runInNewContext(js, { exports: ex });
const { prepareCreation, createTools, isCreateTool } = ex;
const uid = "11111111-1111-4111-8111-111111111111", wife = "22222222-2222-4222-8222-222222222222", rid = "33333333-3333-4333-8333-333333333333", id = "44444444-4444-4444-8444-444444444444";
const context = { relationship_id: rid, role: "husband", members: [{ user_id: uid, role: "husband" }, { user_id: wife, role: "wife" }] };
const partner = { ...context, role: "wife" };
const task = { request_id: id, title: "Water plants", due_at: "2027-01-01T10:00:00-07:00", timezone: "America/Edmonton" };
const plan = prepareCreation("app_create_task", task, context, uid);
assert.equal(plan.table, "bm_habits");
assert.equal(plan.values.relationship_id, rid);
assert.equal(plan.values.created_by, uid);
assert.equal(plan.values.assigned_to, wife);
assert.equal(plan.values.deadline_enabled, false);
assert.equal(plan.values.penance_title, null);
assert.throws(() => prepareCreation("app_create_task", task, partner, wife), /permission/);
assert.throws(() => prepareCreation("app_create_task", {...task, relationship_id: "other"}, context, uid), /Unsupported/);
assert.throws(() => prepareCreation("app_create_task", {...task, frequency:"custom"}, context, uid), /interval/);
assert.throws(() => prepareCreation("app_create_task", {...task, due_at:"2027-02-30T10:00:00Z"}, context, uid), /calendar/);
assert.throws(() => prepareCreation("app_create_task", {...task, due_at:"2027-01-01T10:00:00"}, context, uid), /offset/);
assert.throws(() => prepareCreation("app_create_task", {...task, timezone:"Invalid/Zone"}, context, uid), /timezone/);
assert.throws(() => prepareCreation("app_create_task", {...task, points:-1}, context, uid), /points/);
assert.equal(prepareCreation("app_create_reward", {request_id:id,title:"Movie night",cost:10,stream:"pet"},context,uid).values.currency,"tokens");
assert.throws(() => prepareCreation("app_create_reward", {request_id:id,title:"Reward",cost:0},context,uid), /cost/);
assert.equal(prepareCreation("app_create_reminder", {request_id:id,title:"Buy milk",date:"2027-01-01"},partner,wife).values.author_id,wife);
assert.throws(() => prepareCreation("app_create_reminder", {request_id:id,title:"Buy milk",date:"2027-02-30"},context,uid), /calendar/);
assert.throws(() => prepareCreation("app_create_reminder", {request_id:id,title:"Buy milk",date:"2027-01-01",rev:5},context,uid), /Unsupported/);
assert.throws(() => prepareCreation("app_create_shared_note", {request_id:id,title:"Note",body:'{"type":"anything"}'},context,uid), /structured/);
assert.equal(prepareCreation("app_create_shared_note",{request_id:id,title:"Note",body:"Hello"},partner,wife).values.author_id,wife);
assert.equal(prepareCreation("app_create_album",{title:"Trips"},context,uid).values.album_id,null);
assert.throws(() => prepareCreation("app_create_album",{title:"Trips"},null,uid), /relationship/);
assert.throws(() => prepareCreation("app_create_album",{title:"Trips"},context,wife), /relationship/);
assert.equal(isCreateTool("constructor"),false);
assert.equal(createTools.length,5);
console.log("MCP creation schema, identity binding, authorization, scheduling, and rejection checks passed (mock context, no database writes).");

// The handbook must document every enabled operation, without expanding permissions.
const guideSource = fs.readFileSync(path.join(__dirname, "../supabase/functions/bm-mcp/ai-guide.ts"), "utf8");
const guideExports = {};
vm.runInNewContext(ts.transpileModule(guideSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: guideExports });
const edgeSource = fs.readFileSync(path.join(__dirname, "../supabase/functions/bm-mcp/index.ts"), "utf8");
function registry(name) {
  const block = edgeSource.match(new RegExp("const " + name + ": Record<string, string\\[\\]> = \\{([\\s\\S]*?)\\n\\};"))[1];
  return Object.fromEntries([...block.matchAll(/\\b(bm_[a-z_]+):\\s*(\\[[^\\]]*\\])/g)].map(m => [m[1], JSON.parse(m[2])]));
}
const reads = registry("READS"), writes = registry("WRITES");
const overview = guideExports.buildHelp(reads, writes, createTools);
assert.equal(overview.creations.length, createTools.length);
assert.equal(overview.legacy_operations.length, Object.keys(reads).length + Object.keys(writes).length);
for (const item of overview.legacy_operations) {
  assert.ok(item.area !== "Other", "Missing help note: " + item.operation);
  const detail = guideExports.buildHelp(reads, writes, createTools, item.operation);
  assert.equal(detail.found, true);
  assert.equal(detail.tool, item.tool);
  assert.equal(JSON.stringify(detail.parameters), JSON.stringify((item.tool === "app_read" ? reads : writes)[item.operation]));
}
for (const item of createTools) {
  const detail = guideExports.buildHelp(reads, writes, createTools, item.name);
  assert.equal(detail.found, true);
  assert.ok(detail.destination);
  assert.ok(detail.example);
  assert.equal(JSON.stringify(detail.inputSchema), JSON.stringify(item.inputSchema));
}
assert.equal(guideExports.buildHelp(reads, writes, createTools, "constructor").found, false);
assert.equal(guideExports.helpTool.annotations.readOnlyHint, true);
assert.ok(edgeSource.includes("buildHelp(READS, WRITES, createTools, args.action)"));
console.log("MCP handbook covers every enabled operation and all creation schemas.");
