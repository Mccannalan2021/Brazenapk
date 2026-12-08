import type { Diagnostics } from "./diagnostics";
import type { FrameProbe } from "./frame-probe";
/** Explicit allowlist: do not export raw diagnostic messages, routes, query keys, or payloads. */
export function makeTroubleshootingReport(d:Diagnostics, update:{runtime:string|null;channel:string|null;updateId:string|null;embedded:boolean;development:boolean}, cache:{total:number;fetching:number;invalidated:number}, frame:FrameProbe|null){
  const problems=d.recent.reduce((out,row)=>{
    if(row.kind==="request"){
      const key=row.status===0?"networkFailure":row.status>=500?"http5xx":row.status>=400?"http4xx":"otherRequest";
      out[key]+=row.count??1;
    }else out.clientError+=row.count??1;
    return out;
  },{networkFailure:0,http5xx:0,http4xx:0,otherRequest:0,clientError:0});
  return {schemaVersion:2,generatedAt:d.at,scope:"current app process; cache counts current relationship only",app:{version:d.appVersion,build:d.build,...update},device:{platform:d.platform,model:d.device,os:d.os,viewport:d.viewport},network:{online:d.network.online,type:d.network.type},cache,problems,frameProbe:frame,metrics:(d.performance??[]).map(x=>({metric:x.metric,count:x.count,averageMs:x.averageMs,maxMs:x.maxMs,p95Ms:x.p95Ms,windowCount:x.windowCount})),notes:["Frame intervals and next-JS-frame timings are JavaScript callbacks, not native FPS or physical tap-to-paint latency.","p95 uses the most recent 120 samples; averages and maxima cover the current process.","No raw URLs, query keys, error messages, user content or account identifiers are included."]};
}
