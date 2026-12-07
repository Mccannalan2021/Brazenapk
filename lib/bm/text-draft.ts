import { Platform } from "react-native";
import { authStorage } from "./storage";
export type DraftKind = "note"|"task"|"journal";
export type TextDraft={title:string;detail:string};
const kinds:DraftKind[]=["note","task","journal"];
const memory=new Map<string,string>();
const storage=Platform.OS==="web"?{
  async getItem(k:string){return memory.get(k)??null;},
  async setItem(k:string,v:string){memory.set(k,v);},
  async removeItem(k:string){memory.delete(k);}
}:authStorage;
const key=(kind:DraftKind)=>"bm-text-draft-v1-"+kind;
let chain:Promise<unknown>=Promise.resolve();
function run<T>(job:()=>Promise<T>):Promise<T>{const next=chain.then(job);chain=next.catch(()=>undefined);return next;}
function decode(raw:string|null,uid:string,rid:string):TextDraft|null{
  try{const v=JSON.parse(raw??"null");return v&&v.uid===uid&&v.rid===rid&&typeof v.title==="string"&&typeof v.detail==="string"&&v.title.length<=150&&v.detail.length<=4000?{title:v.title,detail:v.detail}:null;}catch{return null;}
}
export function readTextDraft(kind:DraftKind,uid:string,rid:string){return run(async()=>decode(await storage.getItem(key(kind)),uid,rid));}
export function saveTextDraft(kind:DraftKind,uid:string,rid:string,draft:TextDraft){return run(async()=>{
  if(!uid||!rid||draft.title.length>150||draft.detail.length>4000)throw new Error("Draft is too long to store.");
  await storage.setItem(key(kind),JSON.stringify({uid,rid,...draft}));
});}
export function clearTextDraft(kind:DraftKind,uid:string,rid:string){return run(async()=>{if(decode(await storage.getItem(key(kind)),uid,rid))await storage.removeItem(key(kind));});}
export function clearTextDrafts(){return run(async()=>{await Promise.all(kinds.map(kind=>storage.removeItem(key(kind))));});}
