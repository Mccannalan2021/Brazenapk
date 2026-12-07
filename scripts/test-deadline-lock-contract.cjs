const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const migration = fs.readFileSync(
  path.join(root, "supabase/migrations/20261207041450_manual_deadline_app_lock.sql"),
  "utf8"
);
const reviewMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/20261207041955_fix_deadline_penance_review_table.sql"),
  "utf8"
);
const codeMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/20261205212407_couple_experience_voice_and_deadline_controls.sql"),
  "utf8"
);
const client = fs.readFileSync(path.join(root, "lib/bm/couple-experience.ts"), "utf8");
const guard = fs.readFileSync(path.join(root, "components/bm/deadline-lock-guard.tsx"), "utf8");
const alarms = fs.readFileSync(path.join(root, "components/bm/deadline-alarm-keeper.tsx"), "utf8");
const settings = fs.readFileSync(path.join(root, "components/bm/couple-experience.tsx"), "utf8");

function functionBody(source, name) {
  const signature = ("create or replace function public." + name + "(").toLowerCase();
  const start = source.toLowerCase().lastIndexOf(signature);
  assert.notEqual(start, -1, name + " RPC exists in migration");
  const end = source.indexOf("$$;", start);
  assert.notEqual(end, -1, name + " RPC body is terminated");
  return source.slice(start, end);
}

const manual = functionBody(migration, "bm_deadline_lock_manual");
const sync = functionBody(reviewMigration, "bm_deadline_lock_sync");
const codeVerify = functionBody(codeMigration, "bm_deadline_code_verify");
const emergencyExit = functionBody(codeMigration, "bm_deadline_lock_emergency_exit");

// Schema and least-privilege guarantees.
assert.match(migration, /alter\s+column\s+occurrence_id\s+drop\s+not\s+null/i);
assert.match(migration, /add\s+column\s+if\s+not\s+exists\s+punishment_id\s+uuid\s+references\s+public\.bm_punishments/i);
assert.match(migration, /revoke\s+all\s+on\s+function\s+public\.bm_deadline_lock_manual\(\)\s+from\s+public\s*,\s*anon/i);
assert.match(migration, /revoke\s+all\s+on\s+function\s+public\.bm_deadline_lock_sync\(\)\s+from\s+public\s*,\s*anon/i);

// Manual activation is husband-only, targets the wife, and requires both partners' consent.
assert.match(manual, /m\.role\s*=\s*'husband'/i);
assert.match(manual, /role\s*=\s*'wife'/i);
assert.match(manual, /v_husband_opt/i);
assert.match(manual, /v_wife_opt/i);
assert.match(manual, /both partners must opt in/i);
assert.match(manual, /locked_user_id\s*=\s*v_wife/i);
assert.match(manual, /lock_source[\s\S]*?'manual'/i);

// Automatic activation is wife-side only, opt-in on both accounts, and never before the deadline.
assert.match(sync, /v_role\s*<>\s*'wife'/i);
assert.match(sync, /v_own_opt/i);
assert.match(sync, /v_partner_opt/i);
assert.match(sync, /o\.due_at\s*<=\s*now\(\)/i);
assert.match(sync, /p\.due_at\s*<=\s*now\(\)/i);
assert.match(sync, /bm_penance_reviews/i);
assert.match(sync, /n\.punishment_id\s*=\s*p\.id/i);
assert.match(sync, /engine_version\s*>=\s*2/i);
assert.match(sync, /bm_notes/i); // legacy engine v1 compatibility
assert.match(sync, /penance-review/i);
assert.match(sync, /<>\s*'accepted'/i);
assert.match(sync, /order\s+by\s+n\.created_at\s+desc/i);
assert.match(sync, /prior\.unlocked_at\s+is\s+not\s+null/i);

// Unlock codes are short-lived, one-use, attempt-limited, and tied to the active lock.
assert.match(codeVerify, /expires_at\s*>\s*now\(\)/i);
assert.match(codeVerify, /attempts\s*>=\s*5/i);
assert.match(codeVerify, /used_at\s*=\s*now\(\)/i);
assert.match(codeVerify, /unlock_reason\s*=\s*'code'/i);
assert.match(emergencyExit, /locked_user_id\s*=\s*auth\.uid\(\)/i);
assert.match(emergencyExit, /unlock_reason\s*=\s*'emergency'/i);

// Client entry points and safeguards remain wired.
assert.match(client, /manuallyLockPartnerApp/);
assert.match(settings, /Manually lock partner app now/i);
assert.match(guard, /SecureStore|secureStore|authStorage/i);
assert.match(guard, /contextRef\.current\s*=\s*contextKey/);
assert.match(guard, /setLock\(null\);\s*setCode\(""\)/);
assert.match(guard, /isCurrentContext\(\)/);
assert.match(alarms, /authStorage/i);
assert.match(alarms, /data\?\.relationshipId\s*===\s*rid\s*&&\s*data\?\.userId\s*===\s*uid/);
assert.match(alarms, /staleNotices/);
assert.match(alarms, /!bm\.ready\s*\|\|\s*\(uid\s*&&\s*!bm\.loaded\)/);
assert.ok((alarms.match(/relationshipId:\s*rid,\s*userId:\s*uid/g) ?? []).length >= 4);
assert.match(alarms, /scheduleNotification|scheduleLocalNotification|scheduleNotificationAsync/i);

console.log("Deadline lockdown contract checks passed.");
