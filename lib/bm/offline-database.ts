import {Platform} from "react-native";
import {File,Paths} from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import {AESEncryptionKey,AESSealedData,aesEncryptAsync,aesDecryptAsync} from "expo-crypto";
import {randomUUID} from "expo-crypto";
import {supabase} from "./client";
import {setPrivateFavourite} from "./couple-experience";
import {queryClient,invalidateCoalesced} from "./query";
import {onlineManager} from "@tanstack/react-query";
export type DisplayMode="original"|"arcade";
type Entry={label:string;detail:string};
type Dataset={name:string;savedAt:number;rows:Entry[];total:number};
type Mutation={id:string;status:"pending"|"conflict";createdAt:number}&({kind:"display-mode";base:DisplayMode;desired:DisplayMode}|{kind:"favourite";promptId:string;desired:boolean}|{kind:"notification-read";notificationId:string});
export type RecordTextDraft={kind:"note"|"task";recordId:string;baseline:string;title:string;detail:string;savedAt:number};
type Database={version:1;drafts?:RecordTextDraft[];scope:string;datasets:Dataset[];queue:Mutation[];lastSync:number|null;autoSave?:boolean;autoSync?:boolean};
type Header={scope:string;slot:0|1;key:string};
const KEY="bm.offline.database.v1";
const MAX_BYTES=2_000_000,MAX_ROWS=300;
const opts={keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
let scope="",epoch=0;
let autoSaveEnabled=false;
export function autoSnapshotEnabled(){return autoSaveEnabled;}
let tail:Promise<unknown>=Promise.resolve();
const listeners=new Set<()=>void>();
let revision=0;
export function subscribeOffline(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}
export function offlineRevision(){return revision;}
function changed(){revision++;for(const l of listeners)l();}
const serial=<T,>(fn:()=>Promise<T>):Promise<T>=>{const job=tail.then(fn,fn);tail=job.catch(()=>undefined);return job;};
const fileFor=(slot:0|1)=>new File(Paths.document,"bm-offline-db-v1-"+slot+".bin");
async function native(){if(Platform.OS==="web"||!await SecureStore.isAvailableAsync())throw Error("Encrypted offline storage requires a supported native device.");}
async function header():Promise<Header|null>{const s=await SecureStore.getItemAsync(KEY,opts);if(!s)return null;const h=JSON.parse(s) as Header;if(typeof h.scope!=="string"||![0,1].includes(h.slot)||typeof h.key!=="string")throw Error("Invalid encrypted database metadata.");return h;}
const empty=(s:string):Database=>({version:1,scope:s,datasets:[],queue:[],lastSync:null});
function assertScope(s:string,e:number){if(!s||scope!==s||epoch!==e)throw Error("Offline account scope changed.");}
const notificationIdValid=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
function validRecordDraft(v:unknown):v is RecordTextDraft{
 if(!v||typeof v!=="object")return false;
 const x=v as RecordTextDraft;
 return (x.kind==="note"||x.kind==="task")&&notificationIdValid(x.recordId)&&typeof x.baseline==="string"&&x.baseline.length<=64&&Number.isFinite(Date.parse(x.baseline))&&typeof x.title==="string"&&x.title.length<=150&&typeof x.detail==="string"&&x.detail.length<=4000&&Number.isFinite(x.savedAt);
}
function isMode(v:unknown):v is DisplayMode{return v==="original"||v==="arcade";}
async function read(s:string):Promise<Database>{
 await native();const h=await header();if(!h||h.scope!==s)return empty(s);
 const file=fileFor(h.slot);if(!file.exists||file.size>MAX_BYTES+128)throw Error("Encrypted database is unavailable.");
 const key=await AESEncryptionKey.import(h.key,"hex");
 const data=await aesDecryptAsync(AESSealedData.fromCombined(await file.bytes()),key);
 if(typeof data==="string")throw Error("Unexpected database format.");
 const d=JSON.parse(new TextDecoder().decode(new Uint8Array(data))) as Database;
 if(d.drafts!==undefined&&(!Array.isArray(d.drafts)||d.drafts.length>20||!d.drafts.every(validRecordDraft)))throw Error("Encrypted draft validation failed.");
 if(d.version!==1||d.scope!==s||!Array.isArray(d.datasets)||d.datasets.length>8||!Array.isArray(d.queue)||d.queue.length>20||!d.queue.every(m=>["pending","conflict"].includes(m.status)&&(m.kind==="display-mode"?isMode(m.base)&&isMode(m.desired):m.kind==="notification-read"?notificationIdValid(m.notificationId):m.kind==="favourite"&&typeof m.promptId==="string"&&m.promptId.length>0&&m.promptId.length<=100&&typeof m.desired==="boolean")))throw Error("Encrypted database validation failed.");
 return d;
}
async function write(d:Database,e:number){
 assertScope(d.scope,e);await native();
 const bytes=new TextEncoder().encode(JSON.stringify(d));if(bytes.length>MAX_BYTES)throw Error("Encrypted database size limit reached.");
 const old=await header(),slot:0|1=old?.slot===0?1:0;
 const key=await AESEncryptionKey.generate(),sealed=await aesEncryptAsync(bytes,key);
 const encrypted=await sealed.combined();assertScope(d.scope,e);
 const file=fileFor(slot);file.create({overwrite:true});file.write(encrypted);
 const encoded=await key.encoded("hex");assertScope(d.scope,e);
 await SecureStore.setItemAsync(KEY,JSON.stringify({scope:d.scope,slot,key:encoded}),opts);
 const previous=fileFor(slot===0?1:0);if(previous.exists)previous.delete();
 changed();
}
async function wipe(s:string){if(Platform.OS==="web"||!await SecureStore.isAvailableAsync())return;const h=await header();if(h?.scope!==s)return;await SecureStore.deleteItemAsync(KEY,opts);for(const slot of [0,1] as const){const f=fileFor(slot);if(f.exists)f.delete();}changed();}
export function setOfflineDatabaseScope(uid:string,rid:string){const next=uid&&rid?uid+":"+rid:"";if(next===scope)return;const old=scope;scope=next;epoch++;autoSaveEnabled=false;changed();if(old)void serial(()=>wipe(old)).catch(()=>undefined);if(next&&Platform.OS!=="web"){const e=epoch;void serial(async()=>{const d=await read(next);if(scope===next&&epoch===e){autoSaveEnabled=d.autoSave===true;changed();}}).catch(()=>undefined);}}
export function clearOfflineDatabaseScope(){setOfflineDatabaseScope("","");}
export function readOfflineDatabase(uid:string,rid:string){const s=uid+":"+rid,e=epoch;return serial(async()=>{assertScope(s,e);const d=await read(s);assertScope(s,e);return d;});}
export function clearOfflineDatabase(uid:string,rid:string){const s=uid+":"+rid,e=epoch;return serial(async()=>{assertScope(s,e);autoSaveEnabled=false;await wipe(s);});}
const projection=[
 ["tasks","habits","Tasks"],["rewards","rewards","Rewards"],["penance","punishments","Penance"],["activity","activity","Activity"],["records","loveNotes","Love notes"],["notifications","notifications","Inbox"]
] as const;
function clean(v:unknown,max:number){return typeof v==="string"?v.replace(/https?:\/\/\S+/gi,"[link omitted]").slice(0,max):"";}
export function setOfflineOptions(uid:string,rid:string,patch:{autoSave?:boolean;autoSync?:boolean}){const s=uid+":"+rid,e=epoch;return serial(async()=>{assertScope(s,e);const d=await read(s);if(patch.autoSave!==undefined)d.autoSave=patch.autoSave;if(patch.autoSync!==undefined)d.autoSync=patch.autoSync;await write(d,e);if(scope===s&&epoch===e)autoSaveEnabled=d.autoSave===true;return d;});}
export function saveCachedDatasets(uid:string,rid:string,automatic=false){const s=uid+":"+rid,e=epoch;return serial(async()=>{
 assertScope(s,e);if(!onlineManager.isOnline())throw Error("Connect to refresh offline copies.");
 const d=await read(s),datasets:Dataset[]=[];
 if(automatic&&d.autoSave!==true)return d;
 for(const [key,field,name] of projection){
  const q=queryClient.getQueryCache().find({queryKey:["bm",uid,rid,key],exact:true});
  if(!q||q.state.status!=="success"||!q.state.dataUpdatedAt||q.state.isInvalidated)continue;
  if(d.datasets.some(old=>old.name===name&&old.savedAt>=q.state.dataUpdatedAt))continue;
  const source=q.state.data as Record<string,unknown>|undefined;
  const rows=source?.[field];if(!Array.isArray(rows))continue;
  const entries=rows.slice(0,MAX_ROWS).map((raw:unknown)=>{
   const x=raw&&typeof raw==="object"?raw as Record<string,unknown>:{};
   const label=clean(x.title??x.name??x.kind??x.type,120)||name+" entry";
   // Never store raw structured JSON, storage URLs, tokens, proof images or access-control state.
   const detail=field==="loveNotes"?clean(x.body,350):clean(x.created_at??x.updated_at??x.description,160);
   return {label,detail};
  });
  datasets.push({name,savedAt:q.state.dataUpdatedAt,rows:entries,total:rows.length});
 }
 if(!datasets.length){if(automatic||d.datasets.length)return d;throw Error("Open a supported screen first so its data is loaded.");}
 const merged=new Map(d.datasets.map(x=>[x.name,x]));for(const item of datasets)merged.set(item.name,item);d.datasets=[...merged.values()];await write(d,e);return d;
 });}
export function enqueueDisplayMode(uid:string,rid:string,base:DisplayMode,desired:DisplayMode){const s=uid+":"+rid,e=epoch;return serial(async()=>{
 assertScope(s,e);if(!isMode(base)||!isMode(desired))throw Error("Invalid display mode.");
 const d=await read(s);const old=d.queue.find(m=>m.kind==="display-mode");
 if(old?.status==="conflict")throw Error("Resolve the existing display-mode conflict first.");
 d.queue=d.queue.filter(m=>m.kind!=="display-mode");
 const original=old?.kind==="display-mode"?old.base:base;
 if(d.queue.length>=20)throw Error("Offline queue is full.");
 if(original!==desired)d.queue.push({id:old?.id??randomUUID(),kind:"display-mode",base:original,desired,status:"pending",createdAt:Date.now()});
 await write(d,e);return d;
 });}
export function enqueueFavourite(uid:string,rid:string,promptId:string,desired:boolean){const s=uid+":"+rid,e=epoch;return serial(async()=>{assertScope(s,e);if(!promptId||promptId.length>100)throw Error("Invalid prompt ID.");const d=await read(s);d.queue=d.queue.filter(m=>m.kind!=="favourite"||m.promptId!==promptId);if(d.queue.length>=20)throw Error("Offline queue is full.");d.queue.push({id:randomUUID(),kind:"favourite",promptId,desired,status:"pending",createdAt:Date.now()});await write(d,e);return d;});}
export function setOnlineFavourite(uid:string,rid:string,promptId:string,desired:boolean):Promise<string[]>{
 if(Platform.OS==="web")return setPrivateFavourite(rid,promptId,desired);
 const s=uid+":"+rid,e=epoch;return serial(async()=>{
  assertScope(s,e);const d=await read(s);assertScope(s,e);
  const result=await setPrivateFavourite(rid,promptId,desired);assertScope(s,e);
  const next=d.queue.filter(m=>m.kind!=="favourite"||m.promptId!==promptId);
  if(next.length!==d.queue.length){d.queue=next;await write(d,e);}
  return result;
 });
}
// Read acknowledgements are idempotent and cannot authorize or complete an underlying task.
export function enqueueNotificationReads(uid:string,rid:string,ids:readonly string[]){
 const s=uid+":"+rid,e=epoch;
 return serial(async()=>{
  assertScope(s,e);
  const unique=[...new Set(ids)];
  if(!unique.length||!unique.every(notificationIdValid))throw Error("Invalid notification selection.");
  const d=await read(s);assertScope(s,e);
  const existing=new Set(d.queue.filter(m=>m.kind==="notification-read").map(m=>m.kind==="notification-read"?m.notificationId:""));
  const added=unique.filter(id=>!existing.has(id));
  if(d.queue.length+added.length>20)throw Error("Offline queue is full. Synchronize or discard changes first.");
  for(const notificationId of added)d.queue.push({id:randomUUID(),kind:"notification-read",notificationId,status:"pending",createdAt:Date.now()});
  if(added.length)await write(d,e);
  return d;
 });
}
/** Record-specific text only, not cached authorization or an automatically replayed mutation. */
export function saveRecordDraft(uid:string,rid:string,draft:Omit<RecordTextDraft,"savedAt">){
 const s=uid+":"+rid,e=epoch;
 return serial(async()=>{
  assertScope(s,e);
  const next={...draft,savedAt:Date.now()};
  if(!validRecordDraft(next))throw Error("Invalid or oversized draft.");
  const d=await read(s);assertScope(s,e);
  const old=d.drafts??[];
  const retained=old.filter(x=>x.kind!==next.kind||x.recordId!==next.recordId);
  if(retained.length>=20)throw Error("Keep at most 20 saved record drafts. Review or discard one first.");
  d.drafts=[...retained,next];await write(d,e);return next;
 });
}
export function discardRecordDraft(uid:string,rid:string,kind:RecordTextDraft["kind"],recordId:string,expectedSavedAt?:number){
 const s=uid+":"+rid,e=epoch;
 return serial(async()=>{
  assertScope(s,e);const d=await read(s);assertScope(s,e);
  const old=d.drafts??[];
  d.drafts=old.filter(x=>x.kind!==kind||x.recordId!==recordId||(expectedSavedAt!==undefined&&x.savedAt!==expectedSavedAt));
  if(d.drafts.length!==old.length)await write(d,e);
 });
}
/** User explicitly chooses to reapply a conflicted own preference against a fresh server value. */
export function retryDisplayConflict(uid:string,rid:string,id:string,reviewed:DisplayMode){
 const s=uid+":"+rid,e=epoch;
 return serial(async()=>{
  assertScope(s,e);if(!onlineManager.isOnline()||!isMode(reviewed))throw Error("Reconnect and review the current setting.");
  const d=await read(s);assertScope(s,e);
  const m=d.queue.find(x=>x.id===id);
  if(!m||m.kind!=="display-mode"||m.status!=="conflict")throw Error("This conflict changed. Refresh and review again.");
  const user=await supabase.auth.getUser();assertScope(s,e);
  if(user.error||user.data.user?.id!==uid)throw Error("Verify your account online first.");
  const context=await supabase.rpc("bm_relationship_context");assertScope(s,e);
  const value=context.data as unknown;const member=Array.isArray(value)?value[0]:value;
  if(context.error||!member||typeof member!=="object"||(member as {relationship_id?:string}).relationship_id!==rid)throw Error("Verify your relationship online first.");
  const current=await supabase.from("bm_profiles").select("ui_mode").eq("user_id",uid).maybeSingle();assertScope(s,e);
  if(current.error||!current.data||current.data.ui_mode!==reviewed)throw Error("The server setting changed. Refresh and review the latest value.");
  if(reviewed===m.desired)d.queue=d.queue.filter(x=>x.id!==id);
  else{m.base=reviewed;m.status="pending";}
  await write(d,e);return d;
 });
}
export function discardOfflineMutation(uid:string,rid:string,id:string){const s=uid+":"+rid,e=epoch;return serial(async()=>{assertScope(s,e);const d=await read(s);d.queue=d.queue.filter(m=>m.id!==id);await write(d,e);return d;});}
export function syncOfflineMutations(uid:string,rid:string,automatic=false){const s=uid+":"+rid,e=epoch;return serial(async()=>{
 assertScope(s,e);if(!onlineManager.isOnline())throw Error("Reconnect before synchronizing.");
 const d=await read(s);assertScope(s,e);
 if(automatic&&d.autoSync===false)return d;
 if(!d.queue.some(m=>m.status==="pending"))return d;
 const user=await supabase.auth.getUser();assertScope(s,e);if(user.error||user.data.user?.id!==uid)throw Error("Verify your account online first.");
 const context=await supabase.rpc("bm_relationship_context");assertScope(s,e);
 const c=context.data as unknown;const member=Array.isArray(c)?c[0]:c;
 if(context.error||!member||typeof member!=="object"||(member as {relationship_id?:string}).relationship_id!==rid)throw Error("Verify your active relationship online first.");
 const pendingCount=()=>d.queue.filter(item=>item.status==="pending").length;
 const initialPending=pendingCount();
 let inboxChanged=false;
 const refreshInbox=()=>{if(inboxChanged&&scope===s&&epoch===e)void invalidateCoalesced(q=>q.queryKey[0]==="bm"&&q.queryKey[1]===uid&&q.queryKey[2]===rid&&["notifications","unread"].includes(String(q.queryKey[3]))).catch(()=>undefined);};
 try {
  for(const m of [...d.queue]){
   if(m.status!=="pending")continue;
   if(m.kind==="favourite"){await setPrivateFavourite(rid,m.promptId,m.desired);assertScope(s,e);d.queue=d.queue.filter(x=>x.id!==m.id);continue;}
   if(m.kind==="notification-read"){
    const result=await supabase.rpc("bm_mark_notification_read",{notification_id:m.notificationId});
    assertScope(s,e);
    if(result.error){
     if(result.error.code==="42501"||result.error.code==="P0002"){m.status="conflict";continue;}
     throw Error("Could not synchronize the notification acknowledgement.");
    }
    inboxChanged=true;d.queue=d.queue.filter(x=>x.id!==m.id);continue;
   }
   const current=await supabase.from("bm_profiles").select("ui_mode").eq("user_id",uid).maybeSingle();assertScope(s,e);
   if(current.error||!current.data)throw Error("Could not read the server preference.");
   if(current.data.ui_mode===m.desired){d.queue=d.queue.filter(x=>x.id!==m.id);continue;}
   if(current.data.ui_mode!==m.base){m.status="conflict";continue;}
   const result=await supabase.from("bm_profiles").update({ui_mode:m.desired}).eq("user_id",uid).eq("ui_mode",m.base).select("user_id");assertScope(s,e);
   if(result.error)throw Error("Could not synchronize the display mode.");
   if(!result.data?.length){m.status="conflict";continue;}
   d.queue=d.queue.filter(x=>x.id!==m.id);
  }
 } catch(error) {
  // Keep acknowledged changes and conflicts out of the next replay.
  // Only a fully completed batch advances lastSync.
  assertScope(s,e);
  if(pendingCount()<initialPending)await write(d,e);
  refreshInbox();throw error;
 }
 d.lastSync=Date.now();await write(d,e);refreshInbox();return d;
 });}
