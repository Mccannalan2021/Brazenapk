import type { LivePrompt } from "./live-play-prompts";
export type StudioDraft = {
 steps:LivePrompt[]; name:string; solo:boolean; confirmEach:boolean; vibrate:boolean;
 volume:number; voiceVolume:number; duckMusic:boolean; narratorDefault:string;
 performanceMode:"Eco"|"Adaptive"|"Turbo";
};
// Memory only: no private prompt content on disk, in browser storage, or in analytics.
// A scope generation prevents a stale component from restoring data after logout.
let scope="",generation=0;
let draft:StudioDraft|null=null;
const clone=(value:StudioDraft):StudioDraft=>({...value,steps:value.steps.map(p=>({...p}))});
export function setLivePlayDraftScope(uid:string,rid:string){
 const next=uid&&rid?uid+":"+rid:"";
 if(next!==scope){scope=next;generation++;draft=null;}
}
export function clearLivePlayDraftScope(){
 scope="";generation++;draft=null;
}
export function openLivePlayDraft(uid:string,rid:string){
 const key=uid&&rid?uid+":"+rid:"";
 const ticket=key&&key===scope?generation:-1;
 return {ticket,draft:ticket!==-1&&draft?clone(draft):null};
}
export function writeLivePlayDraft(ticket:number,value:StudioDraft|null){
 if(ticket===-1||ticket!==generation||!scope)return;
 draft=value&&value.steps.some(p=>p.text.trim())?clone(value):null;
}
