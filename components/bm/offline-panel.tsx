import React,{useEffect,useState,useSyncExternalStore} from "react";
import {Platform,View} from "react-native";
import {onlineManager} from "@tanstack/react-query";
import {useBM,useBMScope} from "~/lib/bm/provider";
import {readOfflineDatabase,saveCachedDatasets,clearOfflineDatabase,enqueueDisplayMode,discardOfflineMutation,syncOfflineMutations,subscribeOffline,offlineRevision,setOfflineOptions} from "~/lib/bm/offline-database";
import {Action,Card,Hint,Text} from "./ui";
function ScopedOfflinePanel({uid,rid}:{uid:string;rid:string}){
 const bm=useBM();
 const online=useSyncExternalStore(listener=>onlineManager.subscribe(listener),()=>onlineManager.isOnline(),()=>true);
 const rev=useSyncExternalStore(subscribeOffline,offlineRevision,offlineRevision);
 const [db,setDb]=useState<Awaited<ReturnType<typeof readOfflineDatabase>>|null>(null);
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [expanded,setExpanded]=useState<string|null>(null);
 const [confirmClear,setConfirmClear]=useState(false);
 useEffect(()=>{let alive=true;if(uid&&rid&&Platform.OS!=="web")void readOfflineDatabase(uid,rid).then(v=>{if(alive)setDb(v);}).catch(()=>undefined);return()=>{alive=false;};},[uid,rid,rev]);
 async function run(task:()=>Promise<unknown>){if(busy)return;setBusy(true);setError("");try{await task();setDb(await readOfflineDatabase(uid,rid));}catch(e){setError(e instanceof Error?e.message:"Offline operation failed.");}finally{setBusy(false);}}
 if(Platform.OS==="web")return <Card><Text className="text-h3">Synchronization Centre</Text><Hint>Encrypted persistent data and offline queue are available on supported native devices only.</Hint></Card>;
 const mode=bm.profile?.ui_mode==="arcade"?"arcade":"original";
 return <Card><Text className="text-h3">Synchronization Centre</Text><Hint>Encrypted read-only copies are separate from live data. No saved approvals, balances, permissions, alarms or device-control state is used as authority.</Hint>
 <Text>{online?"Online":"Offline"} · {db?.queue.length??0} queued changes · {db?.datasets.length??0} offline datasets</Text>
 <Text>{db?.lastSync?"Last sync: "+new Date(db.lastSync).toLocaleString():"No completed synchronization yet"}</Text>
 <Action secondary label={db?.autoSave?"Disable automatic offline copies":"Enable automatic offline copies"} disabled={busy||!uid||!rid} onPress={()=>void run(()=>setOfflineOptions(uid,rid,{autoSave:!db?.autoSave}))}/>
 <Action secondary label={db?.autoSync===false?"Enable automatic reconnect sync":"Pause automatic reconnect sync"} disabled={busy||!uid||!rid} onPress={()=>void run(()=>setOfflineOptions(uid,rid,{autoSync:db?.autoSync===false}))}/>
 <Action secondary label="Save loaded screens for offline browsing" disabled={busy||!uid||!rid} onPress={()=>void run(()=>saveCachedDatasets(uid,rid))}/>
 <Hint>Open Tasks, Rewards, Activity, Love notes or Inbox first. Saves up to 300 text summaries per loaded dataset. No private media files or raw structured records.</Hint>
 {db?.datasets.map(set=><View key={set.name} className="gap-2 rounded-xl bg-muted p-3"><Text>{set.name} · {set.rows.length}/{set.total} entries</Text><Text className="text-caption">Saved data from {new Date(set.savedAt).toLocaleString()} · may be outdated</Text><Action secondary label={expanded===set.name?"Hide offline entries":"Browse offline entries"} onPress={()=>setExpanded(v=>v===set.name?null:set.name)}/>{expanded===set.name&&set.rows.slice(0,40).map((r,i)=><View key={i} className="gap-1"><Text>{r.label}</Text><Hint>{r.detail}</Hint></View>)}{expanded===set.name&&set.rows.length>40&&<Hint>Preview shows the first 40 entries.</Hint>}</View>)}
 <Text className="text-h5">Offline mutation queue</Text>
 <Action secondary label={"Queue interface change to "+(mode==="arcade"?"Original":"Arcade")} disabled={busy||!uid||!rid||!bm.profile} onPress={()=>void run(()=>enqueueDisplayMode(uid,rid,mode,mode==="arcade"?"original":"arcade"))}/>
 {db?.queue.map(m=><View key={m.id} className="gap-2"><Text>{m.kind==="display-mode"?m.desired+" interface":m.desired?"Add favourite":"Remove favourite"} · {m.status}</Text><Action secondary label="Discard queued change" disabled={busy} onPress={()=>void run(()=>discardOfflineMutation(uid,rid,m.id))}/></View>)}
 <Action label="Synchronize eligible changes" disabled={busy||!db?.queue.some(m=>m.status==="pending")||!online} onPress={()=>void run(async()=>{await syncOfflineMutations(uid,rid);await bm.refresh();})}/>
 <Hint>Your own display preference and private prompt favourites can be replayed offline. Display preference conflicts are flagged; favourite writes are atomic and idempotent. When enabled, queued changes are retried on reconnect after account and relationship verification. Nothing is sent while offline.</Hint>
 <Action secondary label={confirmClear?"Confirm clear encrypted copies and queue":"Clear encrypted offline data"} disabled={busy||!uid||!rid} onPress={()=>{if(!confirmClear){setConfirmClear(true);return;}setConfirmClear(false);void run(()=>clearOfflineDatabase(uid,rid));}}/>
 {!!error&&<Text accessibilityRole="alert">{error}</Text>}
 </Card>;
}
export function OfflinePanel(){const {uid,rid}=useBMScope();return <ScopedOfflinePanel key={uid+":"+rid} uid={uid} rid={rid}/>;}
