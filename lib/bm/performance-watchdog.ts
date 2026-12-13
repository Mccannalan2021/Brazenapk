import {useEffect} from "react";
import {AppState,Platform} from "react-native";
import {recordPerformance} from "./performance";
export function usePerformanceWatchdog(){
 useEffect(()=>{
  let timer:ReturnType<typeof setTimeout>|null=null;
  let active=true;
  const stop=()=>{if(timer!==null){clearTimeout(timer);timer=null;}};
  const start=()=>{stop();if(!active||AppState.currentState!=="active")return;
    const expected=Date.now()+2000;
    timer=setTimeout(()=>{if(active&&AppState.currentState==="active"){recordPerformance("watchdog:js-delay",Math.max(0,Date.now()-expected));start();}},2000);
  };
  const sub=AppState.addEventListener("change",s=>{if(s==="active")start();else stop();});
  if(Platform.OS!=="web")start();
  return()=>{active=false;stop();sub.remove();};
 },[]);
}
