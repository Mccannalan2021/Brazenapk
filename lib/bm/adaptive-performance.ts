import { useSyncExternalStore } from "react";
import { authStorage } from "./storage";

// Device-only cosmetic preference; no account or relationship data is stored.
export type PerformanceMode = "Adaptive" | "Full" | "Lightweight";
let mode: PerformanceMode = "Adaptive";
const key = "brazen.performance.mode.v1";
const listeners = new Set<() => void>();
let revision = 0;
let initialized = false;
function valid(value: unknown): value is PerformanceMode {
  return value === "Adaptive" || value === "Full" || value === "Lightweight";
}
function publish(value: PerformanceMode) {
  if (mode === value) return;
  mode = value;
  listeners.forEach(fn=>fn());
}
export function initializePerformanceMode() {
  if (initialized) return;
  initialized = true;
  const ticket = revision;
  void authStorage.getItem(key).then(value=>{
    if (revision === ticket && valid(value)) publish(value);
  }).catch(()=>undefined);
}
let write = Promise.resolve();
export function setPerformanceMode(value: PerformanceMode) {
  if (!valid(value)) return;
  revision++;
  publish(value);
  write = write.catch(()=>undefined).then(()=>authStorage.setItem(key,value)).catch(()=>undefined);
}
function subscribe(fn:()=>void) { listeners.add(fn); return ()=>{listeners.delete(fn);}; }
export function getPerformanceMode() { return mode; }
export function usePerformanceMode() { return useSyncExternalStore(subscribe,getPerformanceMode,getPerformanceMode); }
