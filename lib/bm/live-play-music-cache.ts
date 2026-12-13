import { File, Paths } from "expo-file-system";
import { createWorkQueue } from "./work-queue";
import { AMBIENT_BYTES, synthesizeAmbient,generatedMusic } from "./live-play-music";
const pending=new Map<string,Promise<string>>();
const runOne=createWorkQueue<string>(2);
const valid=(id:number)=>Number.isInteger(id)&&id>=0&&id<45;
const getFile=(id:number,persistent:boolean)=>new File(persistent?Paths.document:Paths.cache,"bm-ambient-v1-"+id+".wav");
const ready=(f:File)=>f.exists&&f.size===AMBIENT_BYTES;
export function ambientDownloads(){return generatedMusic.map(t=>({...t,downloaded:ready(getFile(t.id,true)),cached:ready(getFile(t.id,false)),bytes:AMBIENT_BYTES}));}
export function prepareAmbient(id:number,persistent=false):Promise<string>{
 if(!valid(id))return Promise.reject(Error("Unknown ambient track"));
 const key=id+":"+persistent,existing=pending.get(key);if(existing)return existing;
 const task=runOne(async()=>{
   const saved=getFile(id,true);if(ready(saved))return saved.uri;
   const file=getFile(id,persistent),cached=getFile(id,false);
   if(ready(file))return file.uri;
   if(file.exists)file.delete();
   if(persistent&&ready(cached)){cached.copy(file);return file.uri;}
   const bytes=await synthesizeAmbient(id,()=>new Promise<void>(resolve=>setTimeout(resolve,0)));
   file.create();file.write(bytes);
   return file.uri;
 }).finally(()=>{pending.delete(key);});
 pending.set(key,task);return task;
}
export async function removeAmbientDownload(id:number){
 if(!valid(id))throw Error("Unknown ambient track");
 await Promise.allSettled([...pending.entries()].filter(([k])=>k.startsWith(id+":")).map(([,p])=>p));
 const file=getFile(id,true);if(file.exists)file.delete();
}
