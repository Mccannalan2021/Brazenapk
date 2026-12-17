const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const source = fs.readFileSync("lib/bm/reward-timer.ts", "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const api = {};
new Function("exports", compiled)(api);
const { durationMinutes, rewardCountdown } = api;
assert.equal(durationMinutes("1", "2", "30"), 1590);
assert.equal(durationMinutes("", "", "1"), 1);
assert.equal(durationMinutes("999", "23", "59"), 1439999);
for (const invalid of [
  ["", "", ""],
  ["0", "0", "0"],
  ["1000", "", ""],
  ["", "24", ""],
  ["", "", "60"],
  ["-1", "", ""],
  ["", "1.5", ""],
  ["", "", "1e2"],
]) {
  assert.equal(durationMinutes(...invalid), null);
}
const due = "2026-11-01T01:00:00-04:00";
const end = Date.parse(due);
assert.equal(rewardCountdown(due, end - 90000000).remaining, "1d 01:00:00");
assert.deepEqual(rewardCountdown(due, end - 1), { grace: false, end, remaining: "00:00:01" });
assert.deepEqual(rewardCountdown(due, end), {
  grace: true,
  end: end + 86400000,
  remaining: "1d 00:00:00",
});
assert.equal(rewardCountdown(due, end + 86399999).remaining, "00:00:01");
assert.equal(rewardCountdown(due, end + 86400000), null);
console.log("Reward timer input and deadline tests passed.");
