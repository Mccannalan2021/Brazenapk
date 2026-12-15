import { taskRewardLabel } from "~/lib/bm/task-reward";
import React, { useState } from "react";
import { View } from "react-native";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Heading,
  Hint,
  Meta,
  Page,
  Section,
  Sheet,
  SmallButton,
  Text,
  formatWhen,
  useAction,
} from "./ui";
import { SubmissionView } from "./review";
import LucideIcon from "~/lib/icons/LucideIcon";
import type { Tables } from "~/lib/bm-database";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { useRefreshLibrary } from "~/lib/bm/library";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import {
  PETITION_LABEL,
  type PetitionKind,
  TIERS,
  VERDICTS,
  askPetition,
  decidePetition,
  reviewDemand,
  setFocus,
  tierLabel,
} from "~/lib/bm/demands";

type Habit = Tables<"bm_habits">;
type Occurrence = Tables<"bm_habit_occurrences">;
type Petition = Tables<"bm_petitions">;

/** The penance a demand carries, right under it (contract B3). */
export function PenanceUnder({ habit }: { habit: Habit }) {
  if (!habit.penance_title) return null;
  return (
    <View className="gap-1 rounded-2xl border border-destructive/30 bg-destructive/5 px-3 py-2.5">
      <View className="flex-row flex-wrap items-center gap-2">
        <LucideIcon name="Gavel" className="h-3.5 w-3.5 text-destructive" />
        <Text className="text-caption uppercase tracking-[1.2px] text-destructive">
          {"If not done · " + (tierLabel(habit.penance_tier) || "Penance")}
        </Text>
      </View>
      <Text className="text-h6">{habit.penance_title}</Text>
      {!!habit.penance_instructions && (
        <Text className="text-caption leading-5 text-muted-foreground" numberOfLines={3}>
          {habit.penance_instructions}
        </Text>
      )}
    </View>
  );
}

/**
 * His verdict on her answer to a demand: Approve or Deny, words optional. A Not Completed he
 * approves makes the attached penance owed (and docks its tier once); a demand set before
 * penances existed asks him to name one here.
 */
export function DemandVerdict({
  occurrence,
  habit,
}: {
  occurrence: Occurrence;
  habit: Habit;
}) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const a = useAction();
  const refreshLibrary = useRefreshLibrary();
  const her = wifeTitle(bm.relationship);
  const failed = occurrence.outcome === "not_completed";
  const [words, setWords] = useState("");
  const [title, setTitle] = useState("");
  const [tier, setTier] = useState("light");
  const [sent, setSent] = useState<"approve" | "remove" | "deny" | null>(null);
  const [remove, setRemove] = useState(false);
  const needsPenance = failed && !habit.penance_title;
  function decide(approve: boolean, deleteSeries = false) {
    if (sent || a.busy) return;
    setSent(deleteSeries ? "remove" : approve ? "approve" : "deny");
    void a.run(async () => {
      try {
        if (approve && !deleteSeries && needsPenance && !title.trim())
          throw new Error("Name the penance she serves for this one.");
        await reviewDemand({
          occurrenceId: occurrence.id,
          approve,
          feedback: words,
          penance: approve && !deleteSeries && needsPenance ? { title: title.trim(), tier } : undefined,
          remove: approve && failed && deleteSeries,
        });
      } catch (e) {
        setSent(null);
        throw e;
      }
      if (approve && failed && deleteSeries) void refreshLibrary();
      void invalidate("tasks", "penance", "balances", "ledger", "tokens", "needs", "activity", "pet", "rewardStatus");
    });
  }
  return (
    <View className="gap-3 rounded-2xl border border-primary/40 bg-secondary p-4">
      <Eyebrow>{failed ? her + " says: Not Completed" : her + " says: Done As I Was Told"}</Eyebrow>
      <SubmissionView occurrence={occurrence} title={habit.title} />
      {failed && <Hint>Choose how to handle this task. Approving normally keeps the existing process; deleting cancels all unfinished dates and saves a reusable copy in your shared library.</Hint>}
      {failed && !remove &&
        (needsPenance ? (
          <View className="gap-3">
            <Hint>
              {"This demand was set before penances. Approving makes " +
                her +
                " serve the one you name now."}
            </Hint>
            <Field label="Her penance" value={title} onChange={setTitle} maxLength={160} />
            <Choice
              label="Tier"
              choices={TIERS.map((t) => t.key)}
              value={tier}
              onChange={setTier}
              display={tierLabel}
            />
          </View>
        ) : (
          <Hint>
            {"Approve and she owes “" +
              habit.penance_title +
              "” (" +
              tierLabel(habit.penance_tier) +
              "), docked once. Deny and the demand stays owed, no penance."}
          </Hint>
        ))}
      <Field
        label={"Your words for " + her + " · optional"}
        value={words}
        onChange={setWords}
        multiline
        maxLength={2000}
        placeholder={failed ? "You know what you did…" : "Good girl, because…"}
      />
      <ErrorBox message={a.error} />
      {!remove && (
        <Action
          icon="Check"
          label={sent === "approve" ? (a.busy ? "Approving…" : "Approved") : failed ? "Approve normally" : "Approve · " + taskRewardLabel(occurrence.points, occurrence.reward_currency, "+")}
          disabled={!!sent || a.busy}
          onPress={() => decide(true)}
        />
      )}
      {failed && (
        <View className="gap-2 rounded-2xl border border-border p-3">
          <Action
            icon="Trash2"
            secondary
            label={sent === "remove" ? (a.busy ? "Saving…" : "Deleted and saved") : "Approve, delete & save to library"}
            disabled={!!sent || a.busy}
            onPress={() => setRemove(true)}
          />
          {remove && <>
            <Hint>All unfinished dates and future repeats will be removed. The task will be saved in the library and the recipient notified. Completed history and earned Points or Pet Tokens stay intact. No new penance or deduction.</Hint>
            <Action danger icon="Check" label="Confirm deletion & save" disabled={!!sent || a.busy} onPress={() => decide(true, true)} />
            <SmallButton icon="X" label="Cancel" disabled={!!sent || a.busy} onPress={() => setRemove(false)} />
          </>}
        </View>
      )}
      <Action danger icon="X" label={sent === "deny" ? (a.busy ? "Denying…" : "Denied") : "Deny"} disabled={!!sent || a.busy} onPress={() => decide(false)} />
    </View>
  );
}

/** Quick picks for "more time": the requested new deadline. */
function laterChoices(from: Date) {
  const base = Math.max(Date.now(), from.getTime());
  const tonight = new Date();
  tonight.setHours(23, 0, 0, 0);
  const tomorrow = new Date(base + 864e5);
  const out = [
    { key: "2h", label: "Two more hours", at: new Date(base + 2 * 3600e3) },
    { key: "tomorrow", label: "Same time tomorrow", at: tomorrow },
  ];
  if (tonight.getTime() > base + 30 * 60e3)
    out.splice(1, 0, { key: "tonight", label: "Until 11 PM tonight", at: tonight });
  return out;
}

export type PetitionTarget = {
  kind: PetitionKind;
  id: string;
  title: string;
  /** For more time: the current deadline. */
  due?: Date | null;
};

/** Her ask, in her words. Only he decides; mercy is begged once per penance. */
export function PetitionSheet({
  target,
  onClose,
  onDone,
}: {
  target: PetitionTarget | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const bm = useBM();
  const his = husbandTitle(bm.relationship);
  const invalidate = useInvalidate();
  const a = useAction();
  const [note, setNote] = useState("");
  const [when, setWhen] = useState("2h");
  const choices = target?.kind === "move_deadline" ? laterChoices(target.due ?? new Date()) : [];
  const heading: Record<PetitionKind, string> = {
    skip: "Beg to skip it",
    move_deadline: "Ask for more time",
    mercy: "Beg for mercy",
    reward: "Ask him for it",
  };
  return (
    <Sheet
      open={!!target}
      onClose={() => {
        if (!a.busy) onClose();
      }}
      eyebrow={target ? heading[target.kind] : ""}
      title={target?.title ?? ""}
    >
      <Hint>
        {target?.kind === "mercy"
          ? "You can beg once for this penance. Whatever " + his + " decides stands."
          : target?.kind === "reward"
            ? "You can’t afford it yet. " + his + " may gift you the rest, lower the price — or not."
            : "It goes to " + his + ". Until he answers, it’s still yours to do."}
      </Hint>
      {target?.kind === "move_deadline" && (
        <Choice
          label="Until"
          choices={choices.map((c) => c.key)}
          value={choices.some((c) => c.key === when) ? when : choices[0]?.key ?? ""}
          onChange={setWhen}
          display={(k) => {
            const c = choices.find((x) => x.key === k);
            return c ? c.label : k;
          }}
        />
      )}
      <Field
        label={"Why, in your words · optional"}
        value={note}
        onChange={setNote}
        multiline
        maxLength={600}
        placeholder={target?.kind === "mercy" ? "Please, " + his + "…" : "I’d be so grateful…"}
      />
      <ErrorBox message={a.error} />
      <Action
        icon="HandHeart"
        label={a.busy ? "Sending…" : "Send to " + his}
        disabled={a.busy}
        onPress={() =>
          void a.run(async () => {
            if (!target) return;
            const pick = choices.find((c) => c.key === when) ?? choices[0];
            await askPetition({
              kind: target.kind,
              target: target.id,
              note,
              requestedDue: target.kind === "move_deadline" ? pick?.at.toISOString() : undefined,
            });
            setNote("");
            await invalidate("petitions", "needs");
            onDone("Sent to " + his + ". Now wait for his word.");
          })
        }
      />
    </Sheet>
  );
}

const ASKED: Record<PetitionKind, string> = {
  skip: "asked to skip it",
  move_deadline: "asked for more time",
  mercy: "begged for mercy",
  reward: "asked for it",
};

/** Her pending or decided ask on a card, in his voice once he's answered. */
export function PetitionLine({ petition }: { petition: Petition }) {
  const bm = useBM();
  const his = husbandTitle(bm.relationship);
  const her = wifeTitle(bm.relationship);
  const wife = bm.relationship?.role === "wife";
  const kind = petition.kind as PetitionKind;
  const pending = petition.status === "pending";
  const verdict = VERDICTS[kind]?.find((v) => v.key === petition.verdict)?.label;
  return (
    <View className="flex-row items-start gap-2">
      <LucideIcon
        name={pending ? "Hourglass" : petition.status === "granted" ? "CircleCheck" : "CircleX"}
        className={
          "mt-0.5 h-4 w-4 " +
          (pending
            ? "text-tertiary"
            : petition.status === "granted"
              ? "text-success"
              : "text-muted-foreground")
        }
      />
      <Text className="flex-1 text-caption leading-5 text-muted-foreground">
        {pending
          ? (wife ? "You " : her + " ") +
            ASKED[kind] +
            " — awaiting " +
            (wife ? his + "’s" : "your") +
            " word."
          : his +
            ": " +
            (verdict ?? (petition.status === "granted" ? "Granted" : "Not this time")) +
            (petition.verdict_note ? " — “" + petition.verdict_note + "”" : "")}
      </Text>
    </View>
  );
}

/** His word on one of her asks. */
export function PetitionVerdict({ petition, title }: { petition: Petition; title: string }) {
  const bm = useBM();
  const her = wifeTitle(bm.relationship);
  const invalidate = useInvalidate();
  const a = useAction();
  const [note, setNote] = useState("");
  const [sent, setSent] = useState("");
  const kind = petition.kind as PetitionKind;
  return (
    <View className="gap-3 rounded-2xl border border-tertiary/40 bg-secondary p-4">
      <Eyebrow>{her + " " + PETITION_LABEL[kind]}</Eyebrow>
      <Text className="text-h6">{title}</Text>
      {!!petition.note && <Text className="text-body italic leading-6">{"“" + petition.note + "”"}</Text>}
      {!!petition.requested_due && (
        <Meta icon="Clock" text={"Until " + formatWhen(petition.requested_due)} />
      )}
      <Field
        label={"Your words for " + her + " · optional"}
        value={note}
        onChange={setNote}
        maxLength={600}
      />
      <ErrorBox message={a.error} />
      <View className="flex-row flex-wrap gap-2">
        {(VERDICTS[kind] ?? []).map((v) => (
          <SmallButton
            key={v.key}
            icon={v.icon}
            label={sent === v.key ? (a.busy ? "Sending…" : "Sent") : v.label}
            disabled={!!sent || a.busy}
            onPress={() => {
              setSent(v.key);
              void a.run(async () => {
                try {
                  await decidePetition(petition.id, v.key, note);
                } catch (e) {
                  setSent("");
                  throw e;
                }
                void invalidate(
                  "petitions",
                  "needs",
                  "tasks",
                  "penance",
                  "rewards",
                  "balances",
                  "ledger",
                  "tokens",
                );
              });
            }}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * Tonight's focus: pinned at the top of her Lair and Good Girl page. Only he sets it, and it
 * stands until he pins the next one (never "done", never cleared). Hers for him: `HerFocusPin`.
 */
export function FocusPin() {
  const bm = useBM();
  const d = useData("flow");
  const husband = bm.relationship?.role === "husband";
  const her = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  const invalidate = useInvalidate();
  const a = useAction();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState("");
  if (!d.ready) return null;
  const focus = d.flow?.focus;
  if (!focus && !husband) return null;
  if (!focus && !editing)
    return (
      <View className="flex-row">
        <SmallButton icon="Pin" label={"Set " + her + "’s focus for tonight"} onPress={() => setEditing(true)} />
      </View>
    );
  if (editing)
    return (
      <Card>
        <Eyebrow>Tonight’s focus</Eyebrow>
        <Field
          label={"What " + her + " keeps in mind tonight"}
          value={body}
          onChange={setBody}
          multiline
          maxLength={300}
          placeholder="Wear the lace. Wait for me on your knees at nine."
        />
        <ErrorBox message={a.error} />
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Action
              icon="Pin"
              label={a.busy ? "Pinning…" : "Pin it"}
              disabled={a.busy || !body.trim()}
              onPress={() =>
                void a.run(async () => {
                  await setFocus(body);
                  await invalidate("flow");
                  setEditing(false);
                  setBody("");
                })
              }
            />
          </View>
          <Action label="Cancel" secondary onPress={() => setEditing(false)} />
        </View>
      </Card>
    );
  return (
    <View className="gap-2 rounded-3xl border border-tertiary/50 bg-secondary p-4">
      <View className="flex-row items-center gap-2">
        <LucideIcon name="Pin" className="h-4 w-4 text-tertiary" />
        <Eyebrow>{husband ? "Her focus tonight" : his + "’s focus for you tonight"}</Eyebrow>
      </View>
      <Text quote="Tonight’s focus" className="text-h4 leading-7">
        {focus!.body}
      </Text>
      {husband && (
        <>
          <ErrorBox message={a.error} />
          {/* A focus is never "done" or cleared: it stands until he pins the next one. */}
          <View className="flex-row flex-wrap gap-2">
            <SmallButton
              icon="Pencil"
              label="Change it"
              disabled={a.busy}
              onPress={() => {
                setBody(focus!.body);
                setEditing(true);
              }}
            />
          </View>
        </>
      )}
    </View>
  );
}



/** The server's refusal before two-way focus ships (backend task 5022810a47), in her words. */
const focusError = (e: unknown) => {
  const m = e instanceof Error ? e.message : "";
  return /husband|only he|role/i.test(m)
    ? "Your backend doesn’t let you set his focus yet — it’s on the Backend’s list. Nothing was pinned."
    : m || "That didn’t pin. Try again.";
};

/**
 * Her focus for him tonight — the mirror of his pin for her (owner's request, 2026-10-23). She
 * sets it and changes it (it stands until she pins the next one); he reads it on his Lair. `compact` hides the "Set" button, for
 * the Lair, where the Focus circle in "In the moment" is the way in.
 */
export function HerFocusPin({ compact = false }: { compact?: boolean }) {
  const bm = useBM();
  const d = useData("flow");
  const wife = bm.relationship?.role === "wife";
  const her = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  const invalidate = useInvalidate();
  const a = useAction();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState("");
  if (!d.ready) return null;
  const focus = d.flow?.focusForHim;
  if (!focus && (!wife || compact)) return null;
  if (!focus && !editing)
    return (
      <View className="flex-row">
        <SmallButton icon="Pin" label={"Set " + his + "’s focus for tonight"} onPress={() => setEditing(true)} />
      </View>
    );
  if (editing)
    return (
      <Card>
        <Eyebrow>{his + "’s focus tonight"}</Eyebrow>
        <Field
          label={"What " + his + " keeps in mind tonight"}
          value={body}
          onChange={setBody}
          multiline
          maxLength={300}
          placeholder="Slow hands. Tell me what you want before you take it."
        />
        <ErrorBox message={a.error} />
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Action
              icon="Pin"
              label={a.busy ? "Pinning…" : "Pin it"}
              disabled={a.busy || !body.trim()}
              onPress={() =>
                void a.run(async () => {
                  try {
                    await setFocus(body);
                  } catch (e) {
                    throw new Error(focusError(e));
                  }
                  await invalidate("flow");
                  setEditing(false);
                  setBody("");
                })
              }
            />
          </View>
          <Action label="Cancel" secondary onPress={() => setEditing(false)} />
        </View>
      </Card>
    );
  return (
    <View className="gap-2 rounded-3xl border border-primary/50 bg-secondary p-4">
      <View className="flex-row items-center gap-2">
        <LucideIcon name="Pin" className="h-4 w-4 text-primary" />
        <Eyebrow>{wife ? "His focus tonight · from you" : her + "’s focus for you tonight"}</Eyebrow>
      </View>
      <Text quote={his + "’s focus"} className="text-h4 leading-7">
        {focus!.body}
      </Text>
      {wife && (
        <>
          <ErrorBox message={a.error} />
          <View className="flex-row flex-wrap gap-2">
            <SmallButton
              icon="Pencil"
              label="Change it"
              disabled={a.busy}
              onPress={() => {
                setBody(focus!.body);
                setEditing(true);
              }}
            />
          </View>
        </>
      )}
    </View>
  );
}

/** /focus — both pins on one page: his focus for her and hers for him. From the Lair's Focus circle. */
export function FocusScreen() {
  const bm = useBM();
  const wife = bm.relationship?.role === "wife";
  const her = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  return (
    <Page>
      <Heading
        title="Focus"
        subtitle={
          wife
            ? "One line each for tonight: what " + his + " pinned for you, and what you pin for him."
            : "One line each for tonight: what you pin for " + her + ", and what she pins for you."
        }
        icon="Pin"
      />
      <Section title={wife ? "For you" : "For " + her}>
        <FocusPin />
        {wife && <Hint>{"Only " + his + " sets, changes or clears this one."}</Hint>}
      </Section>
      <Section title={wife ? "For " + his : "For you"}>
        <HerFocusPin />
        {!wife && <Hint>{"Only " + her + " sets, changes or clears this one."}</Hint>}
      </Section>
    </Page>
  );
}
