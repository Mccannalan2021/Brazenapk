const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),ts=require("typescript");
const compiled=ts.transpileModule(fs.readFileSync(path.join(__dirname,"../lib/bm/performance-comparison.ts"),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const api={};
vm.runInNewContext(compiled,{exports:api});
function readReport(file){
 if(fs.statSync(file).size>2*1024*1024)throw Error("Report exceeds size limit.");
 return JSON.parse(fs.readFileSync(file,"utf8"));
}
module.exports={compare:api.compareReports};
if(require.main===module){
 try{
  if(process.argv.length!==4)throw Error("Usage: node scripts/compare-performance.cjs BEFORE.json AFTER.json");
  console.log(JSON.stringify(api.compareReports(readReport(process.argv[2]),readReport(process.argv[3])),null,2));
 }catch{console.error("Could not compare reports. Supply two readable, valid version 2 troubleshooting JSON files.");process.exitCode=1;}
}
