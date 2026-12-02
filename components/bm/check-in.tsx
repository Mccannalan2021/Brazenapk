import React, { useCallback, useEffect, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import {
  Action,
  Busy,
  Card,
  Choice,
  ErrorBox,
  Eyebrow,
  Field,
  Heading,
  Hint,
  MenuGroup,
  NavigationRow,
  Page,
  QuickTile,
  Sheet,
  Text,
  formatDate,
  useAction,
} from "./ui";
import { memberName, useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { supabase } from "~/lib/bm/client";
import { useDesire } from "~/lib/bm/desire";
import { MOODS, checkInPhoto, parseCheckIn } from "~/lib/bm/check-in";
import type { Photo } from "~/lib/bm/photos";
import { DesireGauge } from "./desire-gauge";
import { PhotoView } from "./photo";
import { PhotoField, usePhotoUpload } from "./alert-photo";
import { FreeUseCard } from "./free-use";
import LucideIcon from "~/lib/icons/LucideIcon";
import { R, to } from "~/lib/bm/routes";
/** Her period answer on Check In; the keys are the cycle record's flow values. */
const PERIOD_FLOWS = [
  { key: "spotting", label: "Spotting" },
  { key: "light", label: "Light" },
  { key: "medium", label: "Medium" },
  { key: "heavy", label: "Heavy" },
];

export function PartnerNowScreen() {
  const bm = useBM(),
    d = useDesire(),
    a = useAction();
  const rid = bm.relationship?.relationship_id ?? "";
  const husband = bm.relationship?.role === "husband";
  const [editing, setEditing] = useState(false);
  const mine = parseCheckIn(d.mine?.answers, rid),
    theirs = parseCheckIn(d.theirs?.answers, rid);
  const [draft, setDraft] = useState(mine);
  const myPhoto = checkInPhoto(d.mine?.answers, rid),
    theirPhoto = checkInPhoto(d.theirs?.answers, rid);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [dropPhoto, setDropPhoto] = useState(false);
  const upload = usePhotoUpload();
  const { reload } = d;
  // Every check-in starts blank and answers his questions (contract B5); the history keeps every
  // earlier one.
  const flow = useData("flow");
  const questions = !husband ? (flow.flow?.checkInQuestions ?? []) : [];
  const [answers, setAnswers] = useState<Record<string, string>>({});
  // Her check-in always asks about her period, saved to today's cycle record.
  const askPeriod = !husband;
  const [period, setPeriod] = useState("Not shared");
  const invalidate = useInvalidate();
  useFocusEffect(
    useCallback(() => {
      void reload();
      const interval = setInterval(() => void reload(), 30000);
      const sub = AppState.addEventListener("change", (s) => {
        if (s === "active") void reload();
      });
      return () => {
        clearInterval(interval);
        sub.remove();
      };
    }, [reload]),
  );
  useEffect(() => {
    setEditing(false);
  }, [rid, d.me]);
  const happiness = husband ? mine : theirs;
  const partnerName = d.partner ? memberName(bm.relationship, d.partner) : "Your partner";
  if (d.loading)
    return (
      <Page>
        <Busy />
      </Page>
    );
  return (
    <Page>
      <Heading
        eyebrow="Check in"
        title="Partner, right now"
        subtitle="Less guessing. More understanding."
      />
      <ErrorBox message={d.error || a.error} />
      <FreeUseCard desire={d} readOnly />
      {d.unavailable && <Hint>Check-ins are being connected. Saving is unavailable for now.</Hint>}
      <Card glow>
        {bm.relationship?.partner_joined ? (
          <>
            <View className="flex-row items-center gap-3">
              <View className="flex-1 gap-1">
                <Eyebrow>{partnerName + " feels"}</Eyebrow>
                <Text quote={!!theirs.mood && "Check in › Mood"} className="text-h2">
                  {theirs.mood || "Hasn’t said yet"}
                </Text>
                {!!theirs.updated && (
                  <Text className="text-caption text-muted-foreground">
                    {"Shared " + formatDate(theirs.updated)}
                  </Text>
                )}
              </View>
              <DesireGauge
                compact
                level={theirs.horniness}
                label={partnerName + "’s self-reported horniness"}
              />
            </View>
            <View className="gap-1 rounded-2xl bg-background/40 p-3">
              <Text className="text-caption uppercase tracking-[1.5px] text-tertiary">
                Wants right now
              </Text>
              <Text
                quote={!!theirs.wants && "Check in › Wants right now"}
                className="text-body leading-6"
              >
                {theirs.wants ||
                  "No wish shared yet — ask how " + (husband ? "she’s" : "he’s") + " feeling."}
              </Text>
            </View>
            {!!theirs.feedback && (
              <View className="gap-1 rounded-2xl bg-background/40 p-3">
                <Text className="text-caption uppercase tracking-[1.5px] text-tertiary">
                  Feedback for you
                </Text>
                <Text quote="Check in › Feedback for you" className="text-body leading-6">
                  {theirs.feedback}
                </Text>
              </View>
            )}
            {!!theirPhoto && <PhotoView path={theirPhoto} height={200} />}
            {/* His happiness is about him, so it only belongs on her view of him. */}
            {!husband && (
              <View
                accessibilityRole="progressbar"
                accessibilityLabel={partnerName + "’s self-reported happiness"}
                accessibilityValue={
                  happiness.happiness === null
                    ? { text: "Not shared" }
                    : { min: 0, max: 100, now: happiness.happiness }
                }
                className="gap-1.5"
              >
                <View className="flex-row items-center justify-between">
                  <Text className="text-h6">{partnerName + "’s happiness"}</Text>
                  <Text className="text-h6 text-secondary-foreground">
                    {happiness.happiness === null ? "Not shared" : happiness.happiness + "%"}
                  </Text>
                </View>
                <View className="h-2 overflow-hidden rounded-full bg-muted">
                  <View
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${happiness.happiness ?? 0}%` }}
                  />
                </View>
              </View>
            )}
            <Text className="text-caption text-muted-foreground leading-5">
              Self-reported feelings — a level is a feeling, not consent, and never a score.
            </Text>
          </>
        ) : (
          <Hint>Your partner’s mood and wishes will appear once you’re linked.</Hint>
        )}
      </Card>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Update my check-in"
        disabled={d.unavailable || !!d.error}
        onPress={() => {
          setDraft(parseCheckIn(undefined, rid));
          setAnswers({});
          setPeriod("Not shared");
          setPhoto(null);
          setDropPhoto(true);
          a.clear();
          setEditing(true);
        }}
        className="flex-row items-center gap-3 rounded-3xl border border-border bg-card p-4 active:opacity-80 web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring"
      >
        <View className="h-11 w-11 items-center justify-center rounded-full bg-primary">
          <LucideIcon name="HeartPulse" className="h-5 w-5 text-primary-foreground" />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="text-h5">
            {mine.mood ? "You: " + mine.mood : "How are you feeling?"}
          </Text>
          <Text className="text-caption text-muted-foreground" numberOfLines={1}>
            {(mine.horniness === null
              ? "Horniness not shared"
              : "Horniness " + mine.horniness + "/10") +
              (mine.updated ? " · shared " + formatDate(mine.updated) : " · tap to share") +
              (myPhoto ? " · with a photo" : "")}
          </Text>
        </View>
        <LucideIcon name="ChevronRight" className="h-5 w-5 text-muted-foreground" />
      </Pressable>
      <View className="flex-row flex-wrap">
        <QuickTile
          icon="Send"
          label="Notify partner"
          onPress={() => router.push(to(R.alerts, { compose: "1" }))}
        />
        <QuickTile icon="Baby" label="Get Pregnant" onPress={() => router.push(R.getPregnant)} />
        <QuickTile
          icon="Eye"
          label={husband ? "What she craves" : "What he craves"}
          onPress={() => router.push(R.partnerDesire)}
        />
      </View>
      <Sheet
        open={editing}
        onClose={() => setEditing(false)}
        eyebrow="Your check-in"
        title="How are you, really?"
      >
        <DesireGauge level={draft.horniness} label="Your draft horniness level" compact />
        <Choice
          label="My horniness"
          choices={["Not shared", ...Array.from({ length: 10 }, (_, i) => String(i + 1))]}
          value={draft.horniness === null ? "Not shared" : String(draft.horniness)}
          onChange={(v) => setDraft({ ...draft, horniness: v === "Not shared" ? null : Number(v) })}
        />
        <Choice
          label="My mood"
          choices={MOODS}
          value={draft.mood}
          onChange={(mood) => setDraft({ ...draft, mood })}
        />
        <Field
          label="What I want right now"
          value={draft.wants}
          multiline
          maxLength={600}
          onChange={(wants) => setDraft({ ...draft, wants })}
          placeholder="A cuddle, a quiet evening, a little adventure…"
        />
        <Field
          label="Feedback for my partner"
          value={draft.feedback}
          multiline
          maxLength={600}
          onChange={(feedback) => setDraft({ ...draft, feedback })}
          placeholder="Something I loved, or something I need us to change"
        />
        {askPeriod && (
          <Choice
            label="Did you have your period today?"
            choices={["Not shared", "No", ...PERIOD_FLOWS.map((f) => f.label)]}
            value={period}
            onChange={setPeriod}
          />
        )}
        {husband && (
          <Choice
            label="My happiness"
            choices={[
              "Not shared",
              "0",
              "10",
              "20",
              "30",
              "40",
              "50",
              "60",
              "70",
              "80",
              "90",
              "100",
            ]}
            value={draft.happiness === null ? "Not shared" : String(draft.happiness)}
            onChange={(v) =>
              setDraft({ ...draft, happiness: v === "Not shared" ? null : Number(v) })
            }
          />
        )}
        {questions.map((q) => (
          <Field
            key={q.id}
            label={q.question}
            value={answers[q.id] ?? ""}
            multiline
            maxLength={600}
            onChange={(v) => setAnswers({ ...answers, [q.id]: v })}
          />
        ))}
        <PhotoField
          saved={dropPhoto ? null : myPhoto}
          photo={photo}
          onPhoto={setPhoto}
          onRemoveSaved={() => setDropPhoto(true)}
          disabled={a.busy}
        />
        <Hint>Share what feels right. You can change your mind any time.</Hint>
        <ErrorBox message={a.error} />
        <Action
          label={a.busy ? "Sharing…" : "Share my check-in"}
          icon="Heart"
          disabled={a.busy || d.unavailable || !!d.error}
          onPress={() =>
            void a.run(async () => {
              if (!d.me || !rid) throw new Error("Sign in again to share a check-in.");
              // Optional photo: undefined keeps the saved one, null removes it. A failed upload
              // never stops the check-in itself.
              let photoPath: string | null | undefined = dropPhoto ? null : undefined;
              let photoFailed = false;
              if (photo) {
                const r = await upload(rid, d.me, photo);
                if (r.path) photoPath = r.path;
                else photoFailed = true;
              }
              const r = await supabase.rpc("bm_check_in_save", {
                mood: draft.mood,
                wants: draft.wants.trim(),
                feedback: draft.feedback.trim(),
                happiness: husband ? (draft.happiness ?? undefined) : undefined,
                horniness: draft.horniness ?? undefined,
                photo: photoPath ?? undefined,
                answers: questions
                  .filter((q) => !!answers[q.id]?.trim())
                  .map((q) => ({ question_id: q.id, answer: answers[q.id].trim() })),
              });
              if (r.error) throw new Error(r.error.message);
              if (askPeriod && period !== "Not shared") {
                const flow = PERIOD_FLOWS.find((f) => f.label === period)?.key ?? null;
                const p = await supabase.rpc("bm_cycle_log", {
                  day: new Date().toLocaleDateString("en-CA"),
                  changes: { flow },
                  source: "diary",
                });
                if (p.error) throw new Error("Your check-in is shared, but your period didn’t save: " + p.error.message);
              }
              void invalidate("signals");
              await reload();
              setEditing(false);
              setPhoto(null);
              setDropPhoto(false);
              a.setMessage(
                photoFailed
                  ? "Your check-in is shared — but the photo didn’t upload. Try adding it again."
                  : "Your check-in is shared.",
              );
            })
          }
        />
      </Sheet>
      {!!a.message && <Hint>{a.message}</Hint>}
      {husband && flow.ready && (
        <HerQuestions current={(flow.flow?.checkInQuestions ?? []).map((q) => q.question)} />
      )}
      <MenuGroup>
        <NavigationRow
          title={partnerName + "’s limits & safewords"}
          icon="HeartHandshake"
          onPress={() => router.push(R.partnerProfile)}
        />
        <NavigationRow
          title={partnerName + "’s body list"}
          icon="ScanHeart"
          onPress={() => router.push(R.partnerBody)}
        />
      </MenuGroup>
    </Page>
  );
}

/** His lever (contract B3): the questions her Check In asks her, up to 20. */
function HerQuestions({ current }: { current: string[] }) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const a = useAction();
  const her = memberName(
    bm.relationship,
    bm.relationship?.members.find((m) => m.role === "wife")?.user_id ?? null,
  );
  const [editing, setEditing] = useState(false);
  const [list, setList] = useState<string[]>(current);
  if (!editing)
    return (
      <Card>
        <Eyebrow>{"Your questions for " + her}</Eyebrow>
        {current.length ? (
          current.map((q, i) => (
            <Text key={i} className="text-body leading-6">
              {i + 1 + ". " + q}
            </Text>
          ))
        ) : (
          <Hint>{"Her Check In can ask what you want to know. Add a question or two."}</Hint>
        )}
        <Action
          secondary
          icon="Pencil"
          label={current.length ? "Change the questions" : "Ask her something"}
          onPress={() => {
            setList(current.length ? current : [""]);
            setEditing(true);
          }}
        />
      </Card>
    );
  return (
    <Card>
      <Eyebrow>{"Your questions for " + her}</Eyebrow>
      {list.map((q, i) => (
        <Field
          key={i}
          label={"Question " + (i + 1)}
          value={q}
          maxLength={200}
          onChange={(v) => setList(list.map((x, j) => (j === i ? v : x)))}
          placeholder="What did you think about while you waited for me?"
        />
      ))}
      {list.length < 20 && (
        <Action secondary icon="Plus" label="Another question" onPress={() => setList([...list, ""])} />
      )}
      <ErrorBox message={a.error} />
      <Action
        icon="Check"
        label={a.busy ? "Saving…" : "Save the questions"}
        disabled={a.busy}
        onPress={() =>
          void a.run(async () => {
            const questions = list.map((x) => x.trim()).filter(Boolean);
            const r = await supabase.rpc("bm_check_in_questions_set", { questions });
            if (r.error) throw new Error(r.error.message);
            await invalidate("flow");
            setEditing(false);
          })
        }
      />
    </Card>
  );
}
