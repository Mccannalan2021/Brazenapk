import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Action, Choice, ErrorBox, Field, Hint, Loading, Text, useAction } from "./ui";
import { PhotoField, usePhotoUpload } from "./alert-photo";
import LucideIcon from "~/lib/icons/LucideIcon";
import { assertResult, supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { dataKey } from "~/lib/bm/query";
import { useInvalidate } from "~/lib/bm/data";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { type Photo, validPhotoPath } from "~/lib/bm/photos";
import type { Tables } from "~/lib/bm-database";

/** "What Is It?" (contract B5): exactly these four. */
export const ENTRY_TYPES = ["Reflection", "Emotional Check In", "Desire", "Journal Response"];
const FLOWS = [
  { key: "spotting", label: "Spotting" },
  { key: "light", label: "Light" },
  { key: "medium", label: "Medium" },
  { key: "heavy", label: "Heavy" },
];
const SYMPTOMS = [
  { key: "cramps", label: "Cramps" },
  { key: "back_pain", label: "Back Pain" },
  { key: "headache", label: "Headache" },
  { key: "bloating", label: "Bloating" },
  { key: "tender_breasts", label: "Tender Breasts" },
  { key: "fatigue", label: "Fatigue" },
  { key: "mood_swings", label: "Mood Swings" },
  { key: "cravings", label: "Cravings" },
  { key: "acne", label: "Acne" },
  { key: "nausea", label: "Nausea" },
];
const MUCUS = [
  { key: "dry", label: "Dry" },
  { key: "sticky", label: "Sticky" },
  { key: "creamy", label: "Creamy" },
  { key: "egg_white", label: "Egg-white" },
];
const SIGNS = [
  { key: "mittelschmerz", label: "Mittelschmerz" },
  { key: "libido_up", label: "Libido Up" },
  { key: "tender_breasts", label: "Tender Breasts" },
  { key: "spotting", label: "Spotting" },
];
export const CYCLE_LABELS: Record<string, string> = Object.fromEntries(
  [...FLOWS, ...SYMPTOMS, ...MUCUS, ...SIGNS].map((x) => [x.key, x.label]),
);
const DETAILS: { key: "positions" | "toys" | "acts" | "orgasm" | "liked" | "disliked"; label: string }[] =
  [
    { key: "positions", label: "Positions" },
    { key: "toys", label: "Toys used" },
    { key: "acts", label: "Acts & experiences" },
    { key: "orgasm", label: "Orgasm notes" },
    { key: "liked", label: "Things I liked" },
    { key: "disliked", label: "Things I didn’t like" },
  ];
const SCALE = ["Not shared", ...Array.from({ length: 10 }, (_, i) => String(i + 1))];
const PAIN = ["Not shared", ...Array.from({ length: 11 }, (_, i) => String(i))];

/** Wrap chips where several can be on at once (symptoms, signs). */
function MultiChips({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: string; label: string }[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <View className="gap-2">
      <Text className="text-h6">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {options.map((o) => {
          const on = value.includes(o.key);
          return (
            <Pressable
              key={o.key}
              accessibilityRole="checkbox"
              accessibilityLabel={label + ": " + o.label}
              accessibilityState={{ checked: on }}
              onPress={() => onChange(on ? value.filter((v) => v !== o.key) : [...value, o.key])}
              className={
                "h-10 flex-row items-center gap-1.5 rounded-full border px-4 web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
                (on ? "border-primary bg-primary" : "border-border bg-card")
              }
            >
              {on && <LucideIcon name="Check" className="h-3.5 w-3.5 text-primary-foreground" />}
              <Text className={"text-h6 " + (on ? "text-primary-foreground" : "text-foreground")}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Single choice from keyed options, with "Not shared". */
function KeyChoice({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: string; label: string }[];
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  return (
    <Choice
      label={label}
      choices={["none", ...options.map((o) => o.key)]}
      value={value ?? "none"}
      onChange={(v) => onChange(v === "none" ? null : v)}
      display={(v) => (v === "none" ? "Not shared" : (options.find((o) => o.key === v)?.label ?? v))}
    />
  );
}

/**
 * Switched couples' Add Entry (contract B5): What Is It?, today in a few words, the existing
 * fields, her period as a multi-select and her ovulation details — one bm_diary_save, one record
 * that Family Planning reads too. Saving the same day again edits it.
 */
export function DiaryEntryV2({ date, onSaved }: { date: string; onSaved: (m: string) => void }) {
  const bm = useBM();
  const uid = bm.session?.user.id ?? "";
  const rid = bm.relationship?.relationship_id ?? "";
  const q = useQuery({
    queryKey: dataKey(uid, rid, "diaryDay:" + date),
    enabled: !!uid && !!rid,
    staleTime: 0,
    queryFn: async () => {
      const [day, cycle] = await Promise.all([
        supabase.from("bm_diary_days").select("*").eq("relationship_id", rid).eq("author_id", uid).eq("day", date).maybeSingle(),
        supabase.from("bm_cycle_days").select("*").eq("relationship_id", rid).eq("subject_id", uid).eq("day", date).maybeSingle(),
      ]);
      return { day: assertResult(day), cycle: assertResult(cycle) };
    },
  });
  if (!q.data)
    return (
      <Loading
        error={q.error ? (q.error as Error).message : ""}
        onRetry={async () => {
          await q.refetch();
        }}
        rows={2}
      />
    );
  return <Fields date={date} day={q.data.day} cycle={q.data.cycle} onSaved={onSaved} />;
}

function Fields({
  date,
  day,
  cycle,
  onSaved,
}: {
  date: string;
  day: Tables<"bm_diary_days"> | null;
  cycle: Tables<"bm_cycle_days"> | null;
  onSaved: (m: string) => void;
}) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const a = useAction();
  const upload = usePhotoUpload();
  const rid = bm.relationship?.relationship_id ?? "";
  const me = bm.session?.user.id ?? "";
  const husband = bm.relationship?.role === "husband";
  const partner = husband ? wifeTitle(bm.relationship) : husbandTitle(bm.relationship);
  const [type, setType] = useState(day?.entry_type ?? "");
  const [notes, setNotes] = useState(day?.notes ?? "");
  const [stress, setStress] = useState<number | null>(day?.stress ?? null);
  const [loved, setLoved] = useState<number | null>(day?.loved ?? null);
  const [details, setDetails] = useState({
    positions: day?.positions ?? "",
    toys: day?.toys ?? "",
    acts: day?.acts ?? "",
    orgasm: day?.orgasm ?? "",
    liked: day?.liked ?? "",
    disliked: day?.disliked ?? "",
  });
  const [more, setMore] = useState(() => DETAILS.some((f) => !!details[f.key].trim()));
  const [savedPhoto, setSavedPhoto] = useState(day?.photo ?? "");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [flow, setFlow] = useState<string | null>(cycle?.flow ?? null);
  const [symptoms, setSymptoms] = useState<string[]>(cycle?.symptoms ?? []);
  const [pain, setPain] = useState<number | null>(cycle?.pain ?? null);
  const [mucus, setMucus] = useState<string | null>(cycle?.mucus ?? null);
  const [temp, setTemp] = useState(cycle?.temperature != null ? String(cycle.temperature) : "");
  const [test, setTest] = useState<string | null>(cycle?.ovulation_test ?? null);
  const [signs, setSigns] = useState<string[]>(cycle?.signs ?? []);
  // The optional ovulation-test photo (contract B5), kept on her cycle record as `test_photo`.
  const [savedTestPhoto, setSavedTestPhoto] = useState(cycle?.test_photo ?? "");
  const [testPhoto, setTestPhoto] = useState<Photo | null>(null);
  const shownTestPhoto = validPhotoPath(savedTestPhoto, rid) ? savedTestPhoto : null;
  const shownPhoto = validPhotoPath(savedPhoto, rid) ? savedPhoto : null;
  async function save() {
    if (!rid || !me) throw new Error("Sign in to your relationship again.");
    if (!type) throw new Error("Pick what it is first.");
    let path = shownPhoto ?? "";
    let photoFailed = false;
    if (photo) {
      const r = await upload(rid, me, photo);
      if (r.path) path = r.path;
      else photoFailed = true;
    }
    let testPath: string | null = shownTestPhoto;
    if (testPhoto && !husband) {
      const r = await upload(rid, me, testPhoto);
      if (r.path) testPath = r.path;
      else photoFailed = true;
    }
    const t = temp.trim().replace(",", ".");
    if (t && !Number.isFinite(Number(t))) throw new Error("Write the temperature as a number.");
    const fields = { entry_type: type, notes: notes.trim(), stress, loved, photo: path, ...details };
    // Hers only: the cycle details land in the one record Family Planning reads.
    const cycleChanges = husband
      ? null
      : {
          flow,
          symptoms,
          pain,
          mucus,
          temperature: t ? Number(t) : null,
          ovulation_test: test,
          test_photo: testPath,
          signs,
        };
    const r = await supabase.rpc("bm_diary_save", {
      day: date,
      fields,
      cycle: cycleChanges ?? undefined,
    });
    if (r.error) throw new Error(r.error.message);
    await invalidate("records", "activity");
    onSaved(
      photoFailed
        ? "Saved — but the photo didn’t upload. Edit your entry to try it again."
        : day
          ? "Your day is updated."
          : "Your day is on the page.",
    );
  }
  return (
    <>
      <Choice label="What Is It?" choices={ENTRY_TYPES} value={type} onChange={setType} />
      <Field
        label="Today in a few words"
        placeholder="A little memory, a feeling, a conversation…"
        value={notes}
        onChange={setNotes}
        multiline
        maxLength={1000}
      />
      <Choice
        label="My stress · 1 calm, 10 frazzled"
        choices={SCALE}
        value={stress === null ? "Not shared" : String(stress)}
        onChange={(v) => setStress(v === "Not shared" ? null : Number(v))}
      />
      <Choice
        label="How loved I felt · 1 not at all, 10 adored"
        choices={SCALE}
        value={loved === null ? "Not shared" : String(loved)}
        onChange={(v) => setLoved(v === "Not shared" ? null : Number(v))}
      />
      {!husband && (
        <View className="gap-4 rounded-2xl border border-border bg-card p-4">
          <View className="flex-row items-center gap-2">
            <LucideIcon name="Droplet" className="h-4 w-4 text-tertiary" />
            <Text className="text-h5">My period</Text>
          </View>
          <KeyChoice label="Flow" options={FLOWS} value={flow} onChange={setFlow} />
          <MultiChips label="Symptoms" options={SYMPTOMS} value={symptoms} onChange={setSymptoms} />
          <Choice
            label="Pain · 0 none, 10 worst"
            choices={PAIN}
            value={pain === null ? "Not shared" : String(pain)}
            onChange={(v) => setPain(v === "Not shared" ? null : Number(v))}
          />
        </View>
      )}
      {!husband && (
        <View className="gap-4 rounded-2xl border border-border bg-card p-4">
          <View className="flex-row items-center gap-2">
            <LucideIcon name="Egg" className="h-4 w-4 text-tertiary" />
            <Text className="text-h5">Ovulation</Text>
          </View>
          <KeyChoice label="Cervical mucus" options={MUCUS} value={mucus} onChange={setMucus} />
          <Field
            label="Basal temperature (°C) · optional"
            value={temp}
            onChange={(v) => setTemp(v.replace(/[^0-9.,]/g, "").slice(0, 5))}
            keyboard="numeric"
            maxLength={5}
            placeholder="36.6"
          />
          <KeyChoice
            label="Ovulation test"
            options={[
              { key: "positive", label: "Positive" },
              { key: "negative", label: "Negative" },
            ]}
            value={test}
            onChange={setTest}
          />
          <PhotoField
            saved={shownTestPhoto}
            photo={testPhoto}
            onPhoto={setTestPhoto}
            onRemoveSaved={() => setSavedTestPhoto("")}
            disabled={a.busy}
            label="Add a photo of the test"
          />
          <MultiChips label="Signs" options={SIGNS} value={signs} onChange={setSigns} />
        </View>
      )}
      <PhotoField
        saved={shownPhoto}
        photo={photo}
        onPhoto={setPhoto}
        onRemoveSaved={() => setSavedPhoto("")}
        disabled={a.busy}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: more }}
        accessibilityLabel={more ? "Hide the intimate details" : "Add the intimate details"}
        onPress={() => setMore((x) => !x)}
        className="flex-row items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
      >
        <LucideIcon name="Flame" className="h-4 w-4 text-tertiary" />
        <View className="flex-1">
          <Text className="text-h6">Behind closed doors</Text>
          <Text className="text-caption text-muted-foreground">
            Positions, toys, what you liked and didn’t
          </Text>
        </View>
        <LucideIcon name={more ? "ChevronUp" : "ChevronDown"} className="h-4 w-4 text-muted-foreground" />
      </Pressable>
      {more &&
        DETAILS.map((f) => (
          <Field
            key={f.key}
            label={f.label}
            value={details[f.key]}
            onChange={(v) => setDetails({ ...details, [f.key]: v })}
            multiline
            maxLength={1000}
          />
        ))}
      <Hint>{"All optional except what it is, all shared with " + partner + "."}</Hint>
      <ErrorBox message={a.error} />
      <Action
        label={a.busy ? "Saving…" : day ? "Save my changes" : "Save my day"}
        icon="Heart"
        disabled={a.busy}
        onPress={() => void a.run(save)}
      />
    </>
  );
}
