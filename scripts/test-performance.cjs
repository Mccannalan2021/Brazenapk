const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const source = fs.readFileSync(path.join(__dirname, "../lib/bm/performance.ts"), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const exportsObject = {};
vm.runInNewContext(js, { exports: exportsObject });
const { secondsUntil, nextSecondDelay } = exportsObject;
assert.equal(secondsUntil(10000, 0), 10);
assert.equal(secondsUntil(10000, 9001), 1);
assert.equal(secondsUntil(10000, 10000), 0);
assert.equal(secondsUntil(10000, 11000), 0);
assert.equal(nextSecondDelay(10000, 0), 1000);
assert.equal(nextSecondDelay(10000, 249), 751);
assert.equal(nextSecondDelay(10000, 9999), 1);
assert.equal(nextSecondDelay(10000, 10000), 0);
// Simulate a 60-second session: precisely one wake per displayed second.
let now = 0, wakeups = 0;
while (secondsUntil(60000, now)) {
  now += nextSecondDelay(60000, now);
  wakeups++;
}
assert.equal(now, 60000);
assert.equal(wakeups, 60);
console.log("Deadline boundary, delayed tick, expiry and wake-up regression checks passed.");
