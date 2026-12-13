import React,{useEffect,useMemo,useState,useSyncExternalStore} from "react";
import {Platform,View} from "react-native";
import * as Clipboard from "expo-clipboard";
import {onlineManager} from "@tanstack/react-query";
import {useBM,useBMScope} from "~/lib/bm/provider";
import {readOfflineDatabase,saveCachedDatasets,clearOfflineDatabase,enqueueDisplayMode,discardOfflineMutation,syncOfflineMutations,subscribeOffline,offlineRevision,setOfflineOptions,discardRecordDraft,retryDisplayConflict} from "~/lib/bm/offline-database";
import {Action,Card,Field,Hint,Text} from "./ui";
import {offlineBrowsePage} from "~/lib/bm/offline-browse";
import {TextDraftControls} from "./text-draft";
function ScopedOfflinePanel({uid,rid}:{uid:string;rid:string}){
 const bm=useBM();
 const online=useSyncExternalStore(listener=>onlineManager.subscribe(listener),()=>onlineManager.isOnline(),()=>true);
 const rev=useSyncExternalStore(subscribeOffline,offlineRevision,offlineRevision);
 const [db,setDb]=useState<Awaited<ReturnType<typeof readOfflineDatabase>>|null>(null);
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [expanded,setExpanded]=useState<string|null>(null);
 const [confirmClear,setConfirmClear]=useState(false);
 const [reviewConflict,setReviewConflict]=useState<string|null>(null);
 const [reviewDraft,setReviewDraft]=useState<string|null>(null);
 const [compose,setCompose]=useState(false);
 const [search,setSearch]=useState("");const [page,setPage]=useState(0);
 const activeSet=db?.datasets.find(set=>set.name===expanded);
 const browse=useMemo(()=>offlineBrowsePage(activeSet?.rows??[],search,page),[activeSet,search,page]);
 useEffect(()=>{let alive=true;if(uid&&rid&&Platform.OS!=="web")void readOfflineDatabase(uid,rid).then(v=>{if(alive)setDb(v);}).catch(e=>{if(alive){setDb(null);setError(e instanceof Error?e.message:"Offline copies could not be loaded.");}});return()=>{alive=false;};},[uid,rid,rev]);
 async function run(task:()=>Promise<unknown>){if(busy)return;setBusy(true);setError("");try{await task();setDb(await readOfflineDatabase(uid,rid));}catch(e){setError(e instanceof Error?e.message:"Offline operation failed.");}finally{setBusy(false);}}
 if(Platform.OS==="web")return <Card><Text className="text-h3">Synchronization Centre</Text><Hint>Encrypted persistent data and offline queue are available on supported native devices only.</Hint></Card>;
 const mode=bm.profile?.ui_mode==="arcade"?"arcade":"original";
 return <Card><Text className="text-h3">Synchronization Centre</Text><Hint>Encrypted read-only copies are separate from live data. No saved approvals, balances, permissions, alarms or device-control state is used as authority.</Hint>
 <Text>{online?"Online":"Offline"} · {db?.queue.length??0} queued changes · {db?.datasets.length??0} offline datasets</Text>
 <Text>{db?.lastSync?"Last sync: "+new Date(db.lastSync).toLocaleString():"No completed synchronization yet"}</Text>
 <Action secondary label={db?.autoSave?"Disable automatic offline copies":"Enable automatic offline copies"} disabled={busy||!uid||!rid} onPress={()=>void run(()=>setOfflineOptions(uid,rid,{autoSave:!db?.autoSave}))}/>
 <Action secondary label={db?.autoSync===false?"Enable automatic reconnect sync":"Pause automatic reconnect sync"} disabled={busy||!uid||!rid} onPress={()=>void run(()=>setOfflineOptions(uid,rid,{autoSync:db?.autoSync===false}))}/>
 <Action secondary label="Save loaded screens for offline browsing" disabled={busy||!uid||!rid} onPress={()=>void run(()=>saveCachedDatasets(uid,rid))}/>
 <Hint>Open Tasks, Rewards, Penance, Activity, Love notes or Inbox first. Saves up to 300 text summaries per loaded dataset. Search or page through all saved entries. No private media files or raw structured records.</Hint>
 {db?.datasets.map(set=><View key={set.name} className="gap-2 rounded-xl bg-muted p-3">
   <Text>{set.name} · {set.rows.length}/{set.total} entries</Text>
   <Text className="text-caption">Saved data from {new Date(set.savedAt).toLocaleString()} · may be outdated</Text>
   <Action secondary label={expanded===set.name?"Hide offline entries":"Browse offline entries"} onPress={()=>{setExpanded(v=>v===set.name?null:set.name);setSearch("");setPage(0);}}/>
   {expanded===set.name&&<>
     <Field label="Search saved entries" value={search} onChange={v=>{setSearch(v);setPage(0);}} placeholder="Search titles or details" maxLength={100}/>
     <Hint>{browse.total} matching saved entries{set.total>set.rows.length?" · additional server entries are not in this offline copy":""}</Hint>
     {!browse.total&&<Hint>No matching saved entries.</Hint>}
     {browse.rows.map((r,i)=><View key={browse.page+":"+i} className="gap-1"><Text>{r.label}</Text><Hint>{r.detail}</Hint></View>)}
     {browse.pages>1&&<><Text>Page {browse.page+1} of {browse.pages}</Text><Action secondary label="Previous page" disabled={browse.page===0} onPress={()=>setPage(browse.page-1)}/><Action secondary label="Next page" disabled={browse.page+1>=browse.pages} onPress={()=>setPage(browse.page+1)}/></>}
   </>}
 </View>)}
 <Action secondary label={compose?"Hide offline writing desk":"Open offline writing desk"} disabled={!uid||!rid} onPress={()=>setCompose(v=>!v)}/>
 {compose&&<OfflineWritingDesk/>}
 <Text className="text-h5">Saved editing drafts · {db?.drafts?.length??0}</Text>
 <Hint>These are private text drafts, not queued server edits. Open the original item online to restore against its saved revision. Review or copy the text here if the original changed. No automatic sending.</Hint>
 {db?.drafts?.map(d=>{const key=d.kind+":"+d.recordId;return <View key={key} className="gap-2 rounded-xl bg-muted p-3">
  <Text>{d.kind==="note"?"Note":"Task"} · {d.title||"Untitled"}</Text><Hint>Kept {new Date(d.savedAt).toLocaleString()}</Hint>
  <Action secondary label={reviewDraft===key?"Hide draft text":"Review draft text"} onPress={()=>setReviewDraft(v=>v===key?null:key)}/>
  {reviewDraft===key&&<><Text>{d.detail}</Text><Action secondary label="Copy draft text" disabled={busy} onPress={()=>void run(()=>Clipboard.setStringAsync(d.title+"\\n"+d.detail))}/><Hint>Clipboard contents may be accessible to other apps.</Hint><Action secondary label="Discard this saved draft" disabled={busy} onPress={()=>void run(()=>discardRecordDraft(uid,rid,d.kind,d.recordId,d.savedAt))}/></>}
 </View>;})}
 <Text className="text-h5">Offline mutation queue</Text>
 <Action secondary label={"Queue interface change to "+(mode==="arcade"?"Original":"Arcade")} disabled={busy||!uid||!rid||!bm.profile} onPress={()=>void run(()=>enqueueDisplayMode(uid,rid,mode,mode==="arcade"?"original":"arcade"))}/>
 {db?.queue.map(m=><View key={m.id} className="gap-2"><Text>{m.kind==="display-mode"?m.desired+" interface":m.kind==="notification-read"?"Mark inbox notification as seen":m.desired?"Add favourite":"Remove favourite"} · {m.status}</Text><Action secondary label={m.status==="conflict"?"Keep server state / discard queued change":"Discard queued change"} disabled={busy} onPress={()=>void run(()=>discardOfflineMutation(uid,rid,m.id))}/>{m.kind==="display-mode"&&m.status==="conflict"&&<><Action secondary label="Review conflict" disabled={busy||!online} onPress={()=>{setReviewConflict(m.id);void run(()=>bm.refresh());}}/>{reviewConflict===m.id&&<><Hint>Current loaded server setting: {mode}. Your queued choice: {m.desired}. Reapply only if you still want it. We verify the server value again before requeueing.</Hint><Action secondary label={"Requeue my "+m.desired+" preference"} disabled={busy||!online||!bm.profile} onPress={()=>void run(async()=>{await retryDisplayConflict(uid,rid,m.id,mode);setReviewConflict(null);})}/></>}</>}</View>)}
 <Action label="Synchronize eligible changes" disabled={busy||!db?.queue.some(m=>m.status==="pending")||!online} onPress={()=>void run(async()=>{await syncOfflineMutations(uid,rid);await bm.refresh();})}/>
 <Hint>Your own display preference, private prompt favourites and inbox read acknowledgements can be replayed offline. Display preference conflicts are flagged; favourite writes are atomic and idempotent. When enabled, queued changes are retried on reconnect after account and relationship verification. Nothing is sent while offline.</Hint>
 <Action secondary label={confirmClear?"Confirm clear copies, drafts and queue":"Clear encrypted offline data"} disabled={busy||!uid||!rid} onPress={()=>{if(!confirmClear){setConfirmClear(true);return;}setConfirmClear(false);void run(()=>clearOfflineDatabase(uid,rid));}}/>
 {!!error&&<Text accessibilityRole="alert">{error}</Text>}
 </Card>;
}
export function OfflinePanel(){const {uid,rid}=useBMScope();return <ScopedOfflinePanel key={uid+":"+rid} uid={uid} rid={rid}/>;}

function OfflineWritingDesk(){
 const [kind,setKind]=useState<"note"|"task">("note");
 const [title,setTitle]=useState("");
 const [detail,setDetail]=useState("");
 const bm=useBM();
 const canDraftTask=bm.relationship?.role==="husband";
 const select=(next:"note"|"task")=>{
  if(title.trim()||detail.trim())return;
  setKind(next);
 };
 return <View className="gap-2 rounded-xl border border-border p-3">
  <Text className="text-h6">Offline writing desk</Text>
  <Hint>Compose a new note or ordinary task idea without loading any live records. Keep the text, then restore it in the appropriate new editor when online. Nothing is sent, assigned or scheduled here.</Hint>
  <Action secondary label="New note draft" disabled={kind==="note"||!!title.trim()||!!detail.trim()} onPress={()=>select("note")}/>
  {canDraftTask&&<Action secondary label="New simple task draft" disabled={kind==="task"||!!title.trim()||!!detail.trim()} onPress={()=>select("task")}/>}
  <Text>{kind==="note"?"Note":"Task"} draft</Text>
  <Field label="Draft title" value={title} onChange={setTitle} maxLength={150}/>
  <Field label="Draft text" value={detail} onChange={setDetail} multiline maxLength={4000}/>
  <TextDraftControls key={kind} kind={kind} title={title} detail={detail} onRestore={draft=>{setTitle(draft.title);setDetail(draft.detail);}}/>
  <Action secondary label="Clear this form (kept draft remains)" onPress={()=>{setTitle("");setDetail("");}}/>
 </View>;
}
