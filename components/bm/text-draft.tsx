import React,{useEffect,useRef} from "react";
import { Platform, View } from "react-native";
import { useBM } from "~/lib/bm/provider";
import { type DraftKind, type TextDraft, readTextDraft, saveTextDraft, clearTextDraft } from "~/lib/bm/text-draft";
import { ErrorBox, Hint, SmallButton, useAction } from "./ui";
export function TextDraftControls({kind,title,detail,onRestore,disabled}:{kind:DraftKind;title:string;detail:string;onRestore:(draft:TextDraft)=>void;disabled?:boolean}){
  const bm=useBM();const uid=bm.session?.user.id,rid=bm.relationship?.relationship_id;
  if(!uid||!rid)return null;
  return <ScopedDraft key={JSON.stringify([uid,rid,kind])} uid={uid} rid={rid} kind={kind} title={title} detail={detail} onRestore={onRestore} disabled={disabled}/>;
}
function ScopedDraft({kind,uid,rid,title,detail,onRestore,disabled}:{kind:DraftKind;uid:string;rid:string;title:string;detail:string;onRestore:(draft:TextDraft)=>void;disabled?:boolean}){
  const a=useAction();
  const alive=useRef(true),form=useRef({title,detail,disabled});
  form.current={title,detail,disabled};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  return <View className="gap-2 rounded-2xl border border-border p-3">
    <Hint>{Platform.OS==="web"?"Draft text stays in this browser tab.":"Draft text is encrypted on this phone."} Restore only the title and text; review all other fields before sending. Nothing is shared until you save.</Hint>
    <View className="flex-row flex-wrap gap-2">
      <SmallButton icon="Save" label="Keep draft" disabled={disabled||a.busy||(!title.trim()&&!detail.trim())} onPress={()=>void a.run(async()=>{await saveTextDraft(kind,uid,rid,{title,detail});a.setMessage("Draft saved locally.");})}/>
      <SmallButton icon="ArchiveRestore" label="Restore" disabled={disabled||a.busy||!!title.trim()||!!detail.trim()} onPress={()=>void a.run(async()=>{const draft=await readTextDraft(kind,uid,rid);if(!alive.current)return;if(form.current.disabled||form.current.title.trim()||form.current.detail.trim())throw Error("Your form changed while loading the draft. Keep your edits before restoring.");if(draft){onRestore(draft);a.setMessage("Draft restored.");}else a.setMessage("No local draft.");})}/>
      <SmallButton icon="Trash2" label="Discard draft" disabled={disabled||a.busy} onPress={()=>void a.run(async()=>{await clearTextDraft(kind,uid,rid);a.setMessage("Stored draft discarded.");})}/>
    </View>
    {!!a.message&&<Hint>{a.message}</Hint>}<ErrorBox message={a.error}/>
  </View>;
}
