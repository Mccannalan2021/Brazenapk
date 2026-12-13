const fs=require("node:fs");
const validMetric=/^(data:[a-zA-Z]+|network:(rpc|database|edge-function|auth|storage|other)|network-detail:(records-batch|tasks-batch|habit-refresh|task-occurrences|habit-definitions|notifications|approvals|membership|balances|points-ledger)|startup:js-to-home-(data|mount)|interaction:(action|next-js-frame)|live-play:ambient-prepare|watchdog:js-delay|recovery:optional-host-error)$/;
function readReport(path){
 if(fs.statSync(path).size>2*1024*1024)throw Error("Report exceeds size limit.");
 return JSON.parse(fs.readFileSync(path,"utf8"));
}
function metrics(report){
 if(report?.schemaVersion!==2||!Array.isArray(report.metrics)||report.metrics.length>60)throw Error("Expected a version 2 troubleshooting report.");
 const result=new Map();
 for(const row of report.metrics){
  if(!row||typeof row.metric!=="string"||!validMetric.test(row.metric))continue;
  if(result.has(row.metric))throw Error("Duplicate metric.");
  if(!Number.isFinite(row.p95Ms)||row.p95Ms<0||!Number.isInteger(row.windowCount)||row.windowCount<1||row.windowCount>120)throw Error("Invalid timing aggregate.");
  result.set(row.metric,{p95Ms:row.p95Ms,windowCount:row.windowCount});
 }
 return result;
}
function compare(before,after){
 const a=metrics(before),b=metrics(after);
 const warnings=[];
 if(!before.device||!after.device||["platform","model","os"].some(k=>before.device[k]!==after.device[k]))warnings.push("Device or OS differs or is unknown; compare with caution.");
 if(!before.app||!after.app||before.app.runtime!==after.app.runtime)warnings.push("Runtime differs or is unknown.");
 const rows=[...new Set([...a.keys(),...b.keys()])].sort().map(metric=>{
  const x=a.get(metric),y=b.get(metric);
  if(!x||!y)return {metric,before:x?.p95Ms??null,after:y?.p95Ms??null,status:"unmatched"};
  const delta=y.p95Ms-x.p95Ms;
  const percent=x.p95Ms>0?Math.round(delta/x.p95Ms*100):null;
  const enough=Math.min(x.windowCount,y.windowCount)>=5;
  const changed=Math.abs(delta)>=10&&(x.p95Ms===0?delta>0:Math.abs(delta)/x.p95Ms>=.2);
  return {metric,before:x.p95Ms,after:y.p95Ms,deltaMs:delta,percent,beforeSamples:x.windowCount,afterSamples:y.windowCount,status:!enough?"insufficient samples":changed?(delta>0?"investigate regression":"improvement"):"within comparison tolerance"};
 });
 return {warnings,rows};
}
module.exports={compare};
if(require.main===module){
 try{
  if(process.argv.length!==4)throw Error("Usage: node scripts/compare-performance.cjs BEFORE.json AFTER.json");
  console.log(JSON.stringify(compare(readReport(process.argv[2]),readReport(process.argv[3])),null,2));
 }catch{console.error("Could not compare reports. Supply two readable, valid version 2 troubleshooting JSON files.");process.exitCode=1;}
}
