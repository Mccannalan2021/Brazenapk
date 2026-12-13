import React, { useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  Action,
  Card,
  Choice,
  ErrorBox,
  Field,
  Heading,
  Hint,
  KIND_LABEL,
  Meta,
  Page,
  SmallButton,
  useAction,
} from "./ui";
import { IdeaLibrary, type Idea, type IdeaKind } from "./ideas";
import { useBM, memberName } from "~/lib/bm/provider";
import { wifeTitle } from "~/lib/bm/titles";
import type { HouseSettings } from "~/lib/bm/house";
import { R, RoutePath } from "~/lib/bm/routes";
import { useInvalidate, type SetName } from "~/lib/bm/data";

export type EditorKind = "habit" | "reward" | "punishment" | "note";
export const EDITOR_KINDS: EditorKind[] = ["habit", "reward", "punishment", "note"];

export function localParts(iso?: string) {
  const date = iso ? new Date(iso) : new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()),
    time: pad(date.getHours()) + ":" + pad(date.getMinutes()),
  };
}
const pad2 = (n: number) => String(n).padStart(2, "0");
export const dayFromToday = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localParts(d.toISOString()).date;
};
/** New items default to tonight at 9 PM (tomorrow if that's already passed). */
export function defaultParts() {
  const late = new Date().getHours() >= 21;
  return { date: dayFromToday(late ? 1 : 0), time: "21:00" };
}
export const TIMES = ["09:00", "12:00", "18:00", "21:00", "23:00"];
export const timeLabel = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  const hour = h % 12 || 12;
  return hour + (m ? ":" + pad2(m) : "") + (h < 12 ? " AM" : " PM");
};
export const REMINDERS = ["", "15", "60", "1440"];
export const reminderLabel = (v: string) =>
  v === ""
    ? "No reminder"
    : v === "1440"
      ? "A day before"
      : Number(v) >= 60 && Number(v) % 60 === 0
        ? Number(v) / 60 + (Number(v) === 60 ? " hour" : " hours") + " before"
        : v + " min before";

/** Where each kind's list lives, for after a save. */
const AFTER_SAVE: Record<EditorKind, RoutePath> = {
  habit: R.habits,
  reward: R.rewards,
  punishment: R.punishments,
  note: R.notes,
};

export function wholeNumber(value: string, label: string, max = 1000000) {
  if (!/^\d+$/.test(value) || Number(value) > max)
    throw new Error(label + " must be a whole number from 0 to " + max + ".");
  return Number(value);
}

/** Validates the date/time fields and returns the due moment as an ISO string. */
export function parseDue(date: string, time: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new Error("Use YYYY-MM-DD for the date and HH:MM for time.");
  const parsed = new Date(date + "T" + time + ":00");
  if (!Number.isFinite(parsed.getTime()) || localParts(parsed.toISOString()).date !== date)
    throw new Error("Enter a valid calendar date.");
  return parsed.toISOString();
}

/** Shared state and context every editor needs. */
export function useEditor(kind: EditorKind) {
  const params = useLocalSearchParams<{ kind: string; id?: string; prefill?: string }>();
  const bm = useBM();
  const a = useAction();
  const invalidate=useInvalidate();
  // From the library (contract B8): fields to open a new item with; nothing saves until Save.
  const prefill = useMemo(() => {
    if (params.id || !params.prefill) return {} as Record<string, unknown>;
    try {
      return JSON.parse(params.prefill) as Record<string, unknown>;
    } catch {
      return {} as Record<string, unknown>;
    }
  }, [params.id, params.prefill]);
  // A new row's id once inserted, so a retry after a failed extras save updates it, never duplicates.
  const created = useRef<string | null>(null);
  const uid = bm.session?.user.id;
  const wife = bm.relationship?.members.find((m) => m.role === "wife");
  const one = KIND_LABEL[kind].one;

  /** The checks every save starts with; returns what the write needs. */
  function begin(allowed: boolean, exists: boolean, title: string) {
    if (!allowed || !bm.relationship || !uid)
      throw new Error("Nice try. You don’t have permission to edit this.");
    if (params.id && !exists) throw new Error("This one’s gone. Someone got to it first.");
    const editId = params.id || created.current;
    const clean = title.trim();
    if (!clean) throw new Error("Give this " + one + " a name. Something memorable.");
    return { relationship: bm.relationship, uid, editId, clean };
  }

  /**
   * Remembers a new row for retries, saves any extras and returns to the list at once; the list
   * re-reads in the background (waiting for it made saving feel slow).
   */
  async function finish(savedId: string, extras?: () => Promise<void>) {
    if (savedId && !params.id) created.current = savedId;
    if (extras) await extras();
    const affected: Record<EditorKind,SetName[]> = {
      habit:["tasks","needs","records","activity","notifications","unread"],
      reward:["rewards","rewardStatus","records","needs","activity","notifications","unread"],
      punishment:["penance","records","needs","activity","notifications","unread"],
      note:["records","activity","notifications","unread"],
    };
    void invalidate(...affected[kind]);
    router.replace(AFTER_SAVE[kind]);
  }

  return { id: params.id, bm, a, uid, wife, one, begin, finish, prefill };
}

/** Difficulty, reward stream and penance calibration live in the Husband's house settings note. */
export async function saveHouseExtras(
  saveHouse: (change: (h: HouseSettings) => HouseSettings) => Promise<unknown>,
  change: ((h: HouseSettings) => HouseSettings) | null,
) {
  if (!change) return;
  try {
    await saveHouse(change);
  } catch (e) {
    throw new Error(
      "Saved — but the extras didn’t stick (" +
        (e instanceof Error ? e.message : "unknown error") +
        "). Tap Save again.",
    );
  }
}

/** Heading, permission gate, error, Save and "Never mind" around an editor's fields. */
export function EditorShell({
  one,
  allowed,
  editing,
  subtitle,
  denied,
  action,
  onSave,
  saveDisabled = false,
  children,
}: {
  one: string;
  allowed: boolean;
  editing: boolean;
  subtitle: string;
  denied: string;
  action: ReturnType<typeof useAction>;
  onSave: () => Promise<void>;
  saveDisabled?: boolean;
  children: React.ReactNode;
}) {
  const a = action;
  return (
    <Page>
      <Heading
        title={allowed ? (editing ? "Edit " : "New ") + one : "Not yours to edit"}
        subtitle={!allowed ? undefined : subtitle}
      />
      {!allowed ? (
        <ErrorBox message={denied} />
      ) : (
        <>
          {children}
          <ErrorBox message={a.error} />
          <Action
            label={a.busy ? "Saving…" : "Save " + one}
            disabled={a.busy||saveDisabled}
            onPress={() => void a.run(onSave)}
          />
        </>
      )}
      <Action
        label="Never mind"
        secondary
        disabled={a.busy}
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace(R.root);
        }}
      />
    </Page>
  );
}

/** "From the library · Blindfold" on an editor opened from a library idea (contract B8). */
export function FromLibrary({
  prefill,
  note,
}: {
  prefill: Record<string, unknown>;
  /** What the idea became, when it isn't the item itself ("as her penance"). */
  note?: string;
}) {
  const source = prefill.source as { name?: unknown } | undefined;
  if (typeof source?.name !== "string" || !source.name) return null;
  return (
    <View className="flex-row flex-wrap">
      <Meta
        icon="Library"
        text={"From the library · " + source.name + (note ? " · " + note : "")}
        tone="gold"
      />
    </View>
  );
}

/** "Need ideas?" button plus the idea library sheet it opens. */
export function IdeasButton({
  kind,
  onPick,
}: {
  kind: IdeaKind;
  onPick: (idea: Idea) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SmallButton
        icon="Lightbulb"
        label="Need ideas? Browse the kink library"
        onPress={() => setOpen(true)}
      />
      <IdeaLibrary
        kind={kind}
        open={open}
        onClose={() => setOpen(false)}
        onPick={(idea) => {
          onPick(idea);
          setOpen(false);
        }}
      />
    </>
  );
}

/** The name and description fields every editor starts with. */
export function BasicFields({
  title,
  onTitle,
  description,
  onDescription,
  descriptionLabel,
}: {
  title: string;
  onTitle: (v: string) => void;
  description: string;
  onDescription: (v: string) => void;
  descriptionLabel: string;
}) {
  return (
    <>
      <Field label="Name it" value={title} onChange={onTitle} />
      <Field
        label={descriptionLabel}
        value={description}
        onChange={onDescription}
        multiline
        maxLength={10000}
      />
    </>
  );
}

/** Privacy reassurance on assignments (not love notes). */
export function PrivacyCard() {
  const bm = useBM();
  const wife = bm.relationship?.members.find((m) => m.role === "wife");
  return (
    <Card>
      <Hint>
        {"For " +
          (wife
            ? memberName(bm.relationship, wife.user_id)
            : "your " + wifeTitle(bm.relationship) + " (once she joins)") +
          "’s eyes only. Nobody outside your relationship ever sees this."}
      </Hint>
    </Card>
  );
}

/** Date/time/reminder state for scheduled kinds; new items default to 9 PM tonight. */
export function useSchedule(
  due: string | null | undefined,
  reminderMinutes: number | null | undefined,
) {
  const parts = due ? localParts(due) : defaultParts();
  const [date, setDate] = useState(parts.date);
  const [time, setTime] = useState(parts.time);
  const [reminder, setReminder] = useState(reminderMinutes != null ? String(reminderMinutes) : "");
  return { date, setDate, time, setTime, reminder, setReminder };
}

/** Quick chips plus typed fallbacks for date, time and reminder. */
export function ScheduleFields({
  label,
  schedule,
}: {
  label: string;
  schedule: ReturnType<typeof useSchedule>;
}) {
  const { date, setDate, time, setTime, reminder, setReminder } = schedule;
  return (
    <>
      <Choice
        label={label}
        choices={[dayFromToday(0), dayFromToday(1), dayFromToday(7)]}
        value={date}
        onChange={setDate}
        display={(v) =>
          v === dayFromToday(0) ? "Today" : v === dayFromToday(1) ? "Tomorrow" : "In a week"
        }
      />
      <Field
        label="Or another date"
        value={date}
        onChange={setDate}
        placeholder="YYYY-MM-DD"
        maxLength={10}
      />
      <Choice
        label="At"
        choices={TIMES.includes(time) ? TIMES : [...TIMES, time]}
        value={time}
        onChange={setTime}
        display={(v) => (/^\d{2}:\d{2}$/.test(v) ? timeLabel(v) : v)}
      />
      <Field
        label="Or an exact time (24-hour)"
        value={time}
        onChange={setTime}
        placeholder="HH:MM"
        maxLength={5}
      />
      <Choice
        label="Remind her"
        choices={REMINDERS.includes(reminder) ? REMINDERS : [...REMINDERS, reminder]}
        value={reminder}
        onChange={setReminder}
        display={reminderLabel}
      />
    </>
  );
}

/** Active / Archived, shown only when editing an existing assignment. */
export function StatusChoice({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Choice
      label="Status"
      choices={["active", "inactive"]}
      value={value}
      onChange={onChange}
      display={(v) => (v === "inactive" ? "Archived" : "Active")}
    />
  );
}

/** Subtitle shared by Good Girl tasks and penance. */
export const preciseSubtitle = (relationship: Parameters<typeof wifeTitle>[0]) =>
  "Be precise. A clever " + wifeTitle(relationship) + " finds every loophole.";
