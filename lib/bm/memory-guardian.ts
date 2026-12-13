import {useEffect} from "react";
import {AppState,Platform} from "react-native";
import {queryClient} from "./query";
/** Never evict observed, fetching or paused queries. No disk files or server rows touched. */
export function releaseUnusedQueryMemory(){
 const before=queryClient.getQueryCache().getAll().length;
 queryClient.removeQueries({predicate:q=>q.getObserversCount()===0&&q.state.fetchStatus==="idle"});
 return before-queryClient.getQueryCache().getAll().length;
}
export function useMemoryGuardian(){
 useEffect(()=>{
  if(Platform.OS!=="ios")return;
  const sub=AppState.addEventListener("memoryWarning",()=>{releaseUnusedQueryMemory();});
  return()=>sub.remove();
 },[]);
}
