import {useSyncExternalStore} from "react";
import {authStorage,sessionStorageAvailable} from "./storage";
export type AppPerformanceMode="Eco"|"Adaptive"|"Turbo";
let mode:AppPerformanceMode="Adaptive";
const listeners=new Set<()=>void>();
let optionalStartupPaused=false;
export function getOptionalStartupPaused(){return optionalStartupPaused;}
export function setOptionalStartupPaused(next:boolean){if(next===optionalStartupPaused)return;optionalStartupPaused=next;for(const listener of listeners)listener();}
export function getPerformanceMode(){return mode;}
const modeKey="brazen.performance.preference.v2";
let revision=0;
let initialized:Promise<void>|null=null;
let writes:Promise<void>=Promise.resolve();
let storageFailed=false;
function validMode(value:unknown):value is AppPerformanceMode{return value==="Eco"||value==="Adaptive"||value==="Turbo";}
function notify(){for(const listener of listeners)listener();}
export function initializePerformanceMode():Promise<void>{
 if(initialized)return initialized;
 const ticket=revision;
 initialized=(async()=>{
  try{
   const value=await authStorage.getItem(modeKey);
   if(ticket===revision&&validMode(value)&&value!==mode){mode=value;notify();}
  }catch{storageFailed=true;notify();}
 })();
 return initialized;
}
export function setPerformanceMode(next:AppPerformanceMode){
 if(!validMode(next))return;
 revision++;
 if(next!==mode){mode=next;notify();}
 // Serialize writes so a slow earlier selection cannot overwrite a newer one.
 writes=writes.catch(()=>undefined).then(async()=>{
  try{await authStorage.setItem(modeKey,next);storageFailed=!sessionStorageAvailable();}
  catch{storageFailed=true;}
  notify();
 });
}
export function usePerformanceStorageFailed(){return useSyncExternalStore(subscribe,()=>storageFailed,()=>false);}
function subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}
export function useOptionalStartupPaused(){return useSyncExternalStore(subscribe,getOptionalStartupPaused,getOptionalStartupPaused);}
export function usePerformanceMode(){return useSyncExternalStore(subscribe,getPerformanceMode,getPerformanceMode);}
/** Adaptive uses device RAM capacity, not a live heap measurement. Unknown devices keep the standard budget. */
export function listBudget(mode:AppPerformanceMode,totalMemory?:number|null){
 const compact=mode==="Eco"||(mode==="Adaptive"&&typeof totalMemory==="number"&&Number.isFinite(totalMemory)&&totalMemory>0&&totalMemory<4*1073741824);
 return compact?{initialNumToRender:6,maxToRenderPerBatch:5,windowSize:5}:mode==="Turbo"?{initialNumToRender:12,maxToRenderPerBatch:10,windowSize:11}:{initialNumToRender:8,maxToRenderPerBatch:7,windowSize:7};
}
