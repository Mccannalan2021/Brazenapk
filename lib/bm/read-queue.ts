import { useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { authStorage } from "./storage";
import { supabase } from "./client";
import { queryClient, dataKey } from "./query";
import { appInFront } from "./poll";

type Scope={uid:string;rid:string};
type Entry={id:string;at:number};
type State={scope:Scope|null;entries:Entry[];ready:boolean;working:boolean;error:string};
const key="brazen.read-queue.v1";
const TTL=24*60*60_000, MAX=25;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let state:State={scope:null,entries:[],ready:false,working:false,error:""};
const listeners=new Set<()=>void>();
let generation=0;
let serial:Promise<unknown>=Promise.resolve();
const scopeMatches=(a:Scope|null,b:Scope|null)=>a?.uid===b?.uid&&a?.rid===b?.rid;
function set(patch:Partial<State>){state={...state,...patch};listeners.forEach(fn=>fn());}
function subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};}
const get=()=>state;
export function useReadQueue(){return useSyncExternalStore(subscribe,get,get);}
function job<T>(fn:()=>Promise<T>):Promise<T>{const p=serial.then(fn);serial=p.catch(()=>undefined);return p;}
async function persist(scope:Scope,entries:Entry[]){
  if(Platform.OS==="web")return; // never persist private IDs in localStorage
  if(!entries.length)await authStorage.removeItem(key);
  else await authStorage.setItem(key,JSON.stringify({scope,entries}));
}
function clean(entries:unknown):Entry[]{
  if(!Array.isArray(entries))return [];
  const now=Date.now(),seen=new Set<string>();
  return entries.filter((e):e is Entry=>{
    if(!e||typeof e.id!=="string"||!uuid.test(e.id)||typeof e.at!=="number"||!Number.isFinite(e.at)||e.at>now||now-e.at>TTL||seen.has(e.id))return false;
    seen.add(e.id);return true;
  }).slice(0,MAX);
}
export function changeReadQueueScope(scope:Scope|null){
  if(scopeMatches(scope,state.scope)&&state.ready)return;
  const ticket=++generation;
  set({scope,entries:[],ready:false,working:false,error:""});
  void job(async()=>{
    if(ticket!==generation)return;
    try{
      let entries:Entry[]=[];
      if(Platform.OS!=="web"){
        const raw=await authStorage.getItem(key);
        const parsed=JSON.parse(raw??"null");
        if(ticket!==generation)return;
        if(scope&&parsed&&scopeMatches(parsed.scope,scope))entries=clean(parsed.entries);
        if(scope)await persist(scope,entries);else await authStorage.removeItem(key);
      }
      if(ticket===generation)set({entries,ready:true});
    }catch{if(ticket===generation)set({ready:true,error:"Offline read storage unavailable. Try again while connected."});}
  });
}
export async function queueRead(scope:Scope,ids:string[]){
  const ticket=generation;
  await job(async()=>{
    if(ticket!==generation||!scopeMatches(scope,state.scope)||!state.ready)throw new Error("Account is not ready. Try again.");
    const entries=clean([...state.entries,...ids.filter(id=>uuid.test(id)).map(id=>({id,at:Date.now()}))]);
    const requested=[...new Set(ids.filter(id=>uuid.test(id)))];
    if(requested.some(id=>!entries.some(e=>e.id===id)))throw new Error("Read queue is full. Sync pending items first.");
    await persist(scope,entries);
    if(ticket!==generation)throw new Error("Account changed.");
    set({entries,error:""});
  });
  void flushReadQueue();
}
export async function discardReadQueue(scope:Scope){
  const ticket=generation;
  await job(async()=>{
    if(ticket!==generation||!scopeMatches(scope,state.scope)||state.working)return;
    await persist(scope,[]);
    if(ticket===generation)set({entries:[],error:""});
  });
}
export async function flushReadQueue(){
  const scope=state.scope,ticket=generation;
  if(!scope||!state.ready||state.working||!state.entries.length||!appInFront())return;
  set({working:true,error:""});
  try{
    for(const entry of [...state.entries]){
      if(ticket!==generation||!appInFront())break;
      if(Date.now()-entry.at>TTL)continue;
      const session=await supabase.auth.getSession();
      if(ticket!==generation||session.error||session.data.session?.user.id!==scope.uid)break;
      const r=await supabase.rpc("bm_mark_notification_read",{notification_id:entry.id});
      if(ticket!==generation)break;
      if(r.error)throw new Error("Read acknowledgements are waiting for a connection or permission check.");
      await job(async()=>{
        if(ticket!==generation)return;
        const entries=state.entries.filter(e=>e.id!==entry.id);
        await persist(scope,entries);
        if(ticket===generation)set({entries});
      });
    }
    if(ticket===generation){
      await job(async()=>{if(ticket!==generation)return;const entries=clean(state.entries);await persist(scope,entries);if(ticket===generation)set({entries});});
      // Never claim the RPC changed a row: its return is void. Refresh authoritative state.
      void queryClient.invalidateQueries({queryKey:dataKey(scope.uid,scope.rid,"notifications")});
      void queryClient.invalidateQueries({queryKey:dataKey(scope.uid,scope.rid,"unread")});
    }
  }catch{if(ticket===generation)set({error:"Pending read acknowledgements could not sync. Retry when connected."});}
  finally{if(ticket===generation)set({working:false});}
}
