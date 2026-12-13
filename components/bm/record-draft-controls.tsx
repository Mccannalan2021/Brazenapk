import React,{useEffect,useRef} from "react";
import {Platform,View} from "react-native";
import {useBM} from "~/lib/bm/provider";
import {readOfflineDatabase,saveRecordDraft,discardRecordDraft,type RecordTextDraft} from "~/lib/bm/offline-database";
import {ErrorBox,Hint,SmallButton,useAction} from "./ui";
export function RecordDraftControls(props:{kind:RecordTextDraft["kind"];recordId:string;baseline:string;title:string;detail:string;disabled?:boolean;onRestore:(draft:RecordTextDraft)=>void}){
 const bm=useBM(),uid=bm.session?.user.id,rid=bm.relationship?.relationship_id;
 if(!uid||!rid||Platform.OS==="web")return null;
 return <ScopedRecordDraft key={JSON.stringify([uid,rid,props.kind,props.recordId,props.baseline])} {...props} uid={uid} rid={rid}/>;
}
function ScopedRecordDraft({kind,recordId,baseline,title,detail,disabled,onRestore,uid,rid}:{kind:RecordTextDraft["kind"];recordId:string;baseline:string;title:string;detail:string;disabled?:boolean;onRestore:(draft:RecordTextDraft)=>void}&{uid:string;rid:string}){
 const a=useAction();const revision=useRef({title,detail,disabled});
 const alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const initial=useRef({title,detail});
 revision.current={title,detail,disabled};
 return <View className="gap-2 rounded-xl border border-border p-3">
  <Hint>Keep this item's text encrypted on this device. A draft never sends automatically. Restore requires the original saved revision; review all other fields before saving online.</Hint>
  <View className="flex-row flex-wrap gap-2">
   <SmallButton icon="Save" label="Keep edited text" disabled={disabled||a.busy||(!title.trim()&&!detail.trim())} onPress={()=>void a.run(async()=>{await saveRecordDraft(uid,rid,{kind,recordId,baseline,title,detail});a.setMessage("Edited text kept locally.");})}/>
   <SmallButton icon="ArchiveRestore" label="Restore saved text" disabled={disabled||a.busy} onPress={()=>void a.run(async()=>{
    if(revision.current.title!==initial.current.title||revision.current.detail!==initial.current.detail)throw Error("Keep or copy your current edits before restoring. Reopen the original item.");
    const db=await readOfflineDatabase(uid,rid);const draft=db.drafts?.find(x=>x.kind===kind&&x.recordId===recordId);
    if(!alive.current)return;
    if(revision.current.disabled)throw Error("The form is busy. Restore after saving finishes.");
    if(!draft){a.setMessage("No saved draft.");return;}
    if(draft.baseline!==baseline)throw Error("The original item changed. Review or copy your saved text in Synchronization Centre, then edit the latest item.");
    if(revision.current.title!==initial.current.title||revision.current.detail!==initial.current.detail)throw Error("Your form changed while restoring. Try again.");
    onRestore(draft);a.setMessage("Saved text restored. Review before sending.");
   })}/>
   <SmallButton icon="Trash2" label="Discard stored text" disabled={disabled||a.busy} onPress={()=>void a.run(async()=>{await discardRecordDraft(uid,rid,kind,recordId);a.setMessage("Stored text discarded.");})}/>
  </View>
  {!!a.message&&<Hint>{a.message}</Hint>}<ErrorBox message={a.error}/>
 </View>;
}
