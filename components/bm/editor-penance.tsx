import React, { useRef, useState } from "react";
import { randomUUID } from "expo-crypto";
import { mergeConfirmedRow } from "~/lib/bm/confirmed-cache";
import { useData } from "~/lib/bm/data";
import { Choice, Field, Hint } from "./ui";
import type { Idea } from "./ideas";
import { assertResult, supabase } from "~/lib/bm/client";
import { husbandTitle } from "~/lib/bm/titles";
import { type HouseSettings, useHouse } from "~/lib/bm/house";
import {
  BasicFields,
  EditorShell,
  FromLibrary,
  IdeasButton,
  parseDue,
  preciseSubtitle,
  PrivacyCard,
  saveHouseExtras,
  ScheduleFields,
  StatusChoice,
  useEditor,
  useSchedule,
  wholeNumber,
} from "./editor-parts";

/** Penance editor (bm_punishments). */
export function PenanceEditor() {
  const { id, bm, a, wife, one, begin, finish, prefill } = useEditor("punishment");
  // Already read by the /editor dispatcher before this form mounts.
  const d = useData("penance");
  const item = d.punishments.find((x) => x.id === id);
  const baseline=useRef(item?.updated_at ?? null);
  const newId=useRef(randomUUID());
  const schedule = useSchedule(item?.due_at, item?.reminder_minutes);
  const [title, setTitle] = useState(item?.title || String(prefill.title ?? ""));
  const [description, setDescription] = useState(
    item?.description || String(prefill.instructions ?? ""),
  );
  const { house, save: saveHouse } = useHouse();
  // Calibration has no columns; it lives in the Husband's house settings note.
  const savedPenance = item ? house.penances[item.id] : undefined;
  const [category, setCategory] = useState(savedPenance?.category ?? "");
  const [tier, setTier] = useState(
    savedPenance?.tier ??
      (house.penance.tiers.some((t) => t.key === prefill.tier) ? String(prefill.tier) : ""),
  );
  const [deduction, setDeduction] = useState(
    savedPenance?.deduction != null ? String(savedPenance.deduction) : "",
  );
  const [restitution, setRestitution] = useState(savedPenance?.restitution ?? "");
  const [active, setActive] = useState((item?.active ?? true) ? "active" : "inactive");
  const allowed = bm.relationship?.role === "husband";
  const pickIdea = (idea: Idea) => {
    setTitle(idea.title);
    setDescription(idea.description);
    if (idea.tier && house.penance.tiers.some((t) => t.key === idea.tier)) setTier(idea.tier);
  };
  async function save() {
    const { relationship, uid, editId, clean } = begin(allowed, !!item, title);
    const due = parseDue(schedule.date, schedule.time);
    const remind =
      schedule.reminder === "" ? null : wholeNumber(schedule.reminder, "Reminder minutes", 10080);
    const value = {
      title: clean,
      description: description.trim(),
      active: active === "active",
      assigned_to: wife?.user_id || null,
      due_at: due,
      reminder_minutes: remind,
    };
    const dock = deduction === "" ? undefined : wholeNumber(deduction, "Points to dock", 100000);
    if(editId&&!baseline.current)throw new Error("Reopen this item before saving.");
    const result=editId
      ? await supabase.from("bm_punishments").update(value).eq("id",editId).eq("relationship_id",relationship.relationship_id).eq("updated_at",baseline.current!).select().maybeSingle()
      : await supabase.from("bm_punishments").insert({id:newId.current,relationship_id:relationship.relationship_id,created_by:uid,...value}).select().single();
    let row;
    if(!editId&&result.error?.code==="23505"){
      const existing=assertResult(await supabase.from("bm_punishments").select("*").eq("id",newId.current).eq("relationship_id",relationship.relationship_id).eq("created_by",uid).maybeSingle());
      if(!existing||Object.entries(value).some(([key,expected])=>{
        const actual=(existing as Record<string,unknown>)[key];
        return key==="due_at"?Date.parse(String(actual))!==Date.parse(String(expected)):actual!==expected;
      }))throw new Error("This item may already have saved with different details. Reopen it before retrying.");
      row=existing;
    }else row=assertResult(result);
    if(!row)throw new Error("This item changed elsewhere. Your draft is still here; reopen the latest version before saving.");
    baseline.current=row.updated_at;
    const savedId = row.id;
    mergeConfirmedRow(uid,relationship.relationship_id,"penance","punishments",row);

    const penance: HouseSettings["penances"][string] = {
      ...(category ? { category } : {}),
      ...(tier ? { tier } : {}),
      ...(dock !== undefined ? { deduction: dock } : {}),
      ...(restitution ? { restitution } : {}),
    };
    await finish(savedId, () =>
      saveHouseExtras(
        saveHouse,
        savedId && JSON.stringify(penance) !== JSON.stringify(savedPenance ?? {})
          ? (h) => ({ ...h, penances: { ...h.penances, [savedId]: penance } })
          : null,
      ),
    );
  }
  return (
    <EditorShell
      one={one}
      allowed={allowed}
      editing={!!item}
      subtitle={preciseSubtitle(bm.relationship)}
      denied={"Only your " + husbandTitle(bm.relationship) + " sets penance."}
      action={a}
      onSave={save}
    >
      <FromLibrary prefill={prefill} />
      <IdeasButton kind="punishment" onPick={pickIdea} />
      <BasicFields
        title={title}
        onTitle={setTitle}
        description={description}
        onDescription={setDescription}
        descriptionLabel="Her instructions (leave nothing to the imagination)"
      />
      <PrivacyCard />
      <ScheduleFields label="Due" schedule={schedule} />
      <Choice
        label="Category"
        choices={["", ...house.penance.categories]}
        value={category}
        onChange={setCategory}
        display={(v) => v || "None"}
      />
      <Choice
        label="Tier"
        choices={["", ...house.penance.tiers.map((t) => t.key)]}
        value={tier}
        onChange={(v) => {
          setTier(v);
          const t = house.penance.tiers.find((x) => x.key === v);
          setDeduction(t ? String(t.deduction) : "");
        }}
        display={(v) => {
          const t = house.penance.tiers.find((x) => x.key === v);
          return t ? t.label + " · −" + t.deduction : "None";
        }}
      />
      <Field
        label="Points to dock (optional)"
        value={deduction}
        onChange={setDeduction}
        keyboard="numeric"
        maxLength={6}
        placeholder="Leave blank for none"
      />
      <Choice
        label="Restitution"
        choices={["", ...house.penance.restitution]}
        value={restitution}
        onChange={setRestitution}
        display={(v) => v || "None"}
      />
      {!!item && <StatusChoice value={active} onChange={setActive} />}
      <Hint>
        Naughty, not harmful. Keep penance consensual, safe, and within limits you’ve both agreed
        on. She can add a photo, video or note when she pays it, and you review it. Docking points
        is a separate tap on her penance card. Either of you can tap out by leaving the
        relationship.
      </Hint>
    </EditorShell>
  );
}
