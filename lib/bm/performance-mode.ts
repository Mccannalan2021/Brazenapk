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
export function listBudget(mode:AppPerformanceMode){return mode==="Eco"?{initialNumToRender:6,maxToRenderPerBatch:5,windowSize:5}:mode==="Turbo"?{initialNumToRender:12,maxToRenderPerBatch:10,windowSize:11}:{initialNumToRender:8,maxToRenderPerBatch:7,windowSize:7};}
