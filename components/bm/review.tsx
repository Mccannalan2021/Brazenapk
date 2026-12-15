import { taskRewardLabel } from "~/lib/bm/task-reward";
import React, { useState } from "react";
import { Pressable, View } from "react-native";
import {
  Action,
  Card,
  ErrorBox,
  Eyebrow,
  Field,
  Figure,
  Loading,
  SmallButton,
  Text,
  formatWhen,
  plural,
  useAction,
} from "./ui";
import { PhotoView } from "./photo";
import { DemandVerdict } from "./demands";
import LucideIcon from "~/lib/icons/LucideIcon";
import { supabase } from "~/lib/bm/client";
import { useBM } from "~/lib/bm/provider";
import { useData, useInvalidate } from "~/lib/bm/data";
import { husbandTitle, wifeTitle } from "~/lib/bm/titles";
import { FEEDBACK_MAX, submissionFor, trustedPhoto } from "~/lib/bm/submissions";
import type { Tables } from "~/lib/bm-database";

/**
 * One-tap verdicts: three that praise (approve), one that sends it back. His words for her Good
 * Girl tasks; hers for the tasks she set him (contract A5).
 */
const praiseFor = (subject: "her" | "him", his: string) =>
  subject === "her"
    ? ["Good girl.", "Perfect, as always.", "Exactly how I like it."]
    : ["Thank you, " + his + ".", "Perfect, as always.", "Exactly how I like it."];
const REVISE_QUICK = "Not quite — do it again.";

export type ReviewStatus = "pending" | "approved" | "returned" | null;

/** Completions from before reviews existed already earned points, so treat them as approved. */
export function reviewOf(o: Tables<"bm_habit_occurrences">): ReviewStatus {
  if (o.review_status === "pending" || o.review_status === "approved") return o.review_status;
  if (o.review_status === "returned") return o.completed_at ? "pending" : "returned";
  return o.completed_at ? "approved" : null;
}

/** Gold points badge for card titles ("+25 pts", "10 pts"); `danger` for deductions. */
export function PointsPill({ text, tone = "gold" }: { text: string; tone?: "gold" | "danger" }) {
  const color = tone === "danger" ? "text-destructive" : "text-tertiary";
  return (
    <View
      accessible
      accessibilityLabel={text.replace("pts", "points")}
      className={
        "flex-row items-center gap-1 rounded-full border px-2.5 py-1 " +
        (tone === "danger"
          ? "border-destructive/40 bg-destructive/10"
          : "border-tertiary/50 bg-tertiary/15")
      }
    >
      <LucideIcon
        name={tone === "danger" ? "TrendingDown" : "Gem"}
        className={"h-3.5 w-3.5 " + color}
      />
      <Figure value={text} size={13} className={color} />
    </View>
  );
}

/** A one-tap line to send (praise, feedback), shown selected while it's the one chosen. */
export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      className={
        "rounded-full border px-3 py-2 active:bg-muted web:hover:bg-muted web:focus-visible:outline-none web:focus-visible:ring-2 web:focus-visible:ring-ring " +
        (selected ? "border-primary bg-primary/20" : "border-border bg-card")
      }
    >
      <Text className="text-caption">{label}</Text>
    </Pressable>
  );
}

/**
 * Her optional words and photo on one Good Girl occurrence (only the current attempt — a note
 * from before a revision isn't shown again). Renders nothing when she added neither.
 */
export function SubmissionView({
  occurrence,
  title,
}: {
  occurrence: Tables<"bm_habit_occurrences">;
  title: string;
}) {
  const bm = useBM();
  const d = useData("records");
  const her = wifeTitle(bm.relationship);
  const his = husbandTitle(bm.relationship);
  const herTask = bm.relationship?.members.find((m) => m.role === "wife")?.user_id === occurrence.assigned_to;
  if (!occurrence.completed_at || !d.ready) return null;
  const sub = submissionFor(d.notes, occurrence.id, {
    since: occurrence.completed_at,
    authorId: occurrence.completed_by ?? occurrence.assigned_to,
  });
  if (!sub) return null;
  const mine = sub.note.author_id === bm.session?.user.id;
  const photo = trustedPhoto(sub.data.photo, bm.relationship?.relationship_id);
  return (
    <View className="gap-2 border-l-2 border-tertiary/60 pl-3">
      <Text className="text-caption tracking-[1.5px] uppercase text-tertiary">
        {mine ? "Your note" : "In " + (herTask ? her : his) + "’s words"}
      </Text>
      {!!sub.data.text && (
        <Text
          quote={(herTask ? "Good Girl" : "His rewards") + " › " + title}
          className="text-body italic leading-6"
        >
          {"“" + sub.data.text + "”"}
        </Text>
      )}
      <PhotoView path={photo} height={200} />
    </View>
  );
}

/**
 * The giver's verdict on one sent task: his on her Good Girl tasks, hers on the tasks she set him
 * (only the giver judges; contract A5). [Approve & award N pts] is one tap: it sends the chosen
 * praise and locks until the list refreshes, so it can't be sent twice — the backend awards once
 * anyway. [Revise] asks for the required feedback first.
 * `compact` drops the framed box (for the Lair, where it already sits inside a card).
 */
export function ReviewPanel({
  occurrence,
  title,
  compact = false,
}: {
  occurrence: Tables<"bm_habit_occurrences">;
  title: string;
  compact?: boolean;
}) {
  // A Not Completed report is judged as a demand: its penance follows.
  const tasks = useData("tasks");
  const habit = tasks.habits.find((h) => h.id === occurrence.habit_id);
  // Every report of her demand ("Done As I Was Told" or "Not Completed") gets
  // the same verdict as on Good Girl (bm_demand_review), wherever it's opened (contract B3).
  const bm = useBM();
  const wifeId = bm.relationship?.members.find((m) => m.role === "wife")?.user_id;
  const demand = occurrence.state === "submitted" && occurrence.assigned_to === wifeId;
  if (occurrence.outcome === "not_completed" || demand) {
    if (!tasks.ready || !habit) {
      const error = tasks.error || (tasks.ready ? "This task is unavailable. Refresh before reviewing." : "");
      return <Loading error={error} onRetry={tasks.retry} rows={1} />;
    }
    return <DemandVerdict occurrence={occurrence} habit={habit} />;
  }
  return <GenericReview occurrence={occurrence} title={title} compact={compact} />;
}

function GenericReview({
  occurrence,
  title,
  compact,
}: {
  occurrence: Tables<"bm_habit_occurrences">;
  title: string;
  compact: boolean;
}) {
  const bm = useBM();
  const invalidate = useInvalidate();
  const wifeId = bm.relationship?.members.find((m) => m.role === "wife")?.user_id;
  const subject = occurrence.assigned_to === wifeId ? "her" : "him";
  const his = husbandTitle(bm.relationship);
  const them = subject === "her" ? wifeTitle(bm.relationship) : his;
  const PRAISE = praiseFor(subject, his);
  const points = occurrence.points;
  const a = useAction();
  const [mode, setMode] = useState<"approve" | "revise">("approve");
  const [praise, setPraise] = useState<string | null>(null);
  const [own, setOwn] = useState(false);
  const [words, setWords] = useState("");
  const [feedback, setFeedback] = useState("");
  // Stays set after a successful send so the buttons never re-enable before the row updates.
  const [sent, setSent] = useState<"approve" | "revise" | null>(null);
  function decide(approve: boolean) {
    if (sent || a.busy) return;
    const note = approve ? (own ? words.trim() : "") || praise || PRAISE[0] : feedback.trim();
    if (!approve && !note) {
      a.clear();
      void a.run(async () => {
        throw new Error("Tell " + them + " what to fix before you send it back.");
      });
      return;
    }
    setSent(approve ? "approve" : "revise");
    void a.run(async () => {
      try {
        const { error } = await supabase.rpc("bm_task_review", {
          occurrence_id: occurrence.id,
          approve,
          feedback: note.slice(0, FEEDBACK_MAX),
        });
        if (error)
          throw new Error(
            /could not find the function|PGRST202|schema cache/i.test(error.message)
              ? "Reviews aren’t switched on yet. Hang tight — they’re being set up."
              : /nothing to review/i.test(error.message)
                ? "Already handled — pull to refresh."
                : error.message,
          );
      } catch (e) {
        setSent(null);
        throw e;
      }
      // Points, the queue and every balance come from the server again.
      await invalidate("tasks", "balances", "ledger", "tokens", "pet", "needs", "activity", "rewardStatus");
    });
  }
  return (
    <View
      className={compact ? "gap-3" : "gap-3 rounded-2xl border border-primary/40 bg-secondary p-4"}
    >
      {!compact && <Eyebrow>Your verdict</Eyebrow>}
      <SubmissionView occurrence={occurrence} title={title} />
      {mode === "approve" ? (
        <>
          <View className="flex-row flex-wrap gap-2">
            {PRAISE.map((q) => (
              <Chip
                key={q}
                label={q}
                selected={!own && praise === q}
                onPress={() => {
                  setOwn(false);
                  setPraise(praise === q ? null : q);
                }}
              />
            ))}
            <Chip label="My own words" selected={own} onPress={() => setOwn(!own)} />
          </View>
          {own && (
            <Field
              label={"Your words for " + them}
              value={words}
              onChange={setWords}
              multiline
              maxLength={FEEDBACK_MAX}
              placeholder={subject === "her" ? "Good girl, because…" : "Thank you, because…"}
            />
          )}
          <ErrorBox message={a.error} />
          <Action
            label={
              sent === "approve"
                ? a.busy
                  ? "Awarding…"
                  : "Approved"
                : points === 0 ? "Approve (no reward)" : "Approve & award " + taskRewardLabel(points, occurrence.reward_currency)
            }
            icon="Check"
            disabled={!!sent || a.busy}
            onPress={() => decide(true)}
          />
          <View className="flex-row">
            <SmallButton
              icon="Undo2"
              label="Revise"
              accessibilityLabel={"Revise: " + title}
              disabled={!!sent || a.busy}
              onPress={() => {
                a.clear();
                setMode("revise");
              }}
            />
          </View>
        </>
      ) : (
        <>
          <Field
            label={"What should " + them + " fix? (required)"}
            value={feedback}
            onChange={setFeedback}
            multiline
            maxLength={FEEDBACK_MAX}
            placeholder="Not quite — this time, I want…"
          />
          <View className="flex-row flex-wrap gap-2">
            <Chip
              label={REVISE_QUICK}
              selected={feedback === REVISE_QUICK}
              onPress={() => setFeedback(REVISE_QUICK)}
            />
          </View>
          <ErrorBox message={a.error} />
          <Action
            label={sent === "revise" ? "Sending it back…" : "Send it back"}
            icon="Undo2"
            disabled={!!sent || a.busy}
            onPress={() => decide(false)}
          />
          <View className="flex-row">
            <SmallButton
              icon="X"
              label="Never mind"
              disabled={!!sent || a.busy}
              onPress={() => {
                a.clear();
                setMode("approve");
              }}
            />
          </View>
        </>
      )}
    </View>
  );
}

/** Compact review card for the Lair's "Needs you": task, when it was sent, the note, verdict. */
export function ReviewCard({
  occurrence,
  title,
}: {
  occurrence: Tables<"bm_habit_occurrences">;
  title: string;
}) {
  return (
    <Card>
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1 gap-0.5">
          <Text quote={"Good Girl › " + title} className="text-h5">
            {title}
          </Text>
          {!!occurrence.completed_at && (
            <Text className="text-caption text-muted-foreground">
              {"Done " +
                formatWhen(occurrence.completed_at).replace(/^(Today|Tomorrow|Yesterday)/, (w) =>
                  w.toLowerCase(),
                )}
            </Text>
          )}
        </View>
        <PointsPill text={taskRewardLabel(occurrence.points, occurrence.reward_currency, "+")} />
      </View>
      <ReviewPanel occurrence={occurrence} title={title} compact />
    </Card>
  );
}

/** His last word, visible to both partners. */
export function ReviewNote({
  status,
  feedback,
  where,
  by,
}: {
  status: ReviewStatus;
  feedback: string;
  /** Breadcrumb for long-press quoting, e.g. "Good Girl › Morning routine". */
  where?: string;
  /** Who judged it (default his title; hers on the tasks she set him). */
  by?: string;
}) {
  const his = by ?? husbandTitle(useBM().relationship);
  return (
    <View className="gap-1 border-l-2 border-primary pl-3">
      <Text className="text-caption tracking-[3px] uppercase text-tertiary">
        {status === "returned"
          ? "Sent back by " + his
          : status === "approved"
            ? "Approved by " + his
            : his + "’s last word"}
      </Text>
      <Text quote={where ?? true} className="text-body italic text-foreground leading-6">
        “{feedback}”
      </Text>
    </View>
  );
}
