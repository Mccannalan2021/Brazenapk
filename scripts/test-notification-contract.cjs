const assert = require("node:assert/strict");
const fs = require("node:fs");
const push = fs.readFileSync("lib/bm/push.ts", "utf8");
const layout = fs.readFileSync("app/_layout.tsx", "utf8");
const inbox = fs.readFileSync("components/bm/inbox.tsx", "utf8");
const provider = fs.readFileSync("lib/bm/provider.tsx", "utf8");
assert.ok(push.indexOf('setNotificationChannelAsync("default"') < push.indexOf("requestPermissionsAsync()"));
assert.match(push, /setNotificationChannelAsync\("partner-attention"/);
assert.match(push, /addNotificationReceivedListener/);
assert.match(push, /addNotificationsDroppedListener/);
assert.match(push, /clearLastNotificationResponseAsync/);
assert.match(push, /!response \|\| !ready \|\| !navigation\?\.key/);
assert.match(push, /data\.userId === uid/);
assert.match(push, /data\.relationshipId === rid/);
assert.match(push, /session\?\.user\.id !== uid/);
assert.match(layout, /<BMProvider>\s*<PushHost\s*\/>/);
assert.match(provider, /if \(state === "active"\) void syncPushRegistration\(uid\)/);
assert.match(inbox, /list\.slice\(i, i \+ 8\)/);
assert.match(inbox, /finally \{ await seen\(\); \}/);
console.log("Notification setup, scope, navigation and batching contracts passed.");

assert.match(push,/registrationEpoch\+\+/);
assert.match(push,/registrationChain\.then\(task\)/);
assert.match(push,/session\?\.user\.id !== uid\|\|epoch!==registrationEpoch\|\|suspended/);
assert.match(push,/active\?\.user\.id!==uid\|\|epoch!==registrationEpoch/);
assert.match(provider,/if \(changed\) \{\s*resetPushRegistration\(\)/);

async function testReadBatches() {
  const ts = require("typescript");
  const source = inbox.slice(inbox.indexOf("async function markSeen("), inbox.indexOf("export function InboxScreen"));
  const calls = [];
  let errorCode;
  const markSeen = require("node:vm").runInNewContext(
    ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText + "\nmarkSeen",
    {
      supabase: { rpc: async (name, args) => {
        calls.push([name, args]);
        return { error: errorCode && calls.length === 2 ? { code: errorCode } : null };
      } },
      assertResult: result => { if (result.error) throw Error(result.error.code); },
    },
  );
  const rows = Array.from({ length: 205 }, (_, i) => ({ id: String(i) }));
  await markSeen([]);
  await markSeen([...rows, rows[0]]);
  assert.deepEqual(calls.map(([, args]) => args.notification_ids.length), [100, 100, 5]);
  assert.ok(calls.every(([name]) => name === "bm_mark_notifications_read"));
  calls.length = 0;
  errorCode = "PGRST202";
  await markSeen(rows);
  assert.deepEqual(calls.slice(2).map(([, args]) => args.notification_id), rows.slice(100).map(n => n.id));
  assert.ok(calls.slice(2).every(([name]) => name === "bm_mark_notification_read"));
  for (errorCode of ["42501", "NETWORK"]) {
    calls.length = 0;
    await assert.rejects(markSeen(rows), new RegExp(errorCode));
    assert.equal(calls.length, 2);
  }
  console.log("Inbox batching, partial fallback and error handling passed.");
}
testReadBatches().catch(error => { console.error(error); process.exitCode = 1; });

const sentryEdge=fs.readFileSync("supabase/functions/bm-sentry/index.ts","utf8");
assert.match(sentryEdge,/request.body\?\.getReader\(\)/);
assert.match(sentryEdge,/size \+= chunk.value.byteLength/);
assert.match(sentryEdge,/if \(size > 4096\)/);
assert.doesNotMatch(sentryEdge,/await request.text\(\)/);
assert.match(sentryEdge,/Array.isArray\(result.data\)/);
console.log("Sentry request-size and response-shape hardening contracts passed.");

assert.match(inbox, /clock - 3\*24\*60\*60\*1000/);
assert.match(inbox, /!pending\.has\(n\.id\)/);
assert.match(inbox, /filter==="Archive"\?archived\.has\(row\.notice\.id\):!archived\.has/);
assert.match(push, /now - 48 \* 60 \* 60 \* 1000/);
assert.match(push, /getPresentedNotificationsAsync/);
assert.match(push, /dismissNotificationAsync/);
assert.match(push, /n\.request\.content\.data\?\.url === "\/notifications"/);
console.log("Inbox archive and delivered notification expiry contracts passed.");
