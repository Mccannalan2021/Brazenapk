import React from "react";
import { useLocalSearchParams } from "expo-router";
import { Loading, Page } from "./ui";
import { type SetName, useData } from "~/lib/bm/data";
import { EDITOR_KINDS, type EditorKind } from "./editor-parts";
import { useBM } from "~/lib/bm/provider";
import { HabitEditor } from "./editor-habit";
import { RewardEditor } from "./editor-reward";
import { PenanceEditor } from "./editor-penance";
import { NoteEditor } from "./editor-note";

/** Where each kind's rows come from (house settings and love notes are in the records). */
const KIND_SET: Record<EditorKind, SetName> = {
  habit: "tasks",
  reward: "rewards",
  punishment: "penance",
  note: "records",
};

/**
 * /editor?kind=habit|reward|punishment|note&id=… — unknown kinds fall back to a Good Girl task.
 * The form only mounts once the item and the house settings have arrived, so an edit never
 * starts from blank fields.
 */
export function EditorScreen() {
  const bm=useBM();
  return <ScopedEditor key={JSON.stringify([bm.session?.user.id,bm.relationship?.relationship_id])}/>;
}
function ScopedEditor() {
  const params = useLocalSearchParams<{ kind: string; id?: string }>();
  const kind: EditorKind = EDITOR_KINDS.includes(params.kind as EditorKind)
    ? (params.kind as EditorKind)
    : "habit";
  const d = useData(KIND_SET[kind], "records");
  // New notes need no existing row to compose. The private gate still requires a verified relationship.
  if (kind === "note" && !params.id) return <NoteEditor key="new"/>;
  if (!d.ready)
    return (
      <Page>
        <Loading error={d.error} onRetry={d.retry} />
      </Page>
    );
  if (kind === "reward") return <RewardEditor key={params.id??"new"}/>;
  if (kind === "punishment") return <PenanceEditor key={params.id??"new"}/>;
  if (kind === "note") return <NoteEditor key={params.id??"new"}/>;
  return <HabitEditor key={params.id??"new"}/>;
}
