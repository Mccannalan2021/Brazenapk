import { Platform } from "react-native";
import * as Network from "expo-network";
import { reconnectMonitor } from "./reconnect-core";

/** Native module already used by diagnostics. Optional listener falls back to
 * existing foreground checks and polls on older/unsupported binaries. */
export function watchReconnect(onReconnect:()=>void){
  if(Platform.OS==="web"){
    if(typeof window==="undefined")return ()=>undefined;
    const resume=()=>onReconnect();
    window.addEventListener("online",resume);
    return ()=>window.removeEventListener("online",resume);
  }
  let alive=true;
  let revision=0;
  const monitor=reconnectMonitor(()=>{if(alive)onReconnect();});
  let sub:{remove:()=>void}|undefined;
  try{
    sub=Network.addNetworkStateListener(state=>{revision++;if(alive)monitor(state);});
    const initial=revision;
    void Network.getNetworkStateAsync().then(state=>{
      if(alive&&revision===initial)monitor(state);
    }).catch(()=>undefined);
  }catch{/* Polling remains available. */}
  return ()=>{alive=false;sub?.remove();};
}
