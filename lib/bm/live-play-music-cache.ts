import { File, Paths } from "expo-file-system";
import { createWorkQueue } from "./work-queue";
import { AMBIENT_BYTES, synthesizeAmbient } from "./live-play-music";
const pending=new Map<number,Promise<string>>();
const runOne=createWorkQueue<string>(2);
export function prepareAmbient(id:number):Promise<string>{
 const existing=pending.get(id);if(existing)return existing;
 const task=runOne(async()=>{
   const file=new File(Paths.cache,"bm-ambient-v1-"+id+".wav");
   if(file.exists&&file.size===AMBIENT_BYTES)return file.uri;
   const bytes=await synthesizeAmbient(id,()=>new Promise<void>(resolve=>setTimeout(resolve,0)));
   if(file.exists)await file.delete();
   await file.create();
   await file.write(bytes);
   return file.uri;
 }).finally(()=>{pending.delete(id);});
 pending.set(id,task);return task;
}
