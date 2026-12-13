export function sharedPlaybackTarget(elapsed:number,duration:number,loop:boolean):number|null{
 if(!Number.isFinite(elapsed)||elapsed<0||!Number.isFinite(duration)||duration<=0)return null;
 if(!loop&&elapsed>=duration)return null;
 return loop?elapsed%duration:elapsed;
}
export function sharedPlaybackDrift(current:number,target:number,duration:number,loop:boolean):number{
 if(!Number.isFinite(current)||!Number.isFinite(target)||!Number.isFinite(duration)||duration<=0)return Infinity;
 if(!loop)return Math.abs(current-target);
 const normalized=((current%duration)+duration)%duration;
 const delta=Math.abs(normalized-target);
 return Math.min(delta,duration-delta);
}
