import React, { useRef, useState } from "react";
import { randomUUID } from "expo-crypto";
import { useData } from "~/lib/bm/data";
import {matchesSavedFields} from "~/lib/bm/editor-conflict";
import { Choice, Field, Hint, Text, Toggle } from "./ui";
import { View } from "react-native";
import { TextDraftControls } from "./text-draft";
import {RecordDraftControls} from "./record-draft-controls";
import {discardRecordDraft} from "~/lib/bm/offline-database";
import {onlineManager} from "@tanstack/react-query";
import { clearTextDraft } from "~/lib/bm/text-draft";
import { TIERS, tierLabel } from "~/lib/bm/demands";
import type { Idea } from "./ideas";
import { assertResult, supabase } from "~/lib/bm/client";
import { husbandTitle } from "~/lib/bm/titles";
import { DIFFICULTIES, type Difficulty, suggestedPoints, useHouse } from "~/lib/bm/house";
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

/**
 * Good Girl demand editor (bm_habits), and the little-task editor: a task is the same row with no
 * penance (`isDemand`). New tasks open with prefill `{task: true}` from the Tasks tab.
 */
export function HabitEditor() {
  const { id, bm, a, wife, one, begin, finish, prefill } = useEditor("habit");
  const pf = (k: string) => (typeof prefill[k] === "string" ? (prefill[k] as string) : "");
  // Already read by the /editor dispatcher before this form mounts.
  const d = useData("tasks");
  const item = d.habits.find((x) => x.id === id);
  const baseline=useRef(item?.updated_at??null);
  const task = item ? !item.penance_title : prefill.task === true;
  const newId=useRef(randomUUID());
  const schedule = useSchedule(item?.due_at, item?.reminder_minutes);
  const [title, setTitle] = useState(item?.title || pf("title"));
  const [description, setDescription] = useState(item?.description || pf("description"));
  const [frequency, setFrequency] = useState(item?.frequency || pf("frequency") || "once");
  const [interval, setInterval] = useState(String(item?.interval_days || 2));
  const { house, save: saveHouse } = useHouse();
  // Difficulty has no column; it lives in the Husband's house settings note.
  const savedDifficulty = item ? house.tasks[item.id]?.difficulty : undefined;
  const [difficulty, setDifficulty] = useState<string>(savedDifficulty ?? "");
  const [points, setPoints] = useState(
    String(item?.points ?? (typeof prefill.points === "number" ? prefill.points : house.economy.basePoints)),
  );
  const [rewardType, setRewardType] = useState<"points" | "tokens" | "none">(
    item?.points === 0 || (!item && prefill.points === 0) ? "none"
      : (item?.reward_currency ?? prefill.reward_currency) === "tokens" ? "tokens" : "points",
  );
  const [active, setActive] = useState((item?.active ?? true) ? "active" : "inactive");
  const allowed = bm.relationship?.role === "husband";
  // Every demand carries its penance and an optional deadline (contract B3).
  const [penanceTitle, setPenanceTitle] = useState(item?.penance_title ?? pf("penance_title"));
  const [penanceText, setPenanceText] = useState(
    item?.penance_instructions ?? pf("penance_instructions"),
  );
  const [tier, setTier] = useState(item?.penance_tier ?? (pf("tier") || "light"));
  const [deadline, setDeadline] = useState(item?.deadline_enabled ?? true);
  // The library idea a new demand is made from (contract B8), from a prefill or a picked idea.
  const [libraryId, setLibraryId] = useState(pf("library_entry_id"));
  const [picked, setPicked] = useState(false);
  const pickIdea = (idea: Idea) => {
    setTitle(idea.title);
    setDescription(idea.description);
    if (idea.points != null) {
      setPoints(String(idea.points));
      setRewardType(idea.points === 0 ? "none" : idea.reward_currency === "tokens" ? "tokens" : "points");
    }
    if (idea.repeat) setFrequency(idea.repeat);
    // A picked idea replaces any library link (and its chip) the editor opened with.
    setLibraryId(idea.library_entry_id ?? "");
    setPicked(true);
  };
  async function save() {
    if(!d.ready||!onlineManager.isOnline())throw Error("Keep a local text draft and reconnect before saving.");
    const { relationship, uid, editId, clean } = begin(allowed, !!item, title);
    const due = parseDue(schedule.date, schedule.time);
    const remind =
      schedule.reminder === "" ? null : wholeNumber(schedule.reminder, "Reminder minutes", 10080);
    const intervalDays =
      frequency === "custom" ? wholeNumber(interval, "Repeat interval", 365) : null;
    if (intervalDays === 0) throw new Error("Repeat interval must be at least one day.");
    const value = {
      title: clean,
      description: description.trim(),
      active: active === "active",
      assigned_to: wife?.user_id || null,
      due_at: due,
      frequency,
      interval_days: intervalDays,
      points: rewardType === "none" ? 0 : wholeNumber(points, rewardType === "tokens" ? "Pet Tokens" : "Points"),
      reward_currency: rewardType === "tokens" ? "tokens" : "points",
      reminder_minutes: remind,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      penance_title: task ? null : penanceTitle.trim() || null,
      penance_instructions: task ? "" : penanceText.trim(),
      penance_tier: !task && penanceTitle.trim() ? tier : null,
      deadline_enabled: deadline,
      ...(!id && libraryId ? { library_entry_id: libraryId } : {}),
    };
    if (!task && !penanceTitle.trim())
      throw new Error("Every demand needs its penance — name what she serves if she doesn’t.");
    if(editId&&!baseline.current)throw new Error("Reopen this task before saving.");
    const result=editId
      ? await supabase.from("bm_habits").update(value).eq("id",editId).eq("relationship_id",relationship.relationship_id).eq("updated_at",baseline.current!).select().maybeSingle()
      : await supabase.from("bm_habits").insert({id:newId.current,relationship_id:relationship.relationship_id,created_by:uid,...value}).select().single();
    let row;
    if(!editId&&result.error?.code==="23505"){
      const existing=assertResult(await supabase.from("bm_habits").select("*").eq("id",newId.current).eq("relationship_id",relationship.relationship_id).eq("created_by",uid).maybeSingle());
      if(!existing||!matchesSavedFields(existing,value))throw new Error("This task may already have saved with different details. Reopen it before retrying.");
      row=existing;
    }else row=assertResult(result);
    if(!row&&editId){
      const current=assertResult(await supabase.from("bm_habits").select("*").eq("id",editId).eq("relationship_id",relationship.relationship_id).maybeSingle());
      if(current&&matchesSavedFields(current,value))row=current;
    }
    if(!row)throw new Error("This task changed elsewhere. Your draft is still here; reopen the latest version before saving.");
    baseline.current=row.updated_at;
    const savedId = row.id;
    if(!id && task) await clearTextDraft("task",uid,relationship.relationship_id).catch(()=>undefined);
    await finish(savedId, () =>
      saveHouseExtras(
        saveHouse,
        savedId && difficulty && difficulty !== savedDifficulty
          ? (h) => ({
              ...h,
              tasks: { ...h.tasks, [savedId]: { difficulty: difficulty as Difficulty } },
            })
          : null,
      ),
    );
    if(id&&task)await discardRecordDraft(uid,relationship.relationship_id,"task",id).catch(()=>undefined);
  }
  return (
    <EditorShell
      one={task ? "task" : one}
      allowed={allowed}
      editing={!!item}
      subtitle={task ? "Choose whether it earns Points, Pet Tokens, or no reward." : preciseSubtitle(bm.relationship)}
      denied={"Only your " + husbandTitle(bm.relationship) + (task ? " sets tasks." : " sets Good Girl tasks.")}
      action={a}
      onSave={save}
      saveDisabled={!d.ready}
    >
      {!task && (
        <FromLibrary
          prefill={picked ? {} : prefill}
          note={!pf("title") && pf("penance_title") ? "as her penance" : undefined}
        />
      )}
      <IdeasButton kind="habit" onPick={pickIdea} />
      <BasicFields
        title={title}
        onTitle={setTitle}
        description={description}
        onDescription={setDescription}
        descriptionLabel={task ? "What she does (keep it cute)" : "Her instructions (leave nothing to the imagination)"}
      />
      {id&&item&&task&&allowed&&baseline.current&&<RecordDraftControls kind="task" recordId={id} baseline={baseline.current} title={title} detail={description} disabled={a.busy} onRestore={draft=>{setTitle(draft.title);setDescription(draft.detail);}}/>}
      {!id&&task&&<TextDraftControls kind="task" title={title} detail={description} disabled={a.busy} onRestore={draft=>{setTitle(draft.title);setDescription(draft.detail);}}/>}
      <PrivacyCard />
      <ScheduleFields label="Starts" schedule={schedule} />
      <Choice
        label="Frequency"
        choices={["once", "daily", "weekdays", "weekends", "weekly", "custom"]}
        value={frequency}
        onChange={setFrequency}
      />
      {frequency === "custom" && (
        <Field
          label="Repeat every (days)"
          value={interval}
          onChange={setInterval}
          keyboard="numeric"
          maxLength={3}
        />
      )}
      <Choice
        label="Difficulty"
        choices={DIFFICULTIES.map((d) => d.key)}
        value={difficulty}
        onChange={(v) => {
          setDifficulty(v);
          // A suggestion only: he can still type any value below.
          if (rewardType === "points") setPoints(String(suggestedPoints(house, v as Difficulty)));
        }}
        display={(v) =>
          (DIFFICULTIES.find((d) => d.key === v)?.label ?? v) +
          (rewardType === "points" ? " · " + suggestedPoints(house, v as Difficulty) + " Points" : "")
        }
      />
      <Choice
        label="Reward type"
        choices={["points", "tokens", "none"]}
        value={rewardType}
        display={(v) => v === "tokens" ? "Pet Tokens" : v === "none" ? "No reward" : "Points"}
        onChange={(v) => {
          if (v === "points" || v === "tokens" || v === "none") setRewardType(v);
        }}
      />
      <Hint>Points are for point-priced rewards. Pet Tokens are a separate balance for pet care and token-priced rewards.</Hint>
      {rewardType !== "none" && (
        <Field
          label={rewardType === "tokens" ? "Pet Tokens she earns" : "Points she earns"}
          value={points}
          onChange={setPoints}
          keyboard="numeric"
          maxLength={7}
        />
      )}
      <Hint>
        Each approved repeat pays only the selected reward once. No reward pays nothing.
        Submitted and completed occurrences keep their original reward when you change a task.
      </Hint>
      <View className="flex-row items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <View className="flex-1 gap-0.5">
          <Text className="text-h6">Deadline</Text>
          <Text className="text-caption text-muted-foreground">
            {deadline
              ? "Expires at midnight each day it’s due, with a countdown on the day. Not done by then = overdue."
              : "No timer, no midnight — never overdue."}
          </Text>
        </View>
        <Toggle value={deadline} onPress={() => setDeadline(!deadline)} label="Deadline" />
      </View>
      {task ? (
        <Hint>
          A task has no penance and can have either reward type or none. Want a penance
          attached? Set it as a Good Girl demand instead.
        </Hint>
      ) : (
        <>
          <Field
            label="Her penance if she doesn’t"
            value={penanceTitle}
            onChange={setPenanceTitle}
            maxLength={160}
            placeholder="Twenty lines before bed"
          />
          <Field
            label="Penance instructions · optional"
            value={penanceText}
            onChange={setPenanceText}
            multiline
            maxLength={2000}
            placeholder="Exactly what, how and by when."
          />
          <Choice
            label="Penance tier"
            choices={TIERS.map((t) => t.key)}
            value={tier}
            onChange={setTier}
            display={tierLabel}
          />
          <Hint>
            It shows right under the demand. If she reports Not Completed and you approve, she owes
            it, and the tier’s points come off once.
          </Hint>
        </>
      )}
      {!!item && <StatusChoice value={active} onChange={setActive} />}
    </EditorShell>
  );
}
