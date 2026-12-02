import React, { useState } from "react";
import { useData } from "~/lib/bm/data";
import { assertResult, supabase } from "~/lib/bm/client";
import { markDirty } from "~/lib/bm/records";
import { BasicFields, EditorShell, useEditor } from "./editor-parts";

/** Love note editor (bm_notes); only the author may edit. */
export function NoteEditor() {
  const { id, a, uid, one, begin, finish } = useEditor("note");
  // Already read by the /editor dispatcher before this form mounts.
  const d = useData("records");
  const item = d.loveNotes.find((x) => x.id === id);
  const [title, setTitle] = useState(item?.title || "");
  const [description, setDescription] = useState(item?.body || "");
  const allowed = !item || item.author_id === uid;
  async function save() {
    const { relationship, uid: author, editId, clean } = begin(allowed, !!item, title);
    if (!description.trim()) throw new Error("A blank love note? Write something.");
    const value = { title: clean, body: description.trim() };
    assertResult(
      editId
        ? await supabase.from("bm_notes").update(value).eq("id", editId).select().single()
        : await supabase
            .from("bm_notes")
            .insert({
              ...value,
              relationship_id: relationship.relationship_id,
              author_id: author,
            })
            .select()
            .single(),
    );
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
    >
      <BasicFields
        title={title}
        onTitle={setTitle}
        description={description}
        onDescription={setDescription}
        descriptionLabel="Your note"
      />
    </EditorShell>
  );
}
