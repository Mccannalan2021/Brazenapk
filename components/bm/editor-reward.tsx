import React, { useRef, useState } from "react";
import { randomUUID } from "expo-crypto";
import { mergeConfirmedRow } from "~/lib/bm/confirmed-cache";
import { useData } from "~/lib/bm/data";
import { Choice, Field, Hint } from "./ui";
import type { Idea } from "./ideas";
import { assertResult, supabase } from "~/lib/bm/client";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { REWARD_STREAMS } from "~/lib/bm/house";
import {
  BasicFields,
  EditorShell,
  FromLibrary,
  IdeasButton,
  PrivacyCard,
  StatusChoice,
  useEditor,
  wholeNumber,
} from "./editor-parts";

/** Reward editor (bm_rewards). */
export function RewardEditor() {
  const { id, bm, a, wife, one, begin, finish, prefill } = useEditor("reward");
  // Already read by the /editor dispatcher before this form mounts.
  const d = useData("rewards");
  const item = d.rewards.find((x) => x.id === id);
  const baseline=useRef(item?.updated_at ?? null);
  const newId=useRef(randomUUID());
  const [title, setTitle] = useState(item?.title || String(prefill.title ?? ""));
  const [description, setDescription] = useState(
    item?.description || String(prefill.description ?? ""),
  );
  // The stream lives on the reward (pet care costs Pet Tokens, contract B12).
  const [stream, setStream] = useState<string>(item?.stream === "pet" ? "pet" : "life");
  const [points, setPoints] = useState(
    String(item?.cost ?? (typeof prefill.cost === "number" ? prefill.cost : 10)),
  );
  const [limit, setLimit] = useState(
    item?.availability_limit ? String(item.availability_limit) : "",
  );
  const [active, setActive] = useState((item?.active ?? true) ? "active" : "inactive");
  const allowed = bm.relationship?.role === "husband";
  // Pet care is paid in her Pet Tokens.
  const tokens = stream === "pet";
  const pickIdea = (idea: Idea) => {
    setTitle(idea.title);
    setDescription(idea.description);
    if (idea.points != null) setPoints(String(idea.points));
  };
  async function save() {
    const { relationship, uid, editId, clean } = begin(allowed, !!item, title);
    const value = {
      title: clean,
      description: description.trim(),
      active: active === "active",
      assigned_to: wife?.user_id || null,
      cost: wholeNumber(points, tokens ? "Pet Token cost" : "Point cost"),
      availability_limit: limit === "" ? null : wholeNumber(limit, "Availability limit"),
      stream,
      currency: stream === "pet" ? "tokens" : "points",
    };
    if (value.cost < 1)
      throw new Error(tokens ? "Set a cost of at least 1 Pet Token." : "Set a point cost of at least 1.");
    if (value.availability_limit === 0)
      throw new Error("Set an availability limit of at least 1, or leave it blank.");
    if(editId&&!baseline.current)throw new Error("Reopen this item before saving.");
    const result=editId
      ? await supabase.from("bm_rewards").update(value).eq("id",editId).eq("relationship_id",relationship.relationship_id).eq("updated_at",baseline.current!).select().maybeSingle()
      : await supabase.from("bm_rewards").insert({id:newId.current,relationship_id:relationship.relationship_id,created_by:uid,...value}).select().single();
    let row;
    if(!editId&&result.error?.code==="23505"){
      const existing=assertResult(await supabase.from("bm_rewards").select("*").eq("id",newId.current).eq("relationship_id",relationship.relationship_id).eq("created_by",uid).maybeSingle());
      if(!existing||Object.entries(value).some(([key,expected])=>{
        const actual=(existing as Record<string,unknown>)[key];
        return key==="due_at"?Date.parse(String(actual))!==Date.parse(String(expected)):actual!==expected;
      }))throw new Error("This item may already have saved with different details. Reopen it before retrying.");
      row=existing;
    }else row=assertResult(result);
    if(!row)throw new Error("This item changed elsewhere. Your draft is still here; reopen the latest version before saving.");
    baseline.current=row.updated_at;
    const savedId = row.id;
    mergeConfirmedRow(uid,relationship.relationship_id,"rewards","rewards",row);

    await finish(savedId);
  }
  return (
    <EditorShell
      one={one}
      allowed={allowed}
      editing={!!item}
      subtitle="Something worth being good for."
      denied={"Only your " + husbandTitle(bm.relationship) + " sets rewards."}
      action={a}
      onSave={save}
    >
      <FromLibrary prefill={prefill} />
      <IdeasButton kind="reward" onPick={pickIdea} />
      <BasicFields
        title={title}
        onTitle={setTitle}
        description={description}
        onDescription={setDescription}
        descriptionLabel={"What your " + wifeTitle(bm.relationship) + " gets"}
      />
      <PrivacyCard />
      <Field
        label={tokens ? "Pet Token cost" : "Point cost"}
        value={points}
        onChange={setPoints}
        keyboard="numeric"
        maxLength={7}
      />
      <Field
        label="Availability limit (optional)"
        value={limit}
        onChange={setLimit}
        keyboard="numeric"
        maxLength={7}
        placeholder="Leave blank for unlimited claims"
      />
      <Choice
        label="Kind of reward"
        choices={REWARD_STREAMS.map((r) => r.key)}
        value={stream}
        onChange={setStream}
        display={(v) => REWARD_STREAMS.find((r) => r.key === v)?.label ?? v}
      />
      <Hint>
        {tokens
          ? "Pet care is paid in Pet Tokens she earns from her locked reminders — never points."
          : (REWARD_STREAMS.find((r) => r.key === stream)?.blurb ?? "")}
      </Hint>
      {!!item && <StatusChoice value={active} onChange={setActive} />}
    </EditorShell>
  );
}
