/** Foreground-only, monotonic JS animation callback intervals. No perpetual polling. */
export type FrameProbe = { at:string; count:number; elapsedMs:number; averageMs:number; p95Ms:number; maxMs:number; over50Ms:number };
export function probeJsFrames(signal:AbortSignal):Promise<FrameProbe|null>{
  return new Promise(resolve=>{
    let handle:number|null=null;
    let timer:ReturnType<typeof setTimeout>|undefined;
    let first:number|null=null,last:number|null=null;
    const intervals:number[]=[];
    let done=false;
    function finish(value:FrameProbe|null){
      if(done)return;
      done=true;
      if(handle!==null)cancelAnimationFrame(handle);
      if(timer!==undefined)clearTimeout(timer);
      signal.removeEventListener("abort",abort);
      resolve(value);
    }
    function abort(){finish(null);}
    function tick(now:number){
      handle=null;
      if(signal.aborted){finish(null);return;}
      if(first===null){first=now;last=now;}
      else {
        const gap=now-(last??now);
        last=now;
        if(Number.isFinite(gap)&&gap>=0)intervals.push(gap);
      }
      if(now-first>=2000||intervals.length>=600){
        if(!intervals.length){finish(null);return;}
        const sorted=[...intervals].sort((a,b)=>a-b);
        finish({at:new Date().toISOString(),count:intervals.length,elapsedMs:Math.round(now-first),averageMs:Math.round(intervals.reduce((s,x)=>s+x,0)/intervals.length),p95Ms:Math.round(sorted[Math.ceil(sorted.length*.95)-1]),maxMs:Math.round(sorted[sorted.length-1]),over50Ms:intervals.filter(x=>x>50).length});
        return;
      }
      handle=requestAnimationFrame(tick);
    }
    if(signal.aborted){finish(null);return;}
    signal.addEventListener("abort",abort,{once:true});
    timer=setTimeout(()=>finish(null),15000);
    handle=requestAnimationFrame(tick);
  });
}
