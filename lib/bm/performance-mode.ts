import {useSyncExternalStore} from "react";
export type AppPerformanceMode="Eco"|"Adaptive"|"Turbo";
let mode:AppPerformanceMode="Adaptive";
const listeners=new Set<()=>void>();
let optionalStartupPaused=false;
export function getOptionalStartupPaused(){return optionalStartupPaused;}
export function setOptionalStartupPaused(next:boolean){if(next===optionalStartupPaused)return;optionalStartupPaused=next;for(const listener of listeners)listener();}
export function getPerformanceMode(){return mode;}
export function setPerformanceMode(next:AppPerformanceMode){if(next===mode)return;mode=next;for(const listener of listeners)listener();}
function subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}
export function useOptionalStartupPaused(){return useSyncExternalStore(subscribe,getOptionalStartupPaused,getOptionalStartupPaused);}
export function usePerformanceMode(){return useSyncExternalStore(subscribe,getPerformanceMode,getPerformanceMode);}
/** Adaptive uses device RAM capacity, not a live heap measurement. Unknown devices keep the standard budget. */
export function listBudget(mode:AppPerformanceMode,totalMemory?:number|null){
 const compact=mode==="Eco"||(mode==="Adaptive"&&typeof totalMemory==="number"&&Number.isFinite(totalMemory)&&totalMemory>0&&totalMemory<4*1073741824);
 return compact?{initialNumToRender:6,maxToRenderPerBatch:5,windowSize:5}:mode==="Turbo"?{initialNumToRender:12,maxToRenderPerBatch:10,windowSize:11}:{initialNumToRender:8,maxToRenderPerBatch:7,windowSize:7};
}
