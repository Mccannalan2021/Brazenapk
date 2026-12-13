import {Platform} from "react-native";
import {File,Paths} from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import {AESEncryptionKey,AESSealedData,aesEncryptAsync,aesDecryptAsync} from "expo-crypto";
import {validPrompt,validSequence,type LivePrompt,type LiveSequence} from "./live-play-prompts";
import type {StudioDraft} from "./live-play-draft";

export type OfflineStudio = {draft:StudioDraft|null;prompts:LivePrompt[];sequences:LiveSequence[];favourites:string[]};
type Header={scope:string;slot:0|1;key:string};
const metadataKey="bm.studio.vault.v1";
const limit=1_000_000;
const options={keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
const slotFile=(slot:0|1)=>new File(Paths.document,"bm-studio-vault-v1-"+slot+".bin");
let serial:Promise<unknown>=Promise.resolve();
function enqueue<T>(fn:()=>Promise<T>):Promise<T>{
 const task=serial.then(fn,fn);serial=task.catch(()=>undefined);return task;
}
async function requireNative(){
 if(Platform.OS==="web"||!(await SecureStore.isAvailableAsync()))throw new Error("Encrypted offline storage requires a supported Android or iOS device.");
}
async function readHeader():Promise<Header|null>{
 const raw=await SecureStore.getItemAsync(metadataKey,options);
 if(!raw)return null;
 const h=JSON.parse(raw) as Header;
 if(typeof h.scope!=="string"||![0,1].includes(h.slot)||typeof h.key!=="string")throw new Error("Offline vault metadata is invalid.");
 return h;
}
function validDraft(d:StudioDraft|null):boolean{
 return d===null||!!d&&Array.isArray(d.steps)&&d.steps.length>0&&d.steps.length<=100&&d.steps.every(validPrompt)&&typeof d.name==="string"&&d.name.length<=60&&typeof d.solo==="boolean"&&typeof d.confirmEach==="boolean"&&typeof d.vibrate==="boolean"&&typeof d.duckMusic==="boolean"&&Number.isFinite(d.volume)&&d.volume>=0&&d.volume<=100&&Number.isFinite(d.voiceVolume)&&d.voiceVolume>=0&&d.voiceVolume<=100&&typeof d.narratorDefault==="string"&&d.narratorDefault.length<=100&&["Eco","Adaptive","Turbo"].includes(d.performanceMode);
}
function validVault(v:OfflineStudio):boolean{
 return !!v&&validDraft(v.draft)&&Array.isArray(v.prompts)&&v.prompts.length<=100&&v.prompts.every(validPrompt)&&Array.isArray(v.sequences)&&v.sequences.length<=20&&v.sequences.every(validSequence)&&Array.isArray(v.favourites)&&v.favourites.length<=400&&v.favourites.every(x=>typeof x==="string"&&x.length<=100);
}
export function saveOfflineStudio(scope:string,value:OfflineStudio){
 return enqueue(async()=>{
  await requireNative();
  if(!scope||!validVault(value))throw new Error("Complete the timeline and check library data before saving.");
  const plain=new TextEncoder().encode(JSON.stringify({scope,value}));
  if(plain.length>limit)throw new Error("Offline copy exceeds the encrypted storage limit.");
  const old=await readHeader();
  const slot:0|1=old?.slot===0?1:0;
  const key=await AESEncryptionKey.generate();
  const sealed=await aesEncryptAsync(plain,key);
  const bytes=await sealed.combined();
  const file=slotFile(slot);
  file.create({overwrite:true});file.write(bytes);
  const header:Header={scope,slot,key:await key.encoded("hex")};
  // Commit the new key/slot last; an interrupted write keeps the previous copy readable.
  await SecureStore.setItemAsync(metadataKey,JSON.stringify(header),options);
  const previous=slotFile(slot===0?1:0);if(previous.exists)previous.delete();
 });
}
export function loadOfflineStudio(scope:string):Promise<OfflineStudio|null>{
 return enqueue(async()=>{
  await requireNative();
  const h=await readHeader();if(!h||h.scope!==scope)return null;
  const file=slotFile(h.slot);if(!file.exists||file.size>limit+128)throw new Error("Encrypted offline copy is unavailable.");
  const key=await AESEncryptionKey.import(h.key,"hex");
  const sealed=AESSealedData.fromCombined(await file.bytes());
  const result=await aesDecryptAsync(sealed,key);
  if(typeof result==="string")throw new Error("Unexpected decrypted data format.");
  const decoded=JSON.parse(new TextDecoder().decode(new Uint8Array(result))) as {scope:string;value:OfflineStudio};
  if(decoded.scope!==scope||!validVault(decoded.value))throw new Error("Offline copy could not be validated.");
  return decoded.value;
 });
}
export function eraseOfflineStudio(scope:string){
 return enqueue(async()=>{
  if(Platform.OS==="web"||!await SecureStore.isAvailableAsync())return;
  const h=await readHeader();if(!h||h.scope!==scope)return;
  await SecureStore.deleteItemAsync(metadataKey,options);
  for(const slot of [0,1] as const){const f=slotFile(slot);if(f.exists)f.delete();}
 });
}
