import React, { useRef, useState } from "react";
import { randomUUID } from "expo-crypto";
import { TextDraftControls } from "./text-draft";
import { clearTextDraft } from "~/lib/bm/text-draft";
import { useData } from "~/lib/bm/data";
import { assertResult, supabase } from "~/lib/bm/client";
import { markDirty } from "~/lib/bm/records";
import { BasicFields, EditorShell, useEditor } from "./editor-parts";
import {Action,Hint} from "./ui";
import {onlineManager} from "@tanstack/react-query";
import {RecordDraftControls} from "./record-draft-controls";
import {discardRecordDraft} from "~/lib/bm/offline-database";

/** Love note editor (bm_notes); only the author may edit. */
export function NoteEditor() {
  const { id, a, uid, one, begin, finish } = useEditor("note");
  // Already read by the /editor dispatcher before this form mounts.
  const d = useData("records");
  const item = d.loveNotes.find((x) => x.id === id);
  const baseline=useRef(item?.updated_at??null);
  const [title, setTitle] = useState(item?.title || "");
  const [description, setDescription] = useState(item?.body || "");
  const allowed = !item || item.author_id === uid;
  const newId=useRef(randomUUID());
  async function save() {
    if(!d.ready||!onlineManager.isOnline())throw new Error("Keep a local draft and reconnect before sending this note.");
    const { relationship, uid: author, editId, clean } = begin(allowed, !!item, title);
    if (!description.trim()) throw new Error("A blank love note? Write something.");
    const value = { title: clean, body: description.trim() };
    if(editId){
      if(!baseline.current)throw new Error("Reopen this note before saving.");
      const row=assertResult(await supabase.from("bm_notes").update(value).eq("id",editId).eq("relationship_id",relationship.relationship_id).eq("author_id",author).eq("updated_at",baseline.current).select().maybeSingle());
      if(!row){
        const current=assertResult(await supabase.from("bm_notes").select("title,body,updated_at").eq("id",editId).eq("relationship_id",relationship.relationship_id).eq("author_id",author).maybeSingle());
        if(!current||current.title!==value.title||current.body!==value.body)throw new Error("This note changed elsewhere. Your draft is still here; copy it before reopening the latest version.");
        baseline.current=current.updated_at;
      }else baseline.current=row.updated_at;
    }
    else {
      const intended={...value,id:newId.current,relationship_id:relationship.relationship_id,author_id:author};
      const result=await supabase.from("bm_notes").insert(intended).select().single();
      if(result.error?.code==="23505"){
        const existing=assertResult(await supabase.from("bm_notes").select("*").eq("id",intended.id).eq("relationship_id",intended.relationship_id).eq("author_id",author).maybeSingle());
        if(!existing||existing.title!==value.title||existing.body!==value.body)throw new Error("This note may already have saved. Reopen it before changing the text.");
      }else assertResult(result);
      await clearTextDraft("note",author,relationship.relationship_id).catch(()=>undefined);
    }
    if(editId)await discardRecordDraft(author,relationship.relationship_id,"note",editId).catch(()=>undefined);
    markDirty("bm_notes");
    await finish("");
  }
  return (
    <EditorShell
      one={one}
      allowed={allowed}
      editing={!!item}
      subtitle="Something sweet, something filthy, or a reminder to buy milk."
      denied="Only whoever wrote this note can edit it."
      action={a}
      onSave={save}
      saveDisabled={!d.ready}
    >
      {!d.ready&&<><Hint>Compose locally while saved notes are unavailable. Keep your draft before leaving. Sending is disabled until the private records load.</Hint><Action secondary label="Retry connection" onPress={()=>void d.retry()}/></>}
      <BasicFields
        title={title}
        onTitle={setTitle}
        description={description}
        onDescription={setDescription}
        descriptionLabel="Your note"
      />
      {id&&item&&allowed&&baseline.current&&<RecordDraftControls kind="note" recordId={id} baseline={baseline.current} title={title} detail={description} disabled={a.busy} onRestore={draft=>{setTitle(draft.title);setDescription(draft.detail);}}/>}
      {!id&&<TextDraftControls kind="note" title={title} detail={description} disabled={a.busy} onRestore={draft=>{setTitle(draft.title);setDescription(draft.detail);}}/>}
    </EditorShell>
  );
}
