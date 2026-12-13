// Shared by the on-device comparison and local CLI; no network or storage.
const metrics=new Set([
 ...["tasks","rewards","penance","records","activity","ledger","tokens","pet","flow","petitions","proposals","initiations","rewardStatus","notifications","unread","balances","needs","signals"].map(x=>"data:"+x),
 ...["rpc","database","edge-function","auth","storage","other"].map(x=>"network:"+x),
 ...["records-batch","tasks-batch","habit-refresh","task-occurrences","habit-definitions","notifications","approvals","membership","balances","points-ledger"].map(x=>"network-detail:"+x),
 "startup:js-to-home-data","startup:js-to-home-mount","interaction:action","interaction:next-js-frame","live-play:ambient-prepare","watchdog:js-delay","recovery:optional-host-error",
]);
type Aggregate={metric:string;p95Ms:number;windowCount:number};
type ComparisonInput={device:{platform:string|null;model:string|null;os:string|null};runtime:string|null;metrics:Aggregate[]};
const record=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const metadata=(v:unknown):string|null=>typeof v==="string"&&v.length>0&&v.length<=200?v:null;
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
export function normalizeReport(value:unknown):ComparisonInput{
 const r=record(value);
 if(r.schemaVersion!==2||!Array.isArray(r.metrics)||r.metrics.length>60)throw Error("Expected a version 2 troubleshooting report.");
 const output:Aggregate[]=[];const seen=new Set<string>();
 for(const item of r.metrics){
  if(!item||typeof item!=="object"||Array.isArray(item))throw Error("Invalid timing aggregate.");
  const row=record(item);
  if(typeof row.metric!=="string"||!metrics.has(row.metric))continue;
  if(seen.has(row.metric))throw Error("Duplicate metric.");
  if(!finite(row.p95Ms)||typeof row.windowCount!=="number"||!Number.isInteger(row.windowCount)||row.windowCount<1||row.windowCount>120)throw Error("Invalid timing aggregate.");
  seen.add(row.metric);output.push({metric:row.metric,p95Ms:row.p95Ms,windowCount:row.windowCount});
 }
 const f=record(r.frameProbe);
 if(finite(f.p95Ms)&&typeof f.count==="number"&&Number.isInteger(f.count)&&f.count>=30&&f.count<=600&&finite(f.elapsedMs)&&f.elapsedMs>=1500&&f.elapsedMs<=15000){
  output.push({metric:"probe:js-frame-interval",p95Ms:f.p95Ms,windowCount:f.count});
 }
 const d=record(r.device);
 return {device:{platform:metadata(d.platform),model:metadata(d.model),os:metadata(d.os)},runtime:metadata(record(r.app).runtime),metrics:output};
}
export function compareNormalized(a:ComparisonInput,b:ComparisonInput){
 const warnings:string[]=[];
 if(!a.device.platform||!a.device.model||!a.device.os||a.device.platform!==b.device.platform||a.device.model!==b.device.model||a.device.os!==b.device.os)warnings.push("Device or OS differs or is unknown; compare with caution.");
 if(!a.runtime||!b.runtime||a.runtime!==b.runtime)warnings.push("Runtime differs or is unknown.");
 const before=new Map(a.metrics.map(row=>[row.metric,row])),after=new Map(b.metrics.map(row=>[row.metric,row]));
 const rows=[...new Set([...before.keys(),...after.keys()])].sort().map(metric=>{
  const x=before.get(metric),y=after.get(metric);
  if(!x||!y)return {metric,before:x?.p95Ms??null,after:y?.p95Ms??null,status:"unmatched"};
  const delta=y.p95Ms-x.p95Ms;
  const percent=x.p95Ms>0?Math.round(delta/x.p95Ms*100):null;
  const enough=Math.min(x.windowCount,y.windowCount)>=5;
  const changed=Math.abs(delta)>=10&&(x.p95Ms===0?delta>0:Math.abs(delta)/x.p95Ms>=.2);
  return {metric,before:x.p95Ms,after:y.p95Ms,deltaMs:delta,percent,beforeSamples:x.windowCount,afterSamples:y.windowCount,status:!enough?"insufficient samples":changed?(delta>0?"investigate regression":"improvement"):"within comparison tolerance"};
 });
 return {warnings,rows};
}
export function compareReports(before:unknown,after:unknown){return compareNormalized(normalizeReport(before),normalizeReport(after));}
