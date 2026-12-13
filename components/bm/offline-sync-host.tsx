import {useEffect} from "react";
import {AppState,Platform} from "react-native";
import {onlineManager} from "@tanstack/react-query";
import {useBM,useBMScope} from "~/lib/bm/provider";
import {queryClient} from "~/lib/bm/query";
import {autoSnapshotEnabled,saveCachedDatasets,syncOfflineMutations} from "~/lib/bm/offline-database";
const eligible=new Set(["tasks","rewards","activity","records","notifications"]);
export function OfflineSyncHost(){
 const {uid,rid}=useBMScope();const {refresh}=useBM();
 useEffect(()=>{
  if(!uid||!rid||Platform.OS==="web")return;
  let alive=true,running=false,lastSyncAttempt=0,lastSave=0;
  let timer:ReturnType<typeof setTimeout>|null=null;
  const foreground=()=>alive&&AppState.currentState==="active"&&onlineManager.isOnline();
  function replay(){if(!foreground()||running||Date.now()-lastSyncAttempt<10000)return;running=true;lastSyncAttempt=Date.now();const started=lastSyncAttempt;void syncOfflineMutations(uid,rid,true).then(d=>{if(alive&&d.lastSync!==null&&d.lastSync>=started)void refresh();}).catch(()=>undefined).finally(()=>{running=false;});}
  function capture(){if(!foreground()||!autoSnapshotEnabled()||timer!==null)return;
   timer=setTimeout(()=>{timer=null;if(!foreground()||!autoSnapshotEnabled())return;lastSave=Date.now();void saveCachedDatasets(uid,rid,true).catch(()=>undefined);},Math.max(3000,30000-(Date.now()-lastSave)));
  }
  const unsub=onlineManager.subscribe(online=>{if(online){replay();capture();}});
  const cacheSub=queryClient.getQueryCache().subscribe(event=>{const q=event.query;if(event.type==="updated"&&q.queryKey[0]==="bm"&&q.queryKey[1]===uid&&q.queryKey[2]===rid&&eligible.has(String(q.queryKey[3]))&&q.state.status==="success"&&q.state.fetchStatus==="idle")capture();});
  const app=AppState.addEventListener("change",state=>{if(state==="active"){replay();capture();}else if(timer!==null){clearTimeout(timer);timer=null;}});
  replay();capture();
  return()=>{alive=false;unsub();cacheSub();app.remove();if(timer!==null)clearTimeout(timer);};
 },[uid,rid,refresh]);
 return null;
}
