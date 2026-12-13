import {File,Paths} from "expo-file-system";
import {randomUUID} from "expo-crypto";
import {Platform} from "react-native";
import {supabase} from "./client";
import {validNarrationUrl} from "./narration-contract";
import type {LivePrompt} from "./live-play-prompts";
const LIMIT=2*1024*1024;
export type GeneratedNarration={uri:string;name:string;text:string;voiceId:string};
export function deleteNarrationClip(uri:string){
 try{const name=uri.slice(uri.lastIndexOf("/")+1);if(!/^bm-narration-v1-[a-f0-9-]+\.mp3$/i.test(name))return;const file=new File(Paths.cache,name);if(file.uri===uri&&file.exists)file.delete();}catch{/* temporary app cache, best effort */}
}
/** Call only from the explicit per-prompt generation confirmation, never a timer or retry effect. */
export async function prepareNarrationClip(rid:string,uid:string,p:LivePrompt):Promise<GeneratedNarration>{
 const text=p.text.trim();
 if(Platform.OS==="web"||text.length<10||text.length>250||["silent","male","female"].includes(p.narrator))throw Error("Choose a saved character voice and a short prompt.");
 const user=await supabase.auth.getUser();
 if(user.error||user.data.user?.id!==uid)throw Error("Voice account changed.");
 const {data,error}=await supabase.functions.invoke("preview-character-voice",{body:{relationshipId:rid,voiceId:p.narrator,previewText:text}});
 const backend=process.env.EXPO_PUBLIC_SUPABASE_URL??"";
 if(error||typeof data?.url!=="string"||!validNarrationUrl(data.url,backend,rid,uid))throw Error("Private narration unavailable.");
 const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),20000);
 let file:File|undefined;
 try{
  const response=await fetch(data.url,{signal:controller.signal,redirect:"error"});
  const size=Number(response.headers.get("content-length")??0);
  if(!response.ok||size>LIMIT||!/^audio\/(mpeg|mp3)(;|$)/i.test(response.headers.get("content-type")??""))throw Error("Invalid narration response.");
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(!bytes.length||bytes.length>LIMIT)throw Error("Narration audio too large.");
  const current=await supabase.auth.getUser();
  if(current.error||current.data.user?.id!==uid)throw Error("Voice account changed.");
  file=new File(Paths.cache,"bm-narration-v1-"+randomUUID()+".mp3");file.create();file.write(bytes);
  return {uri:file.uri,name:"Generated character voice",text,voiceId:p.narrator};
 }catch(e){if(file)deleteNarrationClip(file.uri);throw e;}finally{clearTimeout(timeout);}
}
