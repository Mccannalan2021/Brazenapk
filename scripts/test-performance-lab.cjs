const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const exportsObject = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/bm/performance-lab.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
  exports:exportsObject,
  require(name){assert.equal(name,"./performance");return {recentPerformance:()=>[{metric:"network:rpc",count:3,averageMs:400,maxMs:600}]};}
});
const {summarizeIntervals,readLabMetrics}=exportsObject;
assert.equal(summarizeIntervals([0,-1,NaN,Infinity]),null);
const result=summarizeIntervals([16,17,100,NaN]);
assert.equal(result.callbacks,3);
assert.equal(result.averageIntervalMs,44);
assert.equal(result.p95IntervalMs,100);
assert.equal(summarizeIntervals(Array(999).fill(16)).callbacks,300);
assert.equal(readLabMetrics()[0].targetMs,300);
console.log("Performance Lab aggregation contracts passed.");
